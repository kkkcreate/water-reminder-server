package api

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"github.com/go-sql-driver/mysql"
	"github.com/kkkcreate/water-reminder-server/internal/database"
	"github.com/kkkcreate/water-reminder-server/internal/mailer"
	"github.com/kkkcreate/water-reminder-server/internal/model"
	"golang.org/x/crypto/bcrypt"
	"io"
	"log"
	"net"
	"net/http"
	"net/mail"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

type User struct {
	Username    string `json:"username"`
	HasPassword bool   `json:"hasPassword"`
	GithubLogin string `json:"githubLogin,omitempty"`
	Role        string `json:"role"`
	ID          uint64 `json:"id"`
	Email       string `json:"email"`
	Nickname    string `json:"nickname"`
	Avatar      string `json:"avatar"`
}
type Config struct {
	AdminEmail string
	Mailer     mailer.Sender
	CodeKey    string
	TrustProxy bool
	Secure     bool
	Origin     string
	WebDir     string
}
type bucket struct {
	n     int
	until time.Time
}
type Server struct {
	githubExchange func(context.Context, githubConfig, string, string, string) (githubProfile, error)
	githubAvatar   func(context.Context, string) (string, error)
	releases       releaseCache
	DB             *sql.DB
	Cfg            Config
	mu             sync.Mutex
	limits         map[string]bucket
}
type userKey struct{}

