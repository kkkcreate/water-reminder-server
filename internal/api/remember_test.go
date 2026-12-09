package api

import (
	"crypto/sha256"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/kkkcreate/water-reminder-server/internal/model"
	"golang.org/x/crypto/bcrypt"
)

func TestRememberedSessionLifetimeAndRevocation(t *testing.T) {
	db := testDB(t)
	settings, _ := json.Marshal(model.Fresh().Settings)
	hash, _ := bcrypt.GenerateFromPassword([]byte("remember-password-123"), 12)
	_, err := db.Exec("INSERT INTO users(email,nickname,password_hash,settings) VALUES(?,?,?,?)", "remember@example.test", "免登录测试", hash, settings)
	if err != nil {
		t.Fatal(err)
	}
	h := New(db, Config{Secure: true, WebDir: t.TempDir()})
	request := func(method, path, body, token string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, path, strings.NewReader(body))
		r.Header.Set("X-Qingyin-Request", "1")
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	for _, remember := range []bool{false, true} {
		body, _ := json.Marshal(map[string]any{"email": "remember@example.test", "password": "remember-password-123", "rememberMe": remember})
		w := request("POST", "/api/auth/login", string(body), "")
		if w.Code != 200 {
			t.Fatal(w.Body.String())
		}
		var session struct {
			Token      string
			ExpiresAt  time.Time
			Remembered bool
		}
		if err := json.Unmarshal(w.Body.Bytes(), &session); err != nil {
			t.Fatal(err)
		}
		days := 7
		if remember {
			days = 30
		}
		remaining := time.Until(session.ExpiresAt)
		if session.Remembered != remember || remaining < time.Duration(days)*24*time.Hour-time.Minute || remaining > time.Duration(days)*24*time.Hour {
			t.Fatal("会话有效期不正确")
		}
		cookies := w.Result().Cookies()
		if len(cookies) != 1 || !cookies[0].HttpOnly || !cookies[0].Secure || cookies[0].SameSite != http.SameSiteStrictMode {
			t.Fatal("Cookie 安全属性缺失")
		}
		if remember && (cookies[0].MaxAge != 30*86400 || cookies[0].Expires.IsZero()) {
			t.Fatal("免登录 Cookie 应持续 30 天")
		}
		if !remember && (cookies[0].MaxAge != 0 || !cookies[0].Expires.IsZero()) {
			t.Fatal("普通登录不能持久保存 Cookie")
		}
		tokenHash := sha256.Sum256([]byte(session.Token))
		var expiry time.Time
		if err := db.QueryRow("SELECT expires_at FROM sessions WHERE token_hash=?", tokenHash[:]).Scan(&expiry); err != nil {
			t.Fatal(err)
		}
		if delta := expiry.Sub(session.ExpiresAt); delta > time.Second || delta < -time.Second {
			t.Fatal("数据库有效期与响应不一致")
		}
		// 模拟关闭客户端后，仅凭已保存的令牌恢复身份。
		if request("GET", "/api/me", "", session.Token).Code != 200 {
			t.Fatal("会话无法恢复")
		}
		if _, err := db.Exec("UPDATE sessions SET expires_at=UTC_TIMESTAMP(6)-INTERVAL 1 SECOND WHERE token_hash=?", tokenHash[:]); err != nil {
			t.Fatal(err)
		}
		if request("GET", "/api/me", "", session.Token).Code != 401 {
			t.Fatal("过期会话仍然有效")
		}
		if _, err := db.Exec("UPDATE sessions SET expires_at=? WHERE token_hash=?", session.ExpiresAt, tokenHash[:]); err != nil {
			t.Fatal(err)
		}
		out := request("POST", "/api/auth/logout", "{}", session.Token)
		if out.Code != 200 || out.Result().Cookies()[0].MaxAge != -1 {
			t.Fatal("退出未清除 Cookie")
		}
		if request("GET", "/api/me", "", session.Token).Code != 401 {
			t.Fatal("退出后令牌仍可使用")
		}
	}
}
