package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"github.com/go-sql-driver/mysql"
	"github.com/kkkcreate/water-reminder-server/internal/database"
	"github.com/kkkcreate/water-reminder-server/internal/model"
	"golang.org/x/crypto/bcrypt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

type testMail struct {
	mu    sync.Mutex
	codes map[string]string
}

func (m *testMail) Send(_ context.Context, email, purpose, code string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.codes[email+purpose] = code
	return nil
}
func (m *testMail) code(email, purpose string) string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.codes[email+purpose]
}
func testDB(t *testing.T) *sql.DB {
	t.Helper()
	dsn := os.Getenv("TEST_MYSQL_DSN")
	if dsn == "" {
		t.Skip("设置 TEST_MYSQL_DSN 可运行真实 MySQL 集成测试")
	}
	cfg, e := mysql.ParseDSN(dsn)
	if e != nil {
		t.Fatal(e)
	}
	cfg.DBName = ""
	cfg.ParseTime = true
	cfg.Loc = time.UTC
	admin, e := sql.Open("mysql", cfg.FormatDSN())
	if e != nil {
		t.Fatal(e)
	}
	name := fmt.Sprintf("qingyin_test_%d", time.Now().UnixNano())
	if _, e = admin.Exec("CREATE DATABASE " + name + " CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"); e != nil {
		t.Fatal(e)
	}
	cfg.DBName = name
	db, e := sql.Open("mysql", cfg.FormatDSN())
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { db.Close(); admin.Exec("DROP DATABASE " + name); admin.Close() })
	if e = database.Migrate(context.Background(), db); e != nil {
		t.Fatal(e)
	}
	return db
}
func TestMultiuserIntegration(t *testing.T) {
	db := testDB(t)
	mail := &testMail{codes: map[string]string{}}
	handler := New(db, Config{CodeKey: strings.Repeat("test-key", 8), Mailer: mail, Origin: "https://water.test", WebDir: t.TempDir()})
	seq := 0
	call := func(method, path, token string, body any, want int) []byte {
		t.Helper()
		b, _ := json.Marshal(body)
		r := httptest.NewRequest(method, path, bytes.NewReader(b))
		r.Header.Set("X-Qingyin-Request", "1")
		if token != "" {
			r.Header.Set("Authorization", "Bearer "+token)
		}
		seq++
		r.RemoteAddr = fmt.Sprintf("192.0.2.%d:1234", seq%250+1)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		return w.Body.Bytes()
	}
	credentials := func(email, password, code string) map[string]string {
		return map[string]string{"email": email, "password": password, "nickname": "测试昵称", "code": code}
	}
	send := func(email, purpose string) {
		call("POST", "/api/auth/email-code", "", map[string]string{"email": email, "purpose": purpose}, 200)
	}
	register := func(email string) string {
		send(email, "register")
		b := call("POST", "/api/auth/register", "", credentials(email, "correct-password-123", mail.code(email, "register")), 200)
		var v struct{ Token string }
		json.Unmarshal(b, &v)
		if len(v.Token) != 64 {
			t.Fatal("会话无效")
		}
		return v.Token
	}
	state := func(token string) model.Data {
		b := call("GET", "/api/state", token, nil, 200)
		var d model.Data
		if e := json.Unmarshal(b, &d); e != nil {
			t.Fatal(e)
		}
		return d
	}
	call("GET", "/api/state", "", nil, 401)
	call("POST", "/api/auth/register", "", credentials("first@example.test", "correct-password-123", "000000"), 400)
	a := register("first@example.test")
	b := register("second@example.test")
	wrongAccount := httptest.NewRequest("POST", "/api/migrations/local", strings.NewReader(`{}`))
	wrongAccount.Header.Set("Authorization", "Bearer "+a)
	wrongAccount.Header.Set("X-Qingyin-Request", "1")
	wrongAccount.Header.Set("X-Qingyin-Account", "99999999")
	blocked := httptest.NewRecorder()
	handler.ServeHTTP(blocked, wrongAccount)
	if blocked.Code != 409 {
		t.Fatal("跨标签页账户变更后应拒绝写入")
	}
	call("PUT", "/api/me/avatar", "", map[string]string{"image": testAvatar()}, 401)
	call("PUT", "/api/me/avatar", a, map[string]string{"image": "data:image/png;base64,YWJj"}, 400)
	avatarReply := call("PUT", "/api/me/avatar", a, map[string]string{"image": testAvatar()}, 200)
	var avatarUser User
	json.Unmarshal(avatarReply, &avatarUser)
	if avatarUser.Avatar == "" {
		t.Fatal("头像未保存")
	}
	if !bytes.Contains(call("GET", "/api/me", a, nil, 200), []byte(avatarUser.Avatar)) {
		t.Fatal("头像未持久化")
	}
	var otherUser User
	json.Unmarshal(call("GET", "/api/me", b, nil, 200), &otherUser)
	if otherUser.Avatar != "" {
		t.Fatal("头像修改了其他账户")
	}
	call("PUT", "/api/me/avatar", a, map[string]any{}, 400)
	call("PUT", "/api/me/avatar", a, map[string]any{"image": nil}, 400)
	if !bytes.Contains(call("GET", "/api/me", a, nil, 200), []byte(avatarUser.Avatar)) {
		t.Fatal("缺少头像字段不能清除已有头像")
	}
	call("PUT", "/api/me/avatar", a, map[string]string{"image": ""}, 200)
	var cleared User
	json.Unmarshal(call("GET", "/api/me", a, nil, 200), &cleared)
	if cleared.Avatar != "" {
		t.Fatal("删除头像未持久化")
	}
	call("PUT", "/api/me/avatar", a, map[string]string{"image": testAvatar()}, 200)
	call("POST", "/api/auth/email-code", "", map[string]string{"email": "first@example.test", "purpose": "register"}, 429)
	call("POST", "/api/auth/register", "", credentials("first@example.test", "correct-password-123", mail.code("first@example.test", "register")), 400)
	call("POST", "/api/auth/login", "", credentials("first@example.test", "incorrect-password", ""), 401)
	login := call("POST", "/api/auth/login", "", map[string]any{"email": "first@example.test", "password": "correct-password-123", "rememberMe": true}, 200)
	var secondSession struct{ Token string }
	json.Unmarshal(login, &secondSession)
	d := state(a)
	d.Settings.QuickAmounts = []int{300, 650}
	d.Settings.CloseAction = "exit"
	stale := d
	d.Records = []model.Record{{ID: "today-450", Amount: 450, Day: model.Today(), At: time.Now().UTC().Format(time.RFC3339Nano)}}
	call("PUT", "/api/state", a, d, 200)
	if state(a).Settings.QuickAmounts[1] != 650 || state(a).Settings.CloseAction != "exit" {
		t.Fatal("偏好未持久化")
	}
	call("PUT", "/api/state", a, stale, 409)
	if len(state(b).Records) != 0 {
		t.Fatal("账户数据泄漏")
	}
	legacy := model.Fresh()
	legacy.Records = []model.Record{{ID: "old-500", Amount: 500, Day: "2020-01-01", At: "2020-01-01T12:00:00+08:00"}}
	legacy.Goals = map[string]int{"2020-01-01": 1800}
	for i := 0; i < 2; i++ {
		reply := call("POST", "/api/migrations/local", a, legacy, 200)
		var v struct{ Imported, Skipped int }
		json.Unmarshal(reply, &v)
		if v.Imported != 1-i || v.Skipped != i {
			t.Fatal("迁移去重错误")
		}
	}
	if len(state(a).Records) != 2 || state(a).Goals["2020-01-01"] != 1800 {
		t.Fatal("迁移数据错误")
	}
	legacy.Records[0].Amount = 999
	call("POST", "/api/migrations/local", a, legacy, 400)
	if state(a).Records[0].Amount == 999 {
		t.Fatal("冲突未回滚")
	}
	dbb := state(b)
	dbb.Records = d.Records
	call("PUT", "/api/state", b, dbb, 200)
	for _, period := range []string{"day", "week", "month", "year"} {
		reply := call("GET", "/api/leaderboard?period="+period, a, nil, 200)
		var list struct {
			Items []struct {
				Rank, Amount int
				Nickname     string
			}
			Total int
		}
		json.Unmarshal(reply, &list)
		if !bytes.Contains(reply, []byte(avatarUser.Avatar)) {
			t.Fatal("排行榜缺少头像")
		}
		if list.Total != 2 || len(list.Items) != 2 || list.Items[0].Amount != 450 || list.Items[0].Rank != 1 || list.Items[1].Rank != 1 {
			t.Fatalf("排行榜错误 %s", reply)
		}
		if bytes.Contains(reply, []byte("@example.test")) {
			t.Fatal("排行榜暴露邮箱")
		}
	}
	call("GET", "/api/leaderboard?period=bad", a, nil, 400)
	settings, _ := json.Marshal(model.Fresh().Settings)
	for i := 0; i < 51; i++ {
		if _, e := db.Exec("INSERT INTO users(email,nickname,password_hash,settings) VALUES(?,?,?,?)", fmt.Sprintf("page%d@example.test", i), "分页用户", []byte("test"), settings); e != nil {
			t.Fatal(e)
		}
	}
	reply := call("GET", "/api/leaderboard?period=day&page=2", a, nil, 200)
	var paged struct {
		Items []any
		Total int
	}
	json.Unmarshal(reply, &paged)
	if paged.Total != 53 || len(paged.Items) != 3 {
		t.Fatal("分页错误")
	}
	reset := func(code string, want int) {
		call("POST", "/api/auth/reset-password", "", map[string]string{"email": "first@example.test", "code": code, "password": "updated-password-456"}, want)
	}
	send("first@example.test", "reset")
	for i := 0; i < 5; i++ {
		wrong := "000000"
		if mail.code("first@example.test", "reset") == wrong {
			wrong = "111111"
		}
		reset(wrong, 400)
	}
	reset(mail.code("first@example.test", "reset"), 400)
	db.Exec("UPDATE email_codes SET sent_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 61 SECOND) WHERE email=? AND purpose='reset'", "first@example.test")
	send("first@example.test", "reset")
	db.Exec("UPDATE email_codes SET expires_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND) WHERE email=? AND purpose='reset'", "first@example.test")
	reset(mail.code("first@example.test", "reset"), 400)
	db.Exec("UPDATE email_codes SET sent_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 61 SECOND) WHERE email=? AND purpose='reset'", "first@example.test")
	send("first@example.test", "reset")
	code := mail.code("first@example.test", "reset")
	reset(code, 200)
	reset(code, 400)
	call("GET", "/api/me", a, nil, 401)
	call("GET", "/api/me", secondSession.Token, nil, 401)
	call("GET", "/api/me", b, nil, 200)
	call("POST", "/api/auth/login", "", credentials("first@example.test", "correct-password-123", ""), 401)
	call("POST", "/api/auth/login", "", credentials("first@example.test", "updated-password-456", ""), 200)
	call("POST", "/api/auth/logout", b, map[string]string{}, 200)
	call("GET", "/api/me", b, nil, 401)
	for _, origin := range []string{"", "https://evil.test"} {
		r := httptest.NewRequest("POST", "/api/auth/login", strings.NewReader(`{}`))
		if origin != "" {
			r.Header.Set("X-Qingyin-Request", "1")
			r.Header.Set("Origin", origin)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != 403 {
			t.Fatal("请求来源校验失败")
		}
	}
}
func TestCookieAndRateLimit(t *testing.T) {
	db := testDB(t)
	mail := &testMail{codes: map[string]string{}}
	h := New(db, Config{Secure: true, CodeKey: strings.Repeat("key", 16), Mailer: mail, WebDir: t.TempDir()})
	settings, _ := json.Marshal(model.Fresh().Settings)
	hash, _ := bcrypt.GenerateFromPassword([]byte("cookie-password-123"), 12)
	if _, e := db.Exec("INSERT INTO users(email,nickname,password_hash,settings) VALUES(?,?,?,?)", "cookie@example.test", "Cookie 检查", hash, settings); e != nil {
		t.Fatal(e)
	}
	r := httptest.NewRequest("POST", "/api/auth/login", strings.NewReader(`{"email":"cookie@example.test","password":"cookie-password-123"}`))
	r.Header.Set("X-Qingyin-Request", "1")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	cookies := w.Result().Cookies()
	if len(cookies) != 1 || !cookies[0].HttpOnly || !cookies[0].Secure || cookies[0].SameSite != http.SameSiteStrictMode {
		t.Fatal("Cookie 安全属性缺失")
	}
	if cookies[0].MaxAge != 0 || !cookies[0].Expires.IsZero() {
		t.Fatal("未选择免登录时应使用浏览器会话 Cookie")
	}
	server := httptest.NewServer(h)
	defer server.Close()
	for i := 0; i < 31; i++ {
		// 使用格式错误的请求验证入口限流，避免竞态检测下密码计算跨过一分钟窗口。
		req, _ := http.NewRequest("POST", server.URL+"/api/auth/login", strings.NewReader(`{`))
		req.Header.Set("X-Qingyin-Request", "1")
		res, e := http.DefaultClient.Do(req)
		if e != nil {
			t.Fatal(e)
		}
		io.Copy(io.Discard, res.Body)
		res.Body.Close()
		if i < 30 && res.StatusCode != 400 {
			t.Fatal("限流窗口内的请求未正常进入格式验证")
		}
		if i == 30 && res.StatusCode != 429 {
			t.Fatal("登录限流未生效")
		}
	}
}

func TestBulkMigration(t *testing.T) {
	db := testDB(t)
	d := model.Fresh()
	settings, _ := json.Marshal(d.Settings)
	result, e := db.Exec("INSERT INTO users(email,nickname,password_hash,settings) VALUES(?,?,?,?)", "bulk@example.test", "批量测试", []byte("test"), settings)
	if e != nil {
		t.Fatal(e)
	}
	id, _ := result.LastInsertId()
	for i := 0; i < 2001; i++ {
		d.Records = append(d.Records, model.Record{ID: fmt.Sprintf("bulk-%d", i), Amount: 450, Day: "2020-01-01", At: "2020-01-01T00:00:00Z"})
	}
	d.Goals = map[string]int{"2020-01-01": 1800}
	d.Settings.Goal = 1800
	for i := 0; i < 2; i++ {
		saved, added, e := database.Save(context.Background(), db, uint64(id), d, true)
		if e != nil {
			t.Fatal(e)
		}
		if len(saved.Records) != 2001 || saved.Goals["2020-01-01"] != 1800 || saved.Settings.Goal != 1800 || added != (1-i)*2001 {
			t.Fatal("批量导入或重复迁移错误")
		}
	}
}