func New(db *sql.DB, c Config) http.Handler {
	s := &Server{DB: db, Cfg: c, limits: map[string]bucket{}}
	m := http.NewServeMux()
	m.HandleFunc("GET /api/health", s.health)
	m.HandleFunc("GET /api/auth/providers", s.authProviders)
	m.HandleFunc("POST /api/auth/github/start", s.githubStart)
	m.HandleFunc("GET /api/auth/github/launch", s.githubLaunch)
	m.HandleFunc("GET /api/auth/github/callback", s.githubCallback)
	m.HandleFunc("POST /api/auth/github/finish", s.githubFinish)
	m.Handle("GET /api/admin/github", s.admin(http.HandlerFunc(s.githubSettings)))
	m.Handle("PUT /api/admin/github", s.admin(http.HandlerFunc(s.githubSettings)))
	m.HandleFunc("GET /api/releases/desktop", s.desktopRelease)
	m.HandleFunc("GET /api/releases/watch", s.watchRelease)
	m.HandleFunc("GET /api/updates/windows-x86_64", s.desktopUpdate)
	m.HandleFunc("GET /api/updates/darwin-aarch64", s.desktopUpdate)
	m.HandleFunc("POST /api/auth/register", s.register)
	m.HandleFunc("POST /api/auth/email-code", s.sendCode)
	m.HandleFunc("POST /api/auth/reset-password", s.resetPassword)
	m.HandleFunc("POST /api/auth/login", s.login)
	m.Handle("POST /api/auth/logout", s.auth(http.HandlerFunc(s.logout)))
	m.Handle("GET /api/me", s.auth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { respond(w, 200, r.Context().Value(userKey{})) })))
	m.Handle("GET /api/state", s.auth(http.HandlerFunc(s.state)))
	m.Handle("PUT /api/me/avatar", s.auth(http.HandlerFunc(s.avatar)))
	m.Handle("POST /api/me/account", s.auth(http.HandlerFunc(s.accountAction)))
	m.Handle("POST /api/me/verify", s.auth(http.HandlerFunc(s.verifyAccount)))
	m.Handle("POST /api/me/email-code", s.auth(http.HandlerFunc(s.sendAccountCode)))
	m.Handle("PUT /api/state", s.auth(http.HandlerFunc(s.save)))
	m.Handle("POST /api/migrations/local", s.auth(http.HandlerFunc(s.migrate)))
	m.HandleFunc("GET /api/leaderboard", s.leaderboard)
	m.Handle("GET /api/admin/users", s.admin(http.HandlerFunc(s.adminUsers)))
	m.Handle("GET /api/admin/audit", s.admin(http.HandlerFunc(s.adminAudit)))
	m.Handle("POST /api/admin/users/{id}/{action}", s.admin(http.HandlerFunc(s.adminAction)))
	m.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) { fail(w, 404, "接口不存在") })
	files := http.FileServer(http.Dir(c.WebDir))
	m.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" && r.Method != "HEAD" {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		switch r.URL.Path {
		case "/", "/favicon.ico", "/assets/logo.png":
		case "/assets/desktop.svg":
			w.Header().Set("Content-Type", "image/svg+xml")
		default:
			if !strings.HasSuffix(r.URL.Path, ".js") && !strings.HasSuffix(r.URL.Path, ".css") && !strings.HasSuffix(r.URL.Path, ".html") {
				http.NotFound(w, r)
				return
			}
		}
		w.Header().Set("Cache-Control", "no-cache")
		files.ServeHTTP(w, r)
	})
	return s.guard(m)
}
func respond(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, status int, msg string) {
	respond(w, status, map[string]string{"error": msg})
}
func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 16<<20)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if e := d.Decode(v); e != nil {
		fail(w, 400, "请求格式无效或数据超过 16 MiB")
		return false
	}
	if d.Decode(&struct{}{}) != io.EOF {
		fail(w, 400, "请求只能包含一个 JSON 对象")
		return false
	}
	return true
}
func (s *Server) guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			w.Header().Set("Cache-Control", "no-store")
			if r.Method != "GET" {
				if r.Header.Get("X-Qingyin-Request") != "1" {
					fail(w, 403, "缺少请求验证头")
					return
				}
				origin := r.Header.Get("Origin")
				if origin != "" && origin != s.Cfg.Origin {
					fail(w, 403, "请求来源不允许")
					return
				}
			}
		}
		ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
		defer cancel()
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}
func (s *Server) limited(r *http.Request) bool {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	if s.Cfg.TrustProxy {
		if ip := net.ParseIP(r.Header.Get("X-Qingyin-Client-IP")); ip != nil {
			host = ip.String()
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	if len(s.limits) > 10000 {
		for k, v := range s.limits {
			if now.After(v.until) {
				delete(s.limits, k)
			}
		}
		if len(s.limits) > 10000 {
			return true
		}
	}
	b := s.limits[host]
	if now.After(b.until) {
		b = bucket{until: now.Add(time.Minute)}
	}
	b.n++
	s.limits[host] = b
	return b.n > 30
}
func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if s.DB.PingContext(ctx) != nil {
		fail(w, 503, "数据库不可用")
		return
	}
	respond(w, 200, map[string]any{"ok": true, "rememberLoginDays": 30, "version": applicationVersion})
}
func token(r *http.Request) string {
	if h := r.Header.Get("Authorization"); strings.HasPrefix(h, "Bearer ") {
		return strings.TrimPrefix(h, "Bearer ")
	}
	if c, e := r.Cookie("qingyin_session"); e == nil {
		return c.Value
	}
	return ""
}
func (s *Server) auth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw := token(r)
		if len(raw) != 64 {
			fail(w, 401, "请登录或重新登录")
			return
		}
		hash := sha256.Sum256([]byte(raw))
		var u User
		e := s.DB.QueryRowContext(r.Context(), "SELECT u.id,COALESCE(u.email,''),u.nickname,COALESCE(a.image,''),COALESCE(g.login,'') FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN user_avatars a ON a.user_id=u.id LEFT JOIN account_controls c ON c.user_id=u.id LEFT JOIN oauth_identities g ON g.user_id=u.id AND g.provider='github' WHERE token_hash=? AND expires_at>UTC_TIMESTAMP(6) AND COALESCE(c.disabled,0)=0", hash[:]).Scan(&u.ID, &u.Email, &u.Nickname, &u.Avatar, &u.GithubLogin)
		if e != nil {
			if !errors.Is(e, sql.ErrNoRows) {
				log.Printf("session lookup: %v", e)
				fail(w, 503, "登录验证暂不可用，请稍后重试")
				return
			}
			fail(w, 401, "登录已失效，请重新登录")
			return
		}
		if expected := r.Header.Get("X-Qingyin-Account"); expected != "" && expected != strconv.FormatUint(u.ID, 10) {
			fail(w, 409, "登录账户已变更，请刷新后重试")
			return
		}
		if e = s.decorateUser(r.Context(), &u); e != nil {
			fail(w, 503, "账户信息暂不可用")
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userKey{}, u)))
	})
}
func (s *Server) issue(w http.ResponseWriter, r *http.Request, u User, expectedHash []byte, remember bool) {
	if err := s.decorateUser(r.Context(), &u); err != nil {
		fail(w, 503, "账户信息暂不可用")
		return
	}
	buf := make([]byte, 32)
	if _, e := rand.Read(buf); e != nil {
		fail(w, 500, "无法创建会话")
		return
	}
	raw := hex.EncodeToString(buf)
	hash := sha256.Sum256([]byte(raw))
	lifetime := 7 * 24 * time.Hour
	if remember {
		lifetime = 30 * 24 * time.Hour
	}
	expires := time.Now().UTC().Add(lifetime)
	tx, e := s.DB.BeginTx(r.Context(), nil)
	if e != nil {
		fail(w, 500, "无法创建会话")
		return
	}
	defer tx.Rollback()
	var currentHash []byte
	var currentEmail string
	if e = tx.QueryRowContext(r.Context(), "SELECT password_hash,COALESCE(email,'') FROM users WHERE id=? FOR UPDATE", u.ID).Scan(&currentHash, &currentEmail); e != nil || !bytes.Equal(currentHash, expectedHash) || currentEmail != u.Email {
		fail(w, 401, "密码已更改，请重新登录")
		return
	}
	if u.GithubLogin != "" {
		var login string
		if e = tx.QueryRowContext(r.Context(), "SELECT login FROM oauth_identities WHERE user_id=? AND provider='github'", u.ID).Scan(&login); e != nil || login != u.GithubLogin {
			fail(w, 401, "账户绑定已变更，请重新登录")
			return
		}
	}
	var disabled bool
	if e = tx.QueryRowContext(r.Context(), "SELECT EXISTS(SELECT 1 FROM account_controls WHERE user_id=? AND disabled=1)", u.ID).Scan(&disabled); e != nil {
		fail(w, 503, "账户验证暂不可用")
		return
	}
	if disabled {
		fail(w, 403, "账户已被禁用，请联系管理员")
		return
	}
	u.Role = s.accountRole(u.ID, u.Email)
	_, e = tx.ExecContext(r.Context(), "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)", hash[:], u.ID, expires)
	if e != nil {
		fail(w, 500, "无法创建会话")
		return
	}
	if e = tx.Commit(); e != nil {
		fail(w, 500, "无法创建会话")
		return
	}
	cookie := &http.Cookie{Name: "qingyin_session", Value: raw, Path: "/", HttpOnly: true, Secure: s.Cfg.Secure, SameSite: http.SameSiteStrictMode}
	if remember {
		cookie.Expires = expires
		cookie.MaxAge = int(lifetime.Seconds())
	}
	http.SetCookie(w, cookie)
	respond(w, 200, map[string]any{"user": u, "token": raw, "expiresAt": expires, "remembered": remember})
}

