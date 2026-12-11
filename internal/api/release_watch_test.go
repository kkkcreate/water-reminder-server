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
	s := &Server{releases: releaseCache{data: &desktopRelease{Version: "3.9.4", Signature: "signed"}, expires: time.Now().Add(time.Hour)}}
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
		s.releases.data.Signature = ""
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
	s := &Server{releases: releaseCache{data: &desktopRelease{Version: "3.9.3", Signature: "signed"}, expires: time.Now().Add(time.Hour)}}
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
	s.releases.data = &desktopRelease{Version: "3.9.4", Signature: "signed"}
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
