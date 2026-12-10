package api

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-sql-driver/mysql"
	"golang.org/x/crypto/bcrypt"
)

var usernamePattern = regexp.MustCompile(`^[a-zA-Z0-9_][a-zA-Z0-9_.-]{2,31}$`)

func (s *Server) administratorEmail(email string) bool {
	var fixed string
	err := s.DB.QueryRow("SELECT email FROM administrator WHERE id=1").Scan(&fixed)
	if errors.Is(err, sql.ErrNoRows) {
		fixed = s.Cfg.AdminEmail
	} else if err != nil {
		return true
	}
	return fixed != "" && strings.EqualFold(email, fixed)
}

func (s *Server) decorateUser(ctx context.Context, u *User) error {
	err := s.DB.QueryRowContext(ctx, "SELECT username,has_password FROM account_profiles WHERE user_id=?", u.ID).Scan(&u.Username, &u.HasPassword)
	if errors.Is(err, sql.ErrNoRows) {
		_, err = s.DB.ExecContext(ctx, "INSERT IGNORE INTO account_profiles(user_id,username,has_password) SELECT id,CONCAT('user_',id),email IS NOT NULL FROM users WHERE id=?", u.ID)
		if err == nil {
			err = s.DB.QueryRowContext(ctx, "SELECT username,has_password FROM account_profiles WHERE user_id=?", u.ID).Scan(&u.Username, &u.HasPassword)
		}
	}
	if err != nil {
		return err
	}
	u.Role = s.accountRole(u.ID, u.Email)
	return nil
}

func (s *Server) accountRole(id uint64, email string) string {
	var owner sql.NullInt64
	err := s.DB.QueryRow("SELECT user_id FROM administrator_account WHERE id=1").Scan(&owner)
	if err == nil {
		if owner.Valid && uint64(owner.Int64) == id {
			return "admin"
		}
		return "user"
	}
	if errors.Is(err, sql.ErrNoRows) {
		return s.role(email)
	}
	return "user"
}

func (s *Server) sendAccountCode(w http.ResponseWriter, r *http.Request) {
	u := r.Context().Value(userKey{}).(User)
	var input struct {
		Email   string `json:"email"`
		Purpose string `json:"purpose"`
	}
	if !decode(w, r, &input) {
		return
	}
	if input.Purpose == "security" {
		input.Email = u.Email
	}
	if input.Purpose != "security" && input.Purpose != "bind" {
		fail(w, 400, "验证码用途无效")
		return
	}
	if input.Email == "" {
		fail(w, 400, "请使用 GitHub 验证身份")
		return
	}
	data, _ := json.Marshal(input)
	r.Body = io.NopCloser(bytes.NewReader(data))
	s.sendCode(w, r)
}

func (s *Server) verifyAccount(w http.ResponseWriter, r *http.Request) {
	if s.limited(r) {
		fail(w, 429, "操作过于频繁，请稍后重试")
		return
	}
	u := r.Context().Value(userKey{}).(User)
	var input struct {
		Password string `json:"password"`
		Code     string `json:"code"`
	}
	if !decode(w, r, &input) {
		return
	}
	if input.Code != "" {
		if u.Email == "" || s.consumeCode(r.Context(), u.Email, "security", input.Code) != nil {
			fail(w, 400, "验证码无效或已过期")
			return
		}
	}
	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, 503, "验证暂不可用")
		return
	}
	defer tx.Rollback()
	var hash []byte
	var email string
	if err = tx.QueryRowContext(r.Context(), "SELECT password_hash,COALESCE(email,'') FROM users WHERE id=? FOR UPDATE", u.ID).Scan(&hash, &email); err != nil {
		fail(w, 401, "账户已失效")
		return
	}
	if input.Code != "" {
		if email != u.Email {
			fail(w, 409, "账户信息已变更，请重试")
			return
		}
	} else if !u.HasPassword || bcrypt.CompareHashAndPassword(hash, []byte(input.Password)) != nil {
		fail(w, 400, "当前密码不正确")
		return
	}
	session := sha256.Sum256([]byte(token(r)))
	if err = grantVerification(r.Context(), tx, u.ID, session[:]); err != nil {
		fail(w, 401, "登录已失效")
		return
	}
	if tx.Commit() != nil {
		fail(w, 503, "身份验证失败，请重试")
		return
	}
	respond(w, 200, map[string]bool{"verified": true})
}

