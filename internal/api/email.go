package api

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"golang.org/x/crypto/bcrypt"
	"math/big"
	"net/http"
	"net/mail"
	"strings"
	"time"
)

func normalizeEmail(email string) (string, bool) {
	email = strings.ToLower(strings.TrimSpace(email))
	a, e := mail.ParseAddress(email)
	return email, e == nil && a.Address == email && len(email) <= 254
}
func (s *Server) codeHash(email, purpose, code string) []byte {
	h := hmac.New(sha256.New, []byte(s.Cfg.CodeKey))
	h.Write([]byte(email + "|" + purpose + "|" + code))
	return h.Sum(nil)
}
func (s *Server) sendCode(w http.ResponseWriter, r *http.Request) {
	if s.limited(r) {
		fail(w, 429, "操作过于频繁，请稍后重试")
		return
	}
	var v struct {
		Email   string `json:"email"`
		Purpose string `json:"purpose"`
	}
	if !decode(w, r, &v) {
		return
	}
	email, valid := normalizeEmail(v.Email)
	if s.administratorEmail(email) && (v.Purpose == "register" || v.Purpose == "reset" || v.Purpose == "bind") {
		fail(w, 403, "管理员账户不开放注册或邮箱找回，请使用服务器管理脚本")
		return
	}
	_, accountRequest := r.Context().Value(userKey{}).(User)
	if !valid || (v.Purpose != "register" && v.Purpose != "reset" && !(accountRequest && (v.Purpose == "bind" || v.Purpose == "security"))) {
		fail(w, 400, "邮箱或验证码用途无效")
		return
	}
	if s.Cfg.Mailer == nil || len(s.Cfg.CodeKey) < 32 {
		fail(w, 503, "邮件服务尚未配置，请联系管理员")
		return
	}
	tx, e := s.DB.BeginTx(r.Context(), nil)
	if e != nil {
		fail(w, 503, "验证码服务暂不可用")
		return
	}
	defer tx.Rollback()
	now := time.Now().UTC()
	_, e = tx.ExecContext(r.Context(), "INSERT IGNORE INTO email_codes(email,purpose,code_hash,expires_at,sent_at,window_start) VALUES(?,?,?, ?,?,?)", email, v.Purpose, make([]byte, 32), now, now.Add(-time.Hour), now)
	if e != nil {
		fail(w, 503, "验证码服务暂不可用")
		return
	}
	var sent, window time.Time
	var count int
	e = tx.QueryRowContext(r.Context(), "SELECT sent_at,window_start,sent_count FROM email_codes WHERE email=? AND purpose=? FOR UPDATE", email, v.Purpose).Scan(&sent, &window, &count)
	if e != nil {
		fail(w, 503, "验证码服务暂不可用")
		return
	}
	if now.Sub(sent) < time.Minute {
		fail(w, 429, "请等待 60 秒后再发送验证码")
		return
	}
	if now.Sub(window) >= time.Hour {
		window = now
		count = 0
	}
	if count >= 5 {
		fail(w, 429, "该邮箱发送次数过多，请一小时后再试")
		return
	}
	n, e := rand.Int(rand.Reader, big.NewInt(1000000))
	if e != nil {
		fail(w, 500, "验证码生成失败")
		return
	}
	code := fmt.Sprintf("%06d", n.Int64())
	_, e = tx.ExecContext(r.Context(), "UPDATE email_codes SET code_hash=?,expires_at=?,sent_at=?,window_start=?,sent_count=?,attempts=0 WHERE email=? AND purpose=?", s.codeHash(email, v.Purpose, code), now.Add(10*time.Minute), now, window, count+1, email, v.Purpose)
	if e != nil {
		fail(w, 503, "验证码服务暂不可用")
		return
	}
	if e = s.Cfg.Mailer.Send(r.Context(), email, v.Purpose, code); e != nil {
		fail(w, 503, "邮件发送失败，请稍后重试或联系管理员检查 SMTP 配置")
		return
	}
	if e = tx.Commit(); e != nil {
		fail(w, 503, "验证码保存失败，请稍后重新发送")
		return
	}
	respond(w, 200, map[string]string{"message": "验证码已发送，请检查收件箱和垃圾邮件；10 分钟内有效"})
}
func (s *Server) consumeCode(ctx context.Context, email, purpose, code string) error {
	invalid := errors.New("验证码无效、已使用或已过期，请重新获取")
	if len(code) != 6 {
		return invalid
	}
	tx, e := s.DB.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	var hash []byte
	var expiry time.Time
	var attempts int
	e = tx.QueryRowContext(ctx, "SELECT code_hash,expires_at,attempts FROM email_codes WHERE email=? AND purpose=? FOR UPDATE", email, purpose).Scan(&hash, &expiry, &attempts)
	if errors.Is(e, sql.ErrNoRows) {
		return invalid
	}
	if e != nil {
		return e
	}
	if attempts >= 5 || time.Now().UTC().After(expiry) {
		return invalid
	}
	if !hmac.Equal(hash, s.codeHash(email, purpose, code)) {
		if _, e = tx.ExecContext(ctx, "UPDATE email_codes SET attempts=attempts+1 WHERE email=? AND purpose=?", email, purpose); e != nil {
			return e
		}
		if e = tx.Commit(); e != nil {
			return e
		}
		return invalid
	}
	// 保留发送频率计数，将验证码标记为用尽，避免重发绕过限流。
	if _, e = tx.ExecContext(ctx, "UPDATE email_codes SET attempts=5 WHERE email=? AND purpose=?", email, purpose); e != nil {
		return e
	}
	return tx.Commit()
}
func (s *Server) resetPassword(w http.ResponseWriter, r *http.Request) {
	if s.limited(r) {
		fail(w, 429, "操作过于频繁，请稍后重试")
		return
	}
	var v struct {
		Email    string `json:"email"`
		Code     string `json:"code"`
		Password string `json:"password"`
	}
	if !decode(w, r, &v) {
		return
	}
	email, valid := normalizeEmail(v.Email)
	if s.administratorEmail(email) {
		fail(w, 403, "管理员密码仅可通过服务器脚本重设")
		return
	}
	if !valid || len(v.Password) < 12 || len(v.Password) > 72 {
		fail(w, 400, "邮箱无效或密码不在 12–72 字节范围内")
		return
	}
	if e := s.consumeCode(r.Context(), email, "reset", v.Code); e != nil {
		fail(w, 400, "验证码无效、已使用或已过期，请重新获取")
		return
	}
	hash, e := bcrypt.GenerateFromPassword([]byte(v.Password), 12)
	if e != nil {
		fail(w, 500, "重设密码失败")
		return
	}
	tx, e := s.DB.BeginTx(r.Context(), nil)
	if e != nil {
		fail(w, 500, "重设密码失败")
		return
	}
	defer tx.Rollback()
	if _, e = tx.ExecContext(r.Context(), "UPDATE users SET password_hash=? WHERE email=?", hash, email); e != nil {
		fail(w, 500, "重设密码失败")
		return
	}
	if _, e = tx.ExecContext(r.Context(), "UPDATE account_profiles p JOIN users u ON u.id=p.user_id SET p.has_password=1 WHERE u.email=?", email); e != nil {
		fail(w, 500, "重设密码失败")
		return
	}
	if _, e = tx.ExecContext(r.Context(), "DELETE s FROM sessions s JOIN users u ON s.user_id=u.id WHERE u.email=?", email); e != nil {
		fail(w, 500, "重设密码失败")
		return
	}
	if e = tx.Commit(); e != nil {
		fail(w, 500, "重设密码失败")
		return
	}
	respond(w, 200, map[string]string{"message": "如果该邮箱已注册，密码已更新，原登录会话已退出，请重新登录"})
}
