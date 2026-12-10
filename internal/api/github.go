package api

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/kkkcreate/water-reminder-server/internal/model"
	"golang.org/x/crypto/bcrypt"
)

type githubConfig struct {
	ClientID string `json:"clientId"`
	Secret   string `json:"clientSecret"`
	Enabled  bool   `json:"enabled"`
}
type githubProfile struct {
	ID        int64  `json:"id"`
	Login     string `json:"login"`
	Name      string `json:"name"`
	AvatarURL string `json:"avatar_url"`
}

func randomOAuth() (string, error) {
	b := make([]byte, 32)
	_, e := rand.Read(b)
	return hex.EncodeToString(b), e
}
func (s *Server) oauthCipher() (cipher.AEAD, error) {
	key := sha256.Sum256([]byte("qingyin:oauth-config:" + s.Cfg.CodeKey))
	block, e := aes.NewCipher(key[:])
	if e != nil {
		return nil, e
	}
	return cipher.NewGCM(block)
}
func (s *Server) sealSecret(secret string) (string, error) {
	a, e := s.oauthCipher()
	if e != nil {
		return "", e
	}
	nonce := make([]byte, a.NonceSize())
	if _, e = rand.Read(nonce); e != nil {
		return "", e
	}
	return base64.StdEncoding.EncodeToString(a.Seal(nonce, nonce, []byte(secret), []byte("github"))), nil
}
func (s *Server) openSecret(blob string) (string, error) {
	a, e := s.oauthCipher()
	if e != nil {
		return "", e
	}
	b, e := base64.StdEncoding.DecodeString(blob)
	if e != nil || len(b) < a.NonceSize() {
		return "", errors.New("登录配置无效")
	}
	plain, e := a.Open(nil, b[:a.NonceSize()], b[a.NonceSize():], []byte("github"))
	return string(plain), e
}
func (s *Server) githubConfig(ctx context.Context) (githubConfig, error) {
	var c githubConfig
	var blob string
	e := s.DB.QueryRowContext(ctx, "SELECT client_id,secret_blob,enabled FROM oauth_config WHERE id=1").Scan(&c.ClientID, &blob, &c.Enabled)
	if errors.Is(e, sql.ErrNoRows) {
		return c, nil
	}
	if e != nil {
		return c, e
	}
	c.Secret, e = s.openSecret(blob)
	return c, e
}
func (s *Server) githubSettings(w http.ResponseWriter, r *http.Request) {
	c, e := s.githubConfig(r.Context())
	if e != nil {
		fail(w, 503, "无法读取 GitHub 配置")
		return
	}
	if r.Method == "PUT" {
		var input githubConfig
		if !decode(w, r, &input) {
			return
		}
		input.ClientID = strings.TrimSpace(input.ClientID)
		if input.Secret == "" {
			if input.ClientID != c.ClientID && c.Secret != "" {
				fail(w, 400, "更换 Client ID 时需同时填写新的 Client secret")
				return
			}
			input.Secret = c.Secret
		}
		if input.ClientID != "" && !regexp.MustCompile(`^[A-Za-z0-9_]{1,128}$`).MatchString(input.ClientID) || len(input.Secret) > 256 || input.Enabled && (input.ClientID == "" || len(input.Secret) < 20) {
			fail(w, 400, "请填写有效的 Client ID 和 Client secret")
			return
		}
		blob, e := s.sealSecret(input.Secret)
		if e != nil {
			fail(w, 500, "无法保存配置")
			return
		}
		tx, e := s.DB.BeginTx(r.Context(), nil)
		if e != nil {
			fail(w, 503, "无法保存配置")
			return
		}
		defer tx.Rollback()
		_, e = tx.ExecContext(r.Context(), "INSERT INTO oauth_config(id,client_id,secret_blob,enabled) VALUES(1,?,?,?) ON DUPLICATE KEY UPDATE client_id=?,secret_blob=?,enabled=?", input.ClientID, blob, input.Enabled, input.ClientID, blob, input.Enabled)
		actor := r.Context().Value(userKey{}).(User)
		if e == nil {
			_, e = tx.ExecContext(r.Context(), "INSERT INTO admin_audit(actor_id,target_id,action) VALUES(?,?,'github_config')", actor.ID, actor.ID)
		}
		if e != nil {
			fail(w, 503, "无法保存配置")
			return
		}
		if e = tx.Commit(); e != nil {
			fail(w, 503, "无法保存配置")
			return
		}
		c = input
	}
	respond(w, 200, map[string]any{"clientId": c.ClientID, "enabled": c.Enabled, "hasSecret": c.Secret != "", "callbackUrl": s.Cfg.Origin + "/api/auth/github/callback"})
}
func (s *Server) authProviders(w http.ResponseWriter, r *http.Request) {
	c, e := s.githubConfig(r.Context())
	if e != nil {
		fail(w, 503, "GitHub 登录配置暂不可用")
		return
	}
	respond(w, 200, map[string]bool{"github": c.Enabled && c.Secret != ""})
}
func oauthCookie(w http.ResponseWriter, value string, secure bool) {
	http.SetCookie(w, &http.Cookie{Name: "qingyin_oauth", Value: value, Path: "/api/auth/github", HttpOnly: true, Secure: secure, SameSite: http.SameSiteLaxMode, MaxAge: 600})
}
func (s *Server) githubAuthorize(c githubConfig, id, verifier string) string {
	challenge := sha256.Sum256([]byte(verifier))
	query := url.Values{"client_id": {c.ClientID}, "redirect_uri": {s.Cfg.Origin + "/api/auth/github/callback"}, "state": {id}, "scope": {"read:user"}, "code_challenge": {base64.RawURLEncoding.EncodeToString(challenge[:])}, "code_challenge_method": {"S256"}, "prompt": {"select_account"}}
	return "https://github.com/login/oauth/authorize?" + query.Encode()
}
func (s *Server) githubStart(w http.ResponseWriter, r *http.Request) {
	if s.limited(r) {
		fail(w, 429, "操作过于频繁，请稍后重试")
		return
	}
	var input struct {
		Desktop  bool   `json:"desktop"`
		Secret   string `json:"secret"`
		Remember bool   `json:"rememberMe"`
		Bind     bool   `json:"bind"`
		Verify   bool   `json:"verify"`
	}
	if !decode(w, r, &input) {
		return
	}
	if input.Verify && !input.Bind {
		fail(w, 400, "请先登录再验证身份")
		return
	}
	c, e := s.githubConfig(r.Context())
	if e != nil || !c.Enabled || c.Secret == "" {
		fail(w, 503, "GitHub 登录尚未启用")
		return
	}
	start := func(w http.ResponseWriter, r *http.Request) {
		id, e := randomOAuth()
		if e != nil {
			fail(w, 500, "无法创建登录请求")
			return
		}
		verifier, e := randomOAuth()
		if e != nil {
			fail(w, 500, "无法创建登录请求")
			return
		}
		secret := input.Secret
		if !input.Desktop {
			secret, e = randomOAuth()
		} else if !regexp.MustCompile(`^[a-f0-9]{64}$`).MatchString(secret) {
			fail(w, 400, "登录凭据无效")
			return
		}
		if e != nil {
			fail(w, 500, "无法创建登录请求")
			return
		}
		hash := sha256.Sum256([]byte(secret))
		bind := uint64(0)
		if input.Bind {
			bind = r.Context().Value(userKey{}).(User).ID
		}
		var browser any
		if !input.Desktop {
			browser = hash[:]
		}
		if bind != 0 {
			tx, err := s.DB.BeginTx(r.Context(), nil)
			if err != nil {
				fail(w, 503, "无法创建授权请求")
				return
			}
			defer tx.Rollback()
			var locked uint64
			if err = tx.QueryRowContext(r.Context(), "SELECT id FROM users WHERE id=? FOR UPDATE", bind).Scan(&locked); err != nil {
				fail(w, 401, "账户已失效")
				return
			}
			session := sha256.Sum256([]byte(token(r)))
			if !input.Verify && !verifiedSession(r.Context(), tx, bind, session[:]) {
				fail(w, 403, "请先验证身份")
				return
			}
			var existing string
			if err = tx.QueryRowContext(r.Context(), "SELECT COALESCE((SELECT external_id FROM oauth_identities WHERE user_id=? AND provider='github'),'')", bind).Scan(&existing); err != nil {
				fail(w, 503, "无法读取绑定")
				return
			}
			if input.Verify && existing == "" {
				fail(w, 400, "该账户未绑定 GitHub")
				return
			}
			_, e = tx.ExecContext(r.Context(), "INSERT INTO oauth_flows(id,ticket_hash,browser_hash,verifier,desktop,remember_login,bind_user,expires_at) VALUES(?,?,?,?,?,?,?,?)", id, hash[:], browser, verifier, input.Desktop, input.Remember, bind, time.Now().UTC().Add(10*time.Minute))
			mode := "replace"
			if input.Verify {
				mode = "verify"
			}
			if e == nil {
				_, e = tx.ExecContext(r.Context(), "INSERT INTO oauth_management(flow_id,session_hash,mode,expected_identity) VALUES(?,?,?,?)", id, session[:], mode, existing)
			}
			if e == nil {
				e = tx.Commit()
			}
		} else {
			_, e = s.DB.ExecContext(r.Context(), "INSERT INTO oauth_flows(id,ticket_hash,browser_hash,verifier,desktop,remember_login,bind_user,expires_at) VALUES(?,?,?,?,?,?,?,?)", id, hash[:], browser, verifier, input.Desktop, input.Remember, bind, time.Now().UTC().Add(10*time.Minute))
		}
		if e != nil {
			fail(w, 503, "无法创建登录请求")
			return
		}
		authorize := s.githubAuthorize(c, id, verifier)
		if input.Desktop {
			authorize = s.Cfg.Origin + "/api/auth/github/launch?flow=" + id
		} else {
			oauthCookie(w, secret, s.Cfg.Secure)
		}
		respond(w, 200, map[string]string{"flow": id, "url": authorize})
	}
	if input.Bind {
		s.auth(http.HandlerFunc(start)).ServeHTTP(w, r)
	} else {
		start(w, r)
	}
}
func (s *Server) githubLaunch(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("flow")
	var verifier string
	e := s.DB.QueryRowContext(r.Context(), "SELECT verifier FROM oauth_flows WHERE id=? AND desktop=1 AND status='waiting' AND expires_at>UTC_TIMESTAMP(6)", id).Scan(&verifier)
	c, ce := s.githubConfig(r.Context())
	if e != nil || ce != nil || !c.Enabled {
		fail(w, 400, "登录请求已失效，请回到客户端重试")
		return
	}
	secret, e := randomOAuth()
	if e != nil {
		fail(w, 500, "无法开始登录")
		return
	}
	hash := sha256.Sum256([]byte(secret))
	result, e := s.DB.ExecContext(r.Context(), "UPDATE oauth_flows SET browser_hash=? WHERE id=? AND browser_hash IS NULL AND status='waiting'", hash[:], id)
	if e != nil {
		fail(w, 503, "无法开始登录")
		return
	}
	n, _ := result.RowsAffected()
	if n != 1 {
		fail(w, 400, "登录链接已使用，请回到客户端重试")
		return
	}
	oauthCookie(w, secret, s.Cfg.Secure)
	http.Redirect(w, r, s.githubAuthorize(c, id, verifier), http.StatusFound)
}
func githubJSON(ctx context.Context, method, address string, body io.Reader, headers map[string]string, target any) error {
	request, e := http.NewRequestWithContext(ctx, method, address, body)
	if e != nil {
		return e
	}
	request.Header.Set("User-Agent", "Qingyin-Login")
	request.Header.Set("Accept", "application/json")
	for k, v := range headers {
		request.Header.Set(k, v)
	}
	client := &http.Client{Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, e := client.Do(request)
	if e != nil {
		return e
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return errors.New("GitHub 暂不可用")
	}
	return json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(target)
}
func githubIdentity(ctx context.Context, c githubConfig, code, verifier, callback string) (githubProfile, error) {
	var result struct {
		Token string `json:"access_token"`
	}
	form := url.Values{"client_id": {c.ClientID}, "client_secret": {c.Secret}, "code": {code}, "redirect_uri": {callback}, "code_verifier": {verifier}}
	e := githubJSON(ctx, "POST", "https://github.com/login/oauth/access_token", strings.NewReader(form.Encode()), map[string]string{"Content-Type": "application/x-www-form-urlencoded"}, &result)
	var profile githubProfile
	if e != nil || result.Token == "" {
		return profile, errors.New("GitHub 授权失败")
	}
	e = githubJSON(ctx, "GET", "https://api.github.com/user", nil, map[string]string{"Authorization": "Bearer " + result.Token}, &profile)
	if e != nil || profile.ID <= 0 || profile.Login == "" || len(profile.Login) > 100 {
		return profile, errors.New("无法验证 GitHub 身份")
	}
	return profile, nil
}
func (s *Server) githubUser(ctx context.Context, p githubProfile, bind uint64) (uint64, error) {
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return 0, e
	}
	defer tx.Rollback()
	external := strconv.FormatInt(p.ID, 10)
	var id uint64
	e = tx.QueryRowContext(ctx, "SELECT user_id FROM oauth_identities WHERE provider='github' AND external_id=?", external).Scan(&id)
	if e != nil && !errors.Is(e, sql.ErrNoRows) {
		return 0, e
	}
	if id != 0 && bind != 0 && id != bind {
		return 0, errors.New("该 GitHub 已绑定其他账户")
	}
	if id == 0 {
		id = bind
		if id == 0 {
			secret, e := randomOAuth()
			if e != nil {
				return 0, e
			}
			hash, e := bcrypt.GenerateFromPassword([]byte(secret), 12)
			if e != nil {
				return 0, e
			}
			d := model.Fresh()
			settings, _ := json.Marshal(d.Settings)
			name := p.Name
			if strings.TrimSpace(name) == "" {
				name = p.Login
			}
			runes := []rune(name)
			if len(runes) > 40 {
				runes = runes[:40]
			}
			result, e := tx.ExecContext(ctx, "INSERT INTO users(email,nickname,password_hash,settings) VALUES(NULL,?,?,?)", string(runes), hash, settings)
			if e != nil {
				return 0, e
			}
			n, _ := result.LastInsertId()
			id = uint64(n)
			if _, e = tx.ExecContext(ctx, "INSERT INTO goals(user_id,day,amount) VALUES(?,?,?)", id, model.Today(), d.Settings.Goal); e != nil {
				return 0, e
			}
		}
		if _, e = tx.ExecContext(ctx, "INSERT INTO oauth_identities(provider,external_id,user_id,login) VALUES('github',?,?,?)", external, id, p.Login); e != nil {
			return 0, errors.New("账户已绑定 GitHub，请刷新后核对")
		}
	}
	var disabled bool
	if e = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM account_controls WHERE user_id=? AND disabled=1)", id).Scan(&disabled); e != nil {
		return 0, e
	}
	if disabled {
		return 0, errors.New("账户已被禁用")
	}
	if _, e = tx.ExecContext(ctx, "UPDATE oauth_identities SET login=? WHERE provider='github' AND external_id=?", p.Login, external); e != nil {
		return 0, e
	}
	return id, tx.Commit()
}
func (s *Server) githubCallback(w http.ResponseWriter, r *http.Request) {
	id := r.URL.Query().Get("state")
	cookie, e := r.Cookie("qingyin_oauth")
	if e != nil {
		fail(w, 400, "登录验证失效，请重新发起登录")
		return
	}
	var browser []byte
	var verifier string
	var desktop bool
	var bind uint64
	e = s.DB.QueryRowContext(r.Context(), "SELECT browser_hash,verifier,desktop,bind_user FROM oauth_flows WHERE id=? AND status='waiting' AND expires_at>UTC_TIMESTAMP(6)", id).Scan(&browser, &verifier, &desktop, &bind)
	hash := sha256.Sum256([]byte(cookie.Value))
	if e != nil || subtle.ConstantTimeCompare(browser, hash[:]) != 1 {
		fail(w, 400, "登录验证失效，请重新发起登录")
		return
	}
	result, e := s.DB.ExecContext(r.Context(), "UPDATE oauth_flows SET status='processing' WHERE id=? AND status='waiting'", id)
	if e != nil {
		fail(w, 503, "登录暂不可用")
		return
	}
	n, _ := result.RowsAffected()
	if n != 1 {
		fail(w, 400, "登录请求已使用")
		return
	}
	c, e := s.githubConfig(r.Context())
	var profile githubProfile
	var user uint64
	if e == nil && c.Enabled && r.URL.Query().Get("error") == "" {
		exchange := s.githubExchange
		if exchange == nil {
			exchange = githubIdentity
		}
		profile, e = exchange(r.Context(), c, r.URL.Query().Get("code"), verifier, s.Cfg.Origin+"/api/auth/github/callback")
		if e == nil {
			if bind != 0 {
				user, e = s.githubManage(r.Context(), id, profile, bind)
			} else {
				user, e = s.githubUser(r.Context(), profile, bind)
			}
			if e == nil {
				s.importGithubAvatar(r.Context(), user, profile.AvatarURL)
			}
		}
	} else {
		e = errors.New("授权未完成")
	}
	status := "complete"
	if e != nil {
		status = "failed"
	}
	if _, err := s.DB.ExecContext(r.Context(), "UPDATE oauth_flows SET status=?,result_user=? WHERE id=?", status, user, id); err != nil {
		fail(w, 503, "登录暂不可用，请重新发起")
		return
	}
	if desktop {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		message := "GitHub 授权完成，请返回轻饮客户端。"
		if e != nil {
			message = "GitHub 授权未完成，请返回客户端重试。"
		}
		_, _ = io.WriteString(w, "<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><title>轻饮 · GitHub 登录</title><body><p>"+message+"</p></body></html>")
		return
	}
	http.Redirect(w, r, s.Cfg.Origin+"/?account=1&githubFlow="+url.QueryEscape(id), http.StatusSeeOther)
}
func (s *Server) githubFinish(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Flow   string `json:"flow"`
		Secret string `json:"secret"`
	}
	if !decode(w, r, &input) {
		return
	}
	tx, e := s.DB.BeginTx(r.Context(), nil)
	if e != nil {
		fail(w, 503, "登录暂不可用")
		return
	}
	defer tx.Rollback()
	var hash []byte
	var desktop, remember bool
	var status string
	var id, bind uint64
	e = tx.QueryRowContext(r.Context(), "SELECT ticket_hash,desktop,remember_login,status,result_user,bind_user FROM oauth_flows WHERE id=? AND expires_at>UTC_TIMESTAMP(6) FOR UPDATE", input.Flow).Scan(&hash, &desktop, &remember, &status, &id, &bind)
	secret := input.Secret
	if !desktop {
		cookie, err := r.Cookie("qingyin_oauth")
		if err != nil {
			fail(w, 400, "登录验证失效")
			return
		}
		secret = cookie.Value
	}
	actual := sha256.Sum256([]byte(secret))
	if e != nil || subtle.ConstantTimeCompare(hash, actual[:]) != 1 {
		fail(w, 400, "登录请求已过期或无效")
		return
	}
	if status == "waiting" || status == "processing" {
		respond(w, 200, map[string]bool{"pending": true})
		return
	}
	var mode string
	_ = tx.QueryRowContext(r.Context(), "SELECT mode FROM oauth_management WHERE flow_id=?", input.Flow).Scan(&mode)
	if _, e = tx.ExecContext(r.Context(), "DELETE FROM oauth_flows WHERE id=?", input.Flow); e != nil {
		fail(w, 503, "登录暂不可用")
		return
	}
	if e = tx.Commit(); e != nil {
		fail(w, 503, "登录暂不可用")
		return
	}
	if status != "complete" {
		fail(w, 400, "GitHub 授权未完成、账户已禁用或已有其他绑定，请重新核对")
		return
	}
	if bind != 0 {
		respond(w, 200, map[string]bool{"linked": mode != "verify", "verified": mode == "verify"})
		return
	}
	var u User
	var password []byte
	e = s.DB.QueryRowContext(r.Context(), "SELECT u.id,COALESCE(u.email,''),u.nickname,u.password_hash,COALESCE(a.image,''),COALESCE(g.login,'') FROM users u LEFT JOIN user_avatars a ON a.user_id=u.id LEFT JOIN oauth_identities g ON g.user_id=u.id AND g.provider='github' WHERE u.id=?", id).Scan(&u.ID, &u.Email, &u.Nickname, &password, &u.Avatar, &u.GithubLogin)
	if e != nil {
		fail(w, 401, "账户不存在或已失效")
		return
	}
	s.issue(w, r, u, password, remember)
}
