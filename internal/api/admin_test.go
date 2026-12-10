package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/kkkcreate/water-reminder-server/internal/database"
	"github.com/kkkcreate/water-reminder-server/internal/model"
	"golang.org/x/crypto/bcrypt"
)

func TestAdministratorIntegration(t *testing.T) {
	db := testDB(t)
	owner, e := database.BootstrapAdministrator(context.Background(), db, "轻饮 <Owner@example.test>")
	if e != nil || owner != "owner@example.test" {
		t.Fatalf("管理员初始化失败 %q %v", owner, e)
	}
	again, e := database.BootstrapAdministrator(context.Background(), db, "other@example.test")
	if e != nil || again != owner {
		t.Fatal("发信邮箱变更不应转移管理员")
	}
	if e = database.Migrate(context.Background(), db); e != nil {
		t.Fatal(e)
	}
	sender := &testMail{codes: map[string]string{}}
	h := New(db, Config{AdminEmail: owner, CodeKey: strings.Repeat("k", 32), Mailer: sender, Origin: "https://water.test", WebDir: t.TempDir()})
	hash, _ := bcrypt.GenerateFromPassword([]byte("test-password-123"), bcrypt.MinCost)
	settings, _ := json.Marshal(model.Fresh().Settings)
	create := func(email string) uint64 {
		t.Helper()
		res, e := db.Exec("INSERT INTO users(email,nickname,password_hash,settings) VALUES(?,?,?,?)", email, "测试用户", hash, settings)
		if e != nil {
			t.Fatal(e)
		}
		id, _ := res.LastInsertId()
		return uint64(id)
	}
	var ownerID uint64
	if e = db.QueryRow("SELECT id FROM users WHERE email=?", owner).Scan(&ownerID); e != nil {
		t.Fatal("应自动创建未注册的管理员", e)
	}
	if _, e = db.Exec("UPDATE users SET password_hash=? WHERE id=?", hash, ownerID); e != nil {
		t.Fatal(e)
	}
	if _, e = database.BootstrapAdministrator(context.Background(), db, "changed@example.test"); e != nil {
		t.Fatal(e)
	}
	targetID := create("member@example.test")
	count := 0
	call := func(method, path, token string, body any, status int) []byte {
		t.Helper()
		data, _ := json.Marshal(body)
		r := httptest.NewRequest(method, path, bytes.NewReader(data))
		r.Header.Set("X-Qingyin-Request", "1")
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
		count++
		r.RemoteAddr = fmt.Sprintf("192.0.2.%d:1234", count)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s %s: %d, want %d: %s", method, path, w.Code, status, w.Body.String())
		}
		return w.Body.Bytes()
	}
	login := func(email string) string {
		t.Helper()
		b := call("POST", "/api/auth/login", "", map[string]string{"email": email, "password": "test-password-123"}, 200)
		var result struct {
			Token string
			User  User
		}
		json.Unmarshal(b, &result)
		if result.User.Role != map[bool]string{true: "admin", false: "user"}[email == owner] {
			t.Fatal("账户角色不正确")
		}
		return result.Token
	}
	admin := login(owner)
	for _, action := range []string{"email", "unlink_email", "password", "delete"} {
		call("POST", "/api/me/account", admin, map[string]string{"action": action, "email": "change@example.test", "password": "new-password-123", "confirmation": "注销"}, 403)
	}
	call("POST", "/api/auth/email-code", "", map[string]string{"email": owner, "purpose": "reset"}, 403)
	call("POST", "/api/auth/register", "", map[string]string{"email": owner, "password": "replace-password-123", "nickname": "attack", "code": "123456"}, 403)
	call("POST", "/api/auth/reset-password", "", map[string]string{"email": owner, "password": "replace-password-123", "code": "123456"}, 403)
	member := login("member@example.test")
	base := fmt.Sprintf("/api/admin/users/%d/", targetID)
	call("GET", "/api/admin/users", "", nil, 401)
	call("GET", "/api/admin/users", member, nil, 403)
	call("GET", "/api/admin/audit", member, nil, 403)
	for _, action := range []string{"disable", "enable", "logout", "delete"} {
		call("POST", base+action, member, map[string]string{"confirmation": "member@example.test"}, 403)
		call("POST", fmt.Sprintf("/api/admin/users/%d/%s", ownerID, action), admin, map[string]string{"confirmation": owner}, 403)
	}
	call("POST", "/api/auth/register", "", map[string]string{"role": "admin", "email": "attacker@example.test"}, 400)
	users := call("GET", "/api/admin/users?q=member", admin, nil, 200)
	var list struct {
		Total int
		Items []struct {
			User
			Disabled bool
		}
	}
	json.Unmarshal(users, &list)
	if list.Total != 1 || list.Items[0].ID != targetID || bytes.Contains(users, []byte("password")) {
		t.Fatal("账户搜索或敏感字段过滤失败")
	}
	call("GET", "/api/admin/users?status=unknown", admin, nil, 400)
	call("GET", "/api/admin/users?page=-1", admin, nil, 400)
	call("POST", "/api/admin/users/999999/disable", admin, map[string]string{}, 404)
	call("POST", base+"disable", admin, map[string]string{}, 200)
	call("GET", "/api/state", member, nil, 401)
	call("POST", "/api/auth/login", "", map[string]string{"email": "member@example.test", "password": "test-password-123"}, 403)
	// 即使取得正确密码，禁用账户也不能在签发会话阶段绕过检查。
	revoked := httptest.NewRecorder()
	server := &Server{DB: db, Cfg: Config{AdminEmail: owner}}
	server.issue(revoked, httptest.NewRequest("POST", "/", nil), User{ID: targetID, Email: "member@example.test"}, hash, true)
	if revoked.Code != 403 {
		t.Fatal("禁用状态未在签发会话时检查")
	}
	call("POST", base+"enable", admin, map[string]string{}, 200)
	call("GET", "/api/state", member, nil, 401)
	member = login("member@example.test")
	call("POST", base+"logout", admin, map[string]string{}, 200)
	call("GET", "/api/state", member, nil, 401)
	member = login("member@example.test")
	data := model.Fresh()
	data.Records = []model.Record{{ID: "record-one", Amount: 500, Day: model.Today(), At: model.Today() + "T10:00:00+08:00"}}
	call("PUT", "/api/state", member, data, 200)
	call("PUT", "/api/me/avatar", member, map[string]string{"image": testAvatar()}, 200)
	call("POST", "/api/auth/email-code", "", map[string]string{"email": "member@example.test", "purpose": "reset"}, 200)
	call("POST", base+"delete", admin, map[string]string{"confirmation": "wrong@example.test"}, 400)
	call("GET", "/api/state", member, nil, 200)
	call("POST", base+"delete", admin, map[string]string{"confirmation": "member@example.test"}, 200)
	call("GET", "/api/state", member, nil, 401)
	for _, table := range []string{"sessions", "records", "goals", "user_avatars", "account_controls"} {
		var n int
		if e := db.QueryRow("SELECT COUNT(*) FROM "+table+" WHERE user_id=?", targetID).Scan(&n); e != nil || n != 0 {
			t.Fatalf("%s 残留关联数据 %v", table, e)
		}
	}
	var codes int
	db.QueryRow("SELECT COUNT(*) FROM email_codes WHERE email='member@example.test'").Scan(&codes)
	if codes != 0 {
		t.Fatal("删除账户后验证码仍然存在")
	}
	audit := call("GET", "/api/admin/audit", admin, nil, 200)
	var history struct{ Items []struct{ Action string } }
	json.Unmarshal(audit, &history)
	if len(history.Items) != 4 || history.Items[0].Action != "delete" {
		t.Fatal("审计记录丢失")
	}
	call("GET", "/api/me", admin, nil, 200)
	create("extra@example.test")
	call("GET", "/api/admin/github", "", nil, 401)
	call("GET", "/api/admin/github", login("extra@example.test"), nil, 403)
	secret := strings.Repeat("s", 40)
	config := call("PUT", "/api/admin/github", admin, map[string]any{"clientId": "test-id", "clientSecret": secret, "enabled": true}, 400)
	config = call("PUT", "/api/admin/github", admin, map[string]any{"clientId": "test_id", "clientSecret": secret, "enabled": true}, 200)
	if strings.Contains(string(config), secret) {
		t.Fatal("配置泄露密钥")
	}
	var blob string
	db.QueryRow("SELECT secret_blob FROM oauth_config WHERE id=1").Scan(&blob)
	if blob == secret || blob == "" {
		t.Fatal("配置未加密")
	}
	call("PUT", "/api/admin/github", admin, map[string]any{"clientId": "test_id", "clientSecret": "", "enabled": true}, 200)
	call("PUT", "/api/admin/github", admin, map[string]any{"clientId": "changed", "clientSecret": "", "enabled": true}, 400)
	githubID, err := (&Server{DB: db}).githubUser(context.Background(), githubProfile{ID: 999, Login: "github-only"}, 0)
	if err != nil {
		t.Fatal(err)
	}
	call("GET", "/api/admin/users", admin, nil, 200)
	call("POST", fmt.Sprintf("/api/admin/users/%d/delete", githubID), admin, map[string]string{"confirmation": fmt.Sprintf("#%d", githubID)}, 200)
	var remaining int
	db.QueryRow("SELECT COUNT(*) FROM oauth_identities WHERE user_id=?", githubID).Scan(&remaining)
	if remaining != 0 {
		t.Fatal("GitHub 绑定未删除")
	}
	if _, err := db.Exec("INSERT INTO records(user_id,record_id,amount,day,recorded_at) VALUES(?,'developer-test',5000,?,'2026-12-10T00:00:00Z')", ownerID, model.Today()); err != nil {
		t.Fatal(err)
	}
	for _, period := range []string{"day", "week", "month", "year"} {
		var ranking struct {
			Items []struct {
				UserID uint64
				Rank   int
			}
			Total int
		}
		json.Unmarshal(call("GET", "/api/leaderboard?period="+period, "", nil, 200), &ranking)
		var normal int
		db.QueryRow("SELECT COUNT(*) FROM users WHERE id<>?", ownerID).Scan(&normal)
		if ranking.Total != normal {
			t.Fatal("排行榜人数包含管理员")
		}
		for _, item := range ranking.Items {
			if item.UserID == ownerID {
				t.Fatal("排行榜泄露管理员")
			}
		}
		if len(ranking.Items) > 0 && ranking.Items[0].Rank != 1 {
			t.Fatal("排名有缺口")
		}
	}
	if err := database.ResetAdministratorPassword(context.Background(), db, []byte("script-only-password-123")); err != nil {
		t.Fatal(err)
	}
	call("GET", "/api/me", admin, nil, 401)
	call("POST", "/api/auth/login", "", map[string]string{"email": owner, "password": "test-password-123"}, 401)
	call("POST", "/api/auth/login", "", map[string]string{"email": owner, "password": "script-only-password-123"}, 200)
	// 管理员已固定到用户编号后，修改配置或注册其他邮箱不能转移权限。
	newOwner := "new-owner@example.test"
	newServer := New(db, Config{AdminEmail: newOwner, CodeKey: strings.Repeat("k", 32), Mailer: sender, WebDir: t.TempDir()})
	h = newServer
	call("POST", "/api/auth/email-code", "", map[string]string{"email": newOwner, "purpose": "register"}, 200)
	registered := call("POST", "/api/auth/register", "", map[string]string{"email": newOwner, "nickname": "管理员", "password": "test-password-123", "code": sender.code(newOwner, "register")}, 200)
	var result struct{ User User }
	json.Unmarshal(registered, &result)
	if result.User.Role != "user" {
		t.Fatal("配置变更不应转移已有管理员身份")
	}
}