type credentials struct {
	Username   string `json:"username"`
	Code       string `json:"code"`
	Email      string `json:"email"`
	Password   string `json:"password"`
	Nickname   string `json:"nickname"`
	RememberMe bool   `json:"rememberMe"`
}

func (s *Server) register(w http.ResponseWriter, r *http.Request) {
	if s.limited(r) {
		fail(w, 429, "操作过于频繁，请稍后重试")
		return
	}
	var v credentials
	if !decode(w, r, &v) {
		return
	}
	v.Email = strings.ToLower(strings.TrimSpace(v.Email))
	if s.administratorEmail(v.Email) {
		fail(w, 403, "管理员账户由服务器初始化，不开放注册")
		return
	}
	v.Nickname = strings.TrimSpace(v.Nickname)
	v.Username = strings.ToLower(strings.TrimSpace(v.Username))
	if v.Username != "" {
		if !usernamePattern.MatchString(v.Username) || strings.HasPrefix(v.Username, "user_") {
			fail(w, 400, "用户名需 3–32 位字母、数字、点、短横线或下划线，user_ 前缀保留")
			return
		}
		if v.Nickname == "" {
			v.Nickname = v.Username
		}
	}
	addr, e := mail.ParseAddress(v.Email)
	if e != nil || addr.Address != v.Email || len(v.Email) > 254 || len(v.Password) < 12 || len(v.Password) > 72 || utf8.RuneCountInString(v.Nickname) < 1 || utf8.RuneCountInString(v.Nickname) > 40 {
		fail(w, 400, "邮箱格式无效，昵称限 1–40 字，密码需 12–72 字节")
		return
	}
	if e := s.consumeCode(r.Context(), v.Email, "register", v.Code); e != nil {
		fail(w, 400, "请先验证邮箱：验证码无效、已使用或已过期")
		return
	}
	hash, e := bcrypt.GenerateFromPassword([]byte(v.Password), 12)
	if e != nil {
		fail(w, 500, "注册失败")
		return
	}
	d := model.Fresh()
	settings, _ := json.Marshal(d.Settings)
	tx, e := s.DB.BeginTx(r.Context(), nil)
	if e != nil {
		fail(w, 500, "注册失败")
		return
	}
	defer tx.Rollback()
	res, e := tx.ExecContext(r.Context(), "INSERT INTO users(email,nickname,password_hash,settings) VALUES(?,?,?,?)", v.Email, v.Nickname, hash, settings)
	if e != nil {
		var me *mysql.MySQLError
		if errors.As(e, &me) && me.Number == 1062 {
			fail(w, 409, "邮箱已注册")
		} else {
			fail(w, 500, "注册失败")
		}
		return
	}
	id, _ := res.LastInsertId()
	name := v.Username
	if name == "" {
		name = "user_" + strconv.FormatInt(id, 10)
	}
	if _, e = tx.ExecContext(r.Context(), "INSERT INTO account_profiles(user_id,username,has_password) VALUES(?,?,1)", id, name); e != nil {
		fail(w, 409, "用户名已被使用")
		return
	}
	if _, e = tx.ExecContext(r.Context(), "INSERT INTO goals(user_id,day,amount) VALUES(?,?,?)", id, model.Today(), d.Settings.Goal); e != nil {
		fail(w, 500, "注册失败")
		return
	}
	if e = tx.Commit(); e != nil {
		fail(w, 500, "注册失败")
		return
	}
	s.issue(w, r, User{ID: uint64(id), Email: v.Email, Nickname: v.Nickname}, hash, v.RememberMe)
}
func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	if s.limited(r) {
		fail(w, 429, "操作过于频繁，请稍后重试")
		return
	}
	var v credentials
	if !decode(w, r, &v) {
		return
	}
	if strings.TrimSpace(v.Email) == "" {
		v.Email = v.Username
	}
	var u User
	var hash []byte
	e := s.DB.QueryRowContext(r.Context(), "SELECT u.id,COALESCE(u.email,''),u.nickname,u.password_hash,COALESCE(a.image,''),COALESCE(g.login,'') FROM users u LEFT JOIN user_avatars a ON a.user_id=u.id LEFT JOIN oauth_identities g ON g.user_id=u.id AND g.provider='github' LEFT JOIN account_profiles p ON p.user_id=u.id WHERE (u.email=? OR p.username=?) AND COALESCE(p.has_password,1)=1", strings.ToLower(strings.TrimSpace(v.Email)), strings.ToLower(strings.TrimSpace(v.Email))).Scan(&u.ID, &u.Email, &u.Nickname, &hash, &u.Avatar, &u.GithubLogin)
	if e != nil {
		hash = []byte("$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW")
	}
	valid := bcrypt.CompareHashAndPassword(hash, []byte(v.Password)) == nil
	if e != nil || !valid {
		fail(w, 401, "用户名、邮箱或密码不正确")
		return
	}
	s.issue(w, r, u, hash, v.RememberMe)
}
func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	h := sha256.Sum256([]byte(token(r)))
	if _, e := s.DB.ExecContext(r.Context(), "DELETE FROM sessions WHERE token_hash=?", h[:]); e != nil {
		fail(w, 500, "退出失败，请重试")
		return
	}
	http.SetCookie(w, &http.Cookie{Name: "qingyin_session", Path: "/", MaxAge: -1, HttpOnly: true, Secure: s.Cfg.Secure, SameSite: http.SameSiteStrictMode})
	respond(w, 200, map[string]bool{"ok": true})
}
func (s *Server) state(w http.ResponseWriter, r *http.Request) {
	u := r.Context().Value(userKey{}).(User)
	d, e := database.Snapshot(r.Context(), s.DB, u.ID)
	if e != nil {
		fail(w, 500, "读取失败")
		return
	}
	respond(w, 200, d)
}
func (s *Server) write(w http.ResponseWriter, r *http.Request, merge bool) {
	u := r.Context().Value(userKey{}).(User)
	var d model.Data
	if !decode(w, r, &d) {
		return
	}
	if e := model.Validate(d); e != nil {
		fail(w, 400, e.Error())
		return
	}
	data, added, e := database.Save(r.Context(), s.DB, u.ID, d, merge)
	if e != nil {
		if errors.Is(e, database.ErrConflict) {
			fail(w, 409, e.Error())
		} else {
			log.Printf("save user %d: %v", u.ID, e)
			fail(w, 400, "保存失败：记录冲突、数据超限或数据库暂不可用，请刷新后重试")
		}
		return
	}
	if merge {
		respond(w, 200, map[string]any{"data": data, "imported": added, "skipped": len(d.Records) - added})
	} else {
		respond(w, 200, data)
	}
}
func (s *Server) save(w http.ResponseWriter, r *http.Request)    { s.write(w, r, false) }
func (s *Server) migrate(w http.ResponseWriter, r *http.Request) { s.write(w, r, true) }
func (s *Server) leaderboard(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Query().Get("period")
	from, to, e := model.Period(p, time.Now())
	if e != nil {
		fail(w, 400, e.Error())
		return
	}
	page, _ := strconv.Atoi(r.URL.Query().Get("page"))
	if page < 1 {
		page = 1
	}
	if page > 1000000 {
		fail(w, 400, "页码过大")
		return
	}
	const size = 50
	type row struct {
		Rank     int    `json:"rank"`
		UserID   uint64 `json:"userId"`
		Nickname string `json:"nickname"`
		Amount   int64  `json:"amount"`
		Avatar   string `json:"avatar"`
	}
	tx, e := s.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if e != nil {
		fail(w, 500, "排行榜读取失败")
		return
	}
	defer tx.Rollback()
	var total int
	const publicUsers = "NOT EXISTS(SELECT 1 FROM administrator_account a WHERE a.user_id=u.id) AND (u.email IS NULL OR u.email<>?) AND NOT EXISTS(SELECT 1 FROM administrator a WHERE a.email=u.email)"
	if e = tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM users u WHERE "+publicUsers, s.Cfg.AdminEmail).Scan(&total); e != nil {
		fail(w, 500, "排行榜读取失败")
		return
	}
	rows, e := tx.QueryContext(r.Context(), "SELECT RANK() OVER(ORDER BY total DESC),id,nickname,total,COALESCE(a.image,'') FROM (SELECT u.id,u.nickname,COALESCE(SUM(r.amount),0) total FROM users u LEFT JOIN records r ON r.user_id=u.id AND r.day>=? AND r.day<? WHERE "+publicUsers+" GROUP BY u.id,u.nickname) scores LEFT JOIN user_avatars a ON a.user_id=scores.id ORDER BY total DESC,id LIMIT ? OFFSET ?", from, to, s.Cfg.AdminEmail, size, (page-1)*size)
	if e != nil {
		fail(w, 500, "排行榜读取失败")
		return
	}
	list := []row{}
	for rows.Next() {
		var x row
		if e = rows.Scan(&x.Rank, &x.UserID, &x.Nickname, &x.Amount, &x.Avatar); e != nil {
			rows.Close()
			fail(w, 500, "排行榜读取失败")
			return
		}
		list = append(list, x)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		fail(w, 500, "排行榜读取失败")
		return
	}
	if e = tx.Commit(); e != nil {
		fail(w, 500, "排行榜读取失败")
		return
	}
	respond(w, 200, map[string]any{"items": list, "total": total, "page": page, "pageSize": size, "from": from, "toExclusive": to, "timezone": "Asia/Shanghai", "period": p})
}