func grantVerification(ctx context.Context, tx *sql.Tx, user uint64, session []byte) error {
	var valid bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND user_id=? AND expires_at>UTC_TIMESTAMP(6))", session, user).Scan(&valid); err != nil {
		return err
	}
	if !valid {
		return errors.New("登录已失效")
	}
	_, err := tx.ExecContext(ctx, "INSERT INTO account_verifications(session_hash,user_id,expires_at) VALUES(?,?,?) ON DUPLICATE KEY UPDATE expires_at=?", session, user, time.Now().UTC().Add(5*time.Minute), time.Now().UTC().Add(5*time.Minute))
	return err
}

func verifiedSession(ctx context.Context, tx *sql.Tx, user uint64, session []byte) bool {
	var valid bool
	err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM account_verifications v JOIN sessions s ON s.token_hash=v.session_hash WHERE v.session_hash=? AND v.user_id=? AND v.expires_at>UTC_TIMESTAMP(6) AND s.expires_at>UTC_TIMESTAMP(6))", session, user).Scan(&valid)
	return err == nil && valid
}

func (s *Server) accountAction(w http.ResponseWriter, r *http.Request) {
	if s.limited(r) {
		fail(w, 429, "操作过于频繁，请稍后重试")
		return
	}
	u := r.Context().Value(userKey{}).(User)
	var v struct {
		Action       string `json:"action"`
		Username     string `json:"username"`
		Nickname     string `json:"nickname"`
		Email        string `json:"email"`
		Code         string `json:"code"`
		Password     string `json:"password"`
		Confirmation string `json:"confirmation"`
	}
	if !decode(w, r, &v) {
		return
	}
	if u.Role == "admin" && (v.Action == "email" || v.Action == "unlink_email" || v.Action == "password" || v.Action == "delete") {
		fail(w, 403, "管理员邮箱固定，密码仅可通过服务器脚本重设，账户不能注销")
		return
	}
	tx, err := s.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, 503, "账户服务暂不可用")
		return
	}
	defer tx.Rollback()
	var email string
	if err = tx.QueryRowContext(r.Context(), "SELECT COALESCE(email,'') FROM users WHERE id=? FOR UPDATE", u.ID).Scan(&email); err != nil {
		fail(w, 401, "账户已失效")
		return
	}
	session := sha256.Sum256([]byte(token(r)))
	var active bool
	if err = tx.QueryRowContext(r.Context(), "SELECT EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND user_id=? AND expires_at>UTC_TIMESTAMP(6))", session[:], u.ID).Scan(&active); err != nil || !active {
		fail(w, 401, "登录已失效")
		return
	}
	if v.Action != "username" && v.Action != "nickname" && !verifiedSession(r.Context(), tx, u.ID, session[:]) {
		fail(w, 403, "请先验证身份")
		return
	}
	var github bool
	if err = tx.QueryRowContext(r.Context(), "SELECT EXISTS(SELECT 1 FROM oauth_identities WHERE user_id=? AND provider='github')", u.ID).Scan(&github); err != nil {
		fail(w, 503, "账户服务暂不可用")
		return
	}
	switch v.Action {
	case "username":
		v.Username = strings.ToLower(strings.TrimSpace(v.Username))
		if !usernamePattern.MatchString(v.Username) || (strings.HasPrefix(v.Username, "user_") && v.Username != "user_"+strconv.FormatUint(u.ID, 10)) {
			fail(w, 400, "用户名需 3–32 位字母、数字、点、短横线或下划线，user_ 前缀保留")
			return
		}
		_, err = tx.ExecContext(r.Context(), "UPDATE account_profiles SET username=? WHERE user_id=?", v.Username, u.ID)
	case "nickname":
		v.Nickname = strings.TrimSpace(v.Nickname)
		if utf8.RuneCountInString(v.Nickname) < 1 || utf8.RuneCountInString(v.Nickname) > 40 {
			fail(w, 400, "昵称需 1–40 字")
			return
		}
		_, err = tx.ExecContext(r.Context(), "UPDATE users SET nickname=? WHERE id=?", v.Nickname, u.ID)
		u.Nickname = v.Nickname
	case "password":
		if len(v.Password) < 12 || len(v.Password) > 72 {
			fail(w, 400, "密码需 12–72 字节")
			return
		}
		var hash []byte
		hash, err = bcrypt.GenerateFromPassword([]byte(v.Password), 12)
		if err == nil {
			_, err = tx.ExecContext(r.Context(), "UPDATE users SET password_hash=? WHERE id=?", hash, u.ID)
		}
		if err == nil {
			_, err = tx.ExecContext(r.Context(), "UPDATE account_profiles SET has_password=1 WHERE user_id=?", u.ID)
		}
	case "email":
		var valid bool
		v.Email, valid = normalizeEmail(v.Email)
		if !valid || v.Email == email {
			fail(w, 400, "请输入新的有效邮箱")
			return
		}
		if s.consumeCode(r.Context(), v.Email, "bind", v.Code) != nil {
			fail(w, 400, "新邮箱验证码无效或已过期")
			return
		}
		_, err = tx.ExecContext(r.Context(), "UPDATE users SET email=? WHERE id=?", v.Email, u.ID)
		u.Email = v.Email
	case "unlink_email":
		if !github {
			fail(w, 409, "邮箱和 GitHub 至少需要保留一个")
			return
		}
		_, err = tx.ExecContext(r.Context(), "UPDATE users SET email=NULL WHERE id=?", u.ID)
		u.Email = ""
	case "unlink_github":
		if email == "" {
			fail(w, 409, "邮箱和 GitHub 至少需要保留一个")
			return
		}
		_, err = tx.ExecContext(r.Context(), "DELETE FROM oauth_identities WHERE user_id=? AND provider='github'", u.ID)
		u.GithubLogin = ""
	case "delete":
		if v.Confirmation != "注销" {
			fail(w, 400, "请输入“注销”确认永久删除")
			return
		}
		_, err = tx.ExecContext(r.Context(), "DELETE FROM admin_audit WHERE actor_id=? OR target_id=?", u.ID, u.ID)
		if err == nil {
			_, err = tx.ExecContext(r.Context(), "DELETE FROM users WHERE id=?", u.ID)
		}
	default:
		fail(w, 400, "账户操作无效")
		return
	}
	if err != nil {
		var duplicate *mysql.MySQLError
		if errors.As(err, &duplicate) && duplicate.Number == 1062 {
			fail(w, 409, "用户名或邮箱已被其他账户使用")
		} else {
			fail(w, 503, "账户修改失败，请重试")
		}
		return
	}
	if v.Action != "username" && v.Action != "nickname" {
		if _, err = tx.ExecContext(r.Context(), "DELETE FROM oauth_flows WHERE bind_user=? OR result_user=?", u.ID, u.ID); err == nil {
			_, err = tx.ExecContext(r.Context(), "DELETE FROM account_verifications WHERE user_id=?", u.ID)
		}
		if err == nil {
			_, err = tx.ExecContext(r.Context(), "DELETE FROM sessions WHERE user_id=? AND token_hash<>?", u.ID, session[:])
		}
		if err == nil && (v.Action == "delete" || v.Action == "email" || v.Action == "unlink_email") {
			_, err = tx.ExecContext(r.Context(), "DELETE FROM email_codes WHERE email=?", email)
		}
	}
	if err != nil || tx.Commit() != nil {
		fail(w, 503, "账户修改未完成，请刷新核对")
		return
	}
	if v.Action == "delete" {
		http.SetCookie(w, &http.Cookie{Name: "qingyin_session", Path: "/", MaxAge: -1, HttpOnly: true, Secure: s.Cfg.Secure, SameSite: http.SameSiteStrictMode})
		respond(w, 200, map[string]bool{"deleted": true})
		return
	}
	if err = s.decorateUser(r.Context(), &u); err != nil {
		fail(w, 503, "请刷新账户信息")
		return
	}
	respond(w, 200, u)
}
