package api

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/kkkcreate/water-reminder-server/internal/database"
)

func TestAccountManagementIntegration(t *testing.T) {
	db := testDB(t)
	mail := &testMail{codes: map[string]string{}}
	s := &Server{DB: db, Cfg: Config{Mailer: mail, CodeKey: strings.Repeat("k", 32)}, limits: map[string]bucket{}}
	h := New(db, s.Cfg)
	seq := 0
	call := func(method, path, token string, body any, want int) map[string]any {
		t.Helper()
		seq++
		data, _ := json.Marshal(body)
		r := httptest.NewRequest(method, path, bytes.NewReader(data))
		r.Header.Set("X-Qingyin-Request", "1")
		r.Header.Set("Authorization", "Bearer "+token)
		r.RemoteAddr = fmt.Sprintf("192.0.2.%d:1234", seq)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s: %d want %d %s", method, path, w.Code, want, w.Body.String())
		}
		var out map[string]any
		json.Unmarshal(w.Body.Bytes(), &out)
		return out
	}
	register := func(email, username string) string {
		call("POST", "/api/auth/email-code", "", map[string]string{"email": email, "purpose": "register"}, 200)
		result := call("POST", "/api/auth/register", "", map[string]string{"email": email, "username": username, "nickname": "初始昵称", "password": "password-for-test-123", "code": mail.code(email, "register")}, 200)
		return result["token"].(string)
	}
	first := register("first@example.test", "first-user")
	second := register("second@example.test", "second-user")
	call("POST", "/api/me/account", first, map[string]string{"action": "username", "username": "SECOND-USER"}, 409)
	changed := call("POST", "/api/me/account", first, map[string]string{"action": "username", "username": "renamed-user"}, 200)
	if changed["nickname"] != "初始昵称" {
		t.Fatal("修改用户名影响昵称")
	}
	changed = call("POST", "/api/me/account", first, map[string]string{"action": "nickname", "nickname": "共同昵称"}, 200)
	if changed["username"] != "renamed-user" {
		t.Fatal("修改昵称影响用户名")
	}
	call("POST", "/api/me/account", second, map[string]string{"action": "nickname", "nickname": "共同昵称"}, 200)
	call("POST", "/api/me/account", first, map[string]string{"action": "nickname", "nickname": " "}, 400)
	call("POST", "/api/me/account", first, map[string]string{"action": "nickname", "nickname": strings.Repeat("字", 41)}, 400)
	call("POST", "/api/auth/login", "", map[string]string{"email": "共同昵称", "password": "password-for-test-123"}, 401)
	call("POST", "/api/auth/login", "", map[string]string{"email": "RENAMED-USER", "password": "password-for-test-123"}, 200)
	call("POST", "/api/auth/login", "", map[string]string{"email": "first-user", "password": "password-for-test-123"}, 401)
	call("POST", "/api/me/account", first, map[string]string{"action": "delete", "confirmation": "注销"}, 403)
	verify := func(token string) {
		call("POST", "/api/me/verify", token, map[string]string{"password": "password-for-test-123"}, 200)
	}
	verify(first)
	call("POST", "/api/me/account", first, map[string]string{"action": "unlink_email"}, 409)
	u := call("GET", "/api/me", first, nil, 200)
	id := uint64(u["id"].(float64))
	if _, err := s.githubUser(context.Background(), githubProfile{ID: 7001, Login: "old-github"}, id); err != nil {
		t.Fatal(err)
	}
	call("POST", "/api/me/account", first, map[string]string{"action": "unlink_email"}, 200)
	call("POST", "/api/auth/login", "", map[string]string{"email": "first@example.test", "password": "password-for-test-123"}, 401)
	call("POST", "/api/auth/login", "", map[string]string{"email": "renamed-user", "password": "password-for-test-123"}, 200)
	verify(first)
	call("POST", "/api/me/account", first, map[string]string{"action": "unlink_github"}, 409)
	call("POST", "/api/me/email-code", first, map[string]string{"purpose": "bind", "email": "new@example.test"}, 200)
	call("POST", "/api/me/account", first, map[string]string{"action": "email", "email": "new@example.test", "code": "000000"}, 400)
	call("POST", "/api/me/account", first, map[string]string{"action": "email", "email": "new@example.test", "code": mail.code("new@example.test", "bind")}, 200)
	call("POST", "/api/auth/login", "", map[string]string{"email": "new@example.test", "password": "password-for-test-123"}, 200)
	// 并发解绑由用户行锁串行执行，只有其中一种方式可以被移除。
	verify(first)
	codes := make(chan int, 2)
	var wg sync.WaitGroup
	for _, action := range []string{"unlink_email", "unlink_github"} {
		wg.Add(1)
		go func(action string) {
			defer wg.Done()
			data, _ := json.Marshal(map[string]string{"action": action})
			r := httptest.NewRequest("POST", "/api/me/account", bytes.NewReader(data))
			r.Header.Set("X-Qingyin-Request", "1")
			r.Header.Set("Authorization", "Bearer "+first)
			r.RemoteAddr = "198.51.100.1:1234"
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			codes <- w.Code
		}(action)
	}
	wg.Wait()
	close(codes)
	success := 0
	for code := range codes {
		if code == 200 {
			success++
		} else if code != 403 && code != 409 {
			t.Fatal(code)
		}
	}
	if success != 1 {
		t.Fatal("并发解绑未保留登录方式")
	}
	verify(first)
	call("POST", "/api/me/account", first, map[string]string{"action": "delete", "confirmation": "错误"}, 400)
	if _, err := db.Exec("INSERT INTO admin_audit(actor_id,target_id,action) VALUES(?,?,'test')", id, id); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec("INSERT INTO oauth_flows(id,ticket_hash,verifier,desktop,remember_login,bind_user,expires_at) VALUES(?,?,?,1,1,?,?)", strings.Repeat("f", 64), make([]byte, 32), "v", id, time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	call("POST", "/api/me/account", first, map[string]string{"action": "delete", "confirmation": "注销"}, 200)
	for _, table := range []string{"users", "account_profiles", "user_avatars", "sessions", "records", "goals", "account_controls", "oauth_identities", "account_verifications"} {
		column := "user_id"
		if table == "users" {
			column = "id"
		}
		var n int
		if err := db.QueryRow("SELECT COUNT(*) FROM "+table+" WHERE "+column+"=?", id).Scan(&n); err != nil || n != 0 {
			t.Fatal("注销数据未清除", table, n, err)
		}
	}
	var n int
	db.QueryRow("SELECT COUNT(*) FROM oauth_flows WHERE bind_user=? OR result_user=?", id, id).Scan(&n)
	if n != 0 {
		t.Fatal("授权流程未清理")
	}
	db.QueryRow("SELECT COUNT(*) FROM admin_audit WHERE actor_id=? OR target_id=?", id, id).Scan(&n)
	if n != 0 {
		t.Fatal("审计身份未清理")
	}
	call("GET", "/api/me", first, nil, 401)
	call("GET", "/api/me", second, nil, 200)
	if err := database.Migrate(context.Background(), db); err != nil {
		t.Fatal("重复迁移失败", err)
	}
}

