package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func TestWebVersionMatchesNotification(t *testing.T) {
	page, err := os.ReadFile("../../web/index.html")
	if err != nil || !strings.Contains(string(page), `<meta name="qingyin-version" content="`+applicationVersion+`">`) {
		t.Fatal("网页内置版本必须与服务端通知版本一致", err)
	}
}

func TestReleaseWatch(t *testing.T) {
	s := &Server{releases: releaseCache{data: releaseCatalog{"windows": {Version: "3.9.4", UpdateURL: "app.msi", Signature: "signed"}}, expires: time.Now().Add(time.Hour)}}
	for _, tc := range []struct {
		query, body string
		status      int
	}{
		{"platform=web&version=3.9.2", applicationVersion, 200},
		{"platform=desktop&version=3.9.2", "3.9.4", 200},
		{"platform=unknown&version=3.9.2", "参数无效", 400},
		{"platform=web&version=bad", "参数无效", 400},
	} {
		w := httptest.NewRecorder()
		s.guard(http.HandlerFunc(s.watchRelease)).ServeHTTP(w, httptest.NewRequest("GET", "/api/releases/watch?"+tc.query, nil))
		if w.Code != tc.status || !strings.Contains(w.Body.String(), tc.body) || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("通知响应异常：%d %s", w.Code, w.Body.String())
		}
	}
	// 没有新版本时保持连接，连接取消应及时释放；未签名的安装包不推送。
	for _, platform := range []string{"web", "desktop"} {
		s.releases.data["windows"].Signature = ""
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
		w := httptest.NewRecorder()
		s.watchRelease(w, httptest.NewRequest("GET", "/?platform="+platform+"&version="+applicationVersion, nil).WithContext(ctx))
		cancel()
		if w.Code != 204 {
			t.Fatalf("空通知应返回 204：%d", w.Code)
		}
	}
}

func TestReleaseWatchDeliversWhileConnected(t *testing.T) {
	s := &Server{releases: releaseCache{data: releaseCatalog{"windows": {Version: "3.9.3", UpdateURL: "app.msi", Signature: "signed"}}, expires: time.Now().Add(time.Hour)}}
	done := make(chan struct{})
	w := httptest.NewRecorder()
	go func() {
		s.watchRelease(w, httptest.NewRequest("GET", "/?platform=desktop&version=3.9.3", nil))
		close(done)
	}()
	select {
	case <-done:
		t.Fatal("未发布前不应通知")
	case <-time.After(50 * time.Millisecond):
	}
	s.releases.mu.Lock()
	s.releases.data = releaseCatalog{"windows": {Version: "3.9.4", UpdateURL: "app.msi", Signature: "signed"}}
	s.releases.mu.Unlock()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("发布后没有主动返回通知")
	}
	if w.Code != 200 || !strings.Contains(w.Body.String(), "3.9.4") {
		t.Fatal("新版本通知内容异常")
	}
}

func TestReleaseWatchSeparatesMacAndWindowsSignatures(t *testing.T) {
	for _, tc := range []struct{ platform, known, windowsSig, macSig, want string }{
		{"macos", "3.9.10", "windows", "", ""},
		{"macos", "3.9.10", "", "mac", "3.10.0"},
		{"desktop", "3.9.9", "", "mac", ""},
		{"desktop", "3.9.9", "windows", "mac", "3.9.10"},
		{"desktop", "3.9.10", "windows", "mac", ""},
		{"macos", "3.10.0", "windows", "mac", ""},
	} {
		catalog := releaseCatalog{"windows": {Version: "3.9.10", UpdateURL: "windows.msi", Signature: tc.windowsSig}, "macos": {Version: "3.10.0", UpdateURL: "app.tar.gz", Signature: tc.macSig}}
		s := &Server{releases: releaseCache{data: catalog, expires: time.Now().Add(time.Minute)}}
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
		w := httptest.NewRecorder()
		s.watchRelease(w, httptest.NewRequest("GET", "/api/releases/watch?platform="+tc.platform+"&version="+tc.known, nil).WithContext(ctx))
		cancel()
		if (tc.want == "" && w.Code != 204) || (tc.want != "" && (w.Code != 200 || !strings.Contains(w.Body.String(), tc.want))) {
			t.Fatalf("平台通知与签名不匹配 %+v，收到 %d %s", tc, w.Code, w.Body)
		}
	}
}
