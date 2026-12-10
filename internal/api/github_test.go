package api

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestGithubSecretsAndPKCE(t *testing.T) {
	s := &Server{Cfg: Config{CodeKey: strings.Repeat("a", 32), Origin: "https://water.test"}}
	secret := "private-client-secret"
	blob, e := s.sealSecret(secret)
	if e != nil || strings.Contains(blob, secret) {
		t.Fatal("密钥未加密", e)
	}
	plain, e := s.openSecret(blob)
	if e != nil || plain != secret {
		t.Fatal("密钥解密失败", e)
	}
	other := &Server{Cfg: Config{CodeKey: strings.Repeat("b", 32)}}
	if _, e = other.openSecret(blob); e == nil {
		t.Fatal("错误密钥不应解密")
	}
	u, _ := url.Parse(s.githubAuthorize(githubConfig{ClientID: "test"}, "state", "verifier"))
	q := u.Query()
	if u.Host != "github.com" || q.Get("scope") != "read:user" || q.Get("state") != "state" || q.Get("code_challenge_method") != "S256" || q.Get("redirect_uri") != "https://water.test/api/auth/github/callback" || q.Get("code_challenge") == "" {
		t.Fatal("授权参数无效")
	}
}

func TestGithubFlowIntegration(t *testing.T) {
	db := testDB(t)
	s := &Server{DB: db, Cfg: Config{CodeKey: strings.Repeat("a", 32), Origin: "https://water.test", Secure: true}, limits: map[string]bucket{}}
	ctx := context.Background()
	blob, _ := s.sealSecret(strings.Repeat("s", 40))
	if _, e := db.Exec("INSERT INTO oauth_config VALUES(1,'test',?,1)", blob); e != nil {
		t.Fatal(e)
	}
	calls := 0
	avatar, err := normalizeAvatar(testAvatar())
	if err != nil {
		t.Fatal(err)
	}
	s.githubAvatar = func(context.Context, string) (string, error) { return avatar, nil }
	s.githubExchange = func(_ context.Context, _ githubConfig, code, verifier, callback string) (githubProfile, error) {
		calls++
		if code != "code" || verifier == "" || callback != s.Cfg.Origin+"/api/auth/github/callback" {
			t.Fatal("兑换参数无效")
		}
		return githubProfile{ID: 123, Login: "tester", Name: "测试", AvatarURL: "https://avatars.githubusercontent.com/u/123"}, nil
	}
	call := func(handler http.HandlerFunc, method, path string, body any, cookie *http.Cookie, status int) *httptest.ResponseRecorder {
		t.Helper()
		b, _ := json.Marshal(body)
		r := httptest.NewRequest(method, path, bytes.NewReader(b))
		r.RemoteAddr = "192.0.2.1:1234"
		if cookie != nil {
			r.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		handler(w, r)
		if w.Code != status {
			t.Fatalf("%s: %d want %d %s", path, w.Code, status, w.Body.String())
		}
		return w
	}
	start := call(s.githubStart, "POST", "/", map[string]any{"rememberMe": true}, nil, 200)
	var started map[string]string
	json.Unmarshal(start.Body.Bytes(), &started)
	cookie := start.Result().Cookies()[0]
	if !cookie.HttpOnly || !cookie.Secure || cookie.SameSite != http.SameSiteLaxMode {
		t.Fatal("授权 Cookie 属性无效")
	}
	callback := "/api/auth/github/callback?code=code&state=" + started["flow"]
	call(s.githubCallback, "GET", callback, nil, nil, 400)
	wrong := *cookie
	wrong.Value = "wrong"
	call(s.githubCallback, "GET", callback, nil, &wrong, 400)
	if calls != 0 {
		t.Fatal("无效 state 不应兑换")
	}
	call(s.githubCallback, "GET", callback, nil, cookie, 303)
	call(s.githubCallback, "GET", callback, nil, cookie, 400)
	if calls != 1 {
		t.Fatal("回调重复兑换")
	}
	call(s.githubFinish, "POST", "/", map[string]string{"flow": started["flow"]}, &wrong, 400)
	finish := call(s.githubFinish, "POST", "/", map[string]string{"flow": started["flow"]}, cookie, 200)
	var result struct {
		User       User
		Token      string
		Remembered bool
	}
	json.Unmarshal(finish.Body.Bytes(), &result)
	if result.User.Avatar != avatar {
		t.Fatal("GitHub 登录响应应包含导入的头像")
	}
	if result.User.Email != "" || result.User.GithubLogin != "tester" || result.User.Role != "user" || !result.Remembered || len(result.Token) != 64 {
		t.Fatal("无邮箱用户登录失败", finish.Body.String())
	}
	call(s.githubFinish, "POST", "/", map[string]string{"flow": started["flow"]}, cookie, 400)
	id, e := s.githubUser(ctx, githubProfile{ID: 123, Login: "renamed"}, 0)
	if e != nil || id != result.User.ID {
		t.Fatal("改名导致账户重复", e)
	}
	second, e := s.githubUser(ctx, githubProfile{ID: 124, Login: "second"}, 0)
	if e != nil || second == id {
		t.Fatal("多个无邮箱账户无法注册", e)
	}
	if _, e = s.githubUser(ctx, githubProfile{ID: 123, Login: "renamed"}, second); e == nil {
		t.Fatal("不应抢占其他用户的绑定")
	}
	if _, e = db.Exec("INSERT INTO account_controls(user_id,disabled) VALUES(?,1)", id); e != nil {
		t.Fatal(e)
	}
	if _, e = s.githubUser(ctx, githubProfile{ID: 123, Login: "renamed"}, 0); e == nil {
		t.Fatal("禁用用户不应登录")
	}
	secret := strings.Repeat("a", 64)
	start = call(s.githubStart, "POST", "/", map[string]any{"desktop": true, "secret": secret}, nil, 200)
	json.Unmarshal(start.Body.Bytes(), &started)
	launch := call(s.githubLaunch, "GET", "/?flow="+started["flow"], nil, nil, 302)
	if len(launch.Result().Cookies()) != 1 {
		t.Fatal("缺少浏览器验证")
	}
	call(s.githubLaunch, "GET", "/?flow="+started["flow"], nil, nil, 400)
	call(s.githubFinish, "POST", "/", map[string]string{"flow": started["flow"], "secret": "wrong"}, nil, 400)
	pending := call(s.githubFinish, "POST", "/", map[string]string{"flow": started["flow"], "secret": secret}, nil, 200)
	if !strings.Contains(pending.Body.String(), "pending") {
		t.Fatal("应等待授权")
	}
	if _, e = db.Exec("UPDATE oauth_flows SET status='complete',result_user=? WHERE id=?", second, started["flow"]); e != nil {
		t.Fatal(e)
	}
	call(s.githubFinish, "POST", "/", map[string]string{"flow": started["flow"], "secret": secret}, nil, 200)
	hash := sha256.Sum256([]byte("expired"))
	if _, e = db.Exec("INSERT INTO oauth_flows(id,ticket_hash,verifier,desktop,remember_login,expires_at) VALUES(?,?,?,1,0,?)", strings.Repeat("b", 64), hash[:], "v", time.Now().UTC().Add(-time.Minute)); e != nil {
		t.Fatal(e)
	}
	call(s.githubFinish, "POST", "/", map[string]string{"flow": strings.Repeat("b", 64), "secret": "expired"}, nil, 400)
	h := New(db, s.Cfg)
	r := httptest.NewRequest("GET", "/api/leaderboard?period=week", nil)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 200 || strings.Contains(w.Body.String(), "email") || strings.Contains(w.Body.String(), "token") {
		t.Fatal("游客排行榜应仅返回公开信息", w.Body.String())
	}
	for _, path := range []string{"/api/state", "/api/admin/github", "/api/admin/users"} {
		r = httptest.NewRequest("GET", path, nil)
		w = httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != 401 {
			t.Fatal("私人接口不应开放", path, w.Code)
		}
	}
}