func TestGithubManagementIdentityIntegration(t *testing.T) {
	db := testDB(t)
	s := &Server{DB: db}
	ctx := context.Background()
	id, err := s.githubUser(ctx, githubProfile{ID: 8001, Login: "old"}, 0)
	if err != nil {
		t.Fatal(err)
	}
	other, err := s.githubUser(ctx, githubProfile{ID: 8002, Login: "occupied"}, 0)
	if err != nil || other == id {
		t.Fatal(err)
	}
	var u User
	u.ID = id
	if err = s.decorateUser(ctx, &u); err != nil {
		t.Fatal(err)
	}
	if u.HasPassword {
		t.Fatal("GitHub 新账户不应标记已设置密码")
	}
	session := sha256.Sum256([]byte("session"))
	if _, err = db.Exec("INSERT INTO sessions VALUES(?,?,?)", session[:], id, time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	flow := strings.Repeat("a", 64)
	create := func(mode, expected string) {
		t.Helper()
		db.Exec("DELETE FROM oauth_flows WHERE id=?", flow)
		if _, err = db.Exec("INSERT INTO oauth_flows(id,ticket_hash,verifier,desktop,remember_login,bind_user,expires_at) VALUES(?,?,?,1,1,?,?)", flow, make([]byte, 32), "v", id, time.Now().Add(time.Hour)); err != nil {
			t.Fatal(err)
		}
		if _, err = db.Exec("INSERT INTO oauth_management VALUES(?,?,?,?)", flow, session[:], mode, expected); err != nil {
			t.Fatal(err)
		}
	}
	create("verify", "8001")
	if _, err = s.githubManage(ctx, flow, githubProfile{ID: 8002, Login: "occupied"}, id); err == nil {
		t.Fatal("不能用其他 GitHub 验证身份")
	}
	if _, err = s.githubManage(ctx, flow, githubProfile{ID: 8001, Login: "old"}, id); err != nil {
		t.Fatal(err)
	}
	create("replace", "8001")
	if _, err = s.githubManage(ctx, flow, githubProfile{ID: 8002, Login: "occupied"}, id); err == nil {
		t.Fatal("不能抢占其他绑定")
	}
	var current string
	db.QueryRow("SELECT external_id FROM oauth_identities WHERE user_id=?", id).Scan(&current)
	if current != "8001" {
		t.Fatal("失败时未保留旧绑定")
	}
	if _, err = s.githubManage(ctx, flow, githubProfile{ID: 8003, Login: "new"}, id); err != nil {
		t.Fatal(err)
	}
	db.QueryRow("SELECT external_id FROM oauth_identities WHERE user_id=?", id).Scan(&current)
	if current != "8003" {
		t.Fatal("更换未生效")
	}
	create("replace", "8001")
	if _, err = s.githubManage(ctx, flow, githubProfile{ID: 8004, Login: "stale"}, id); err == nil {
		t.Fatal("过期绑定流程不应覆盖新绑定")
	}
}
