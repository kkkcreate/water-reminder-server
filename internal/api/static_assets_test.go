package api

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestDownloadIllustration(t *testing.T) {
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "assets"), 0755); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile("../../web/assets/desktop.svg")
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"desktop.svg", "other.svg"} {
		if err := os.WriteFile(filepath.Join(dir, "assets", name), data, 0644); err != nil {
			t.Fatal(err)
		}
	}
	h := New(nil, Config{WebDir: dir})
	for _, tc := range []struct {
		method, path string
		code         int
	}{
		{"GET", "/assets/desktop.svg", 200},
		{"HEAD", "/assets/desktop.svg", 200},
		{"GET", "/assets/other.svg", 404},
	} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(tc.method, tc.path, nil))
		if w.Code != tc.code {
			t.Fatalf("%s %s: %d", tc.method, tc.path, w.Code)
		}
		if tc.code == 200 && w.Header().Get("Content-Type") != "image/svg+xml" {
			t.Error("下载页插画应使用 SVG 类型")
		}
		if tc.method == "GET" && tc.code == 200 && !strings.Contains(w.Body.String(), "<svg") {
			t.Error("缺少下载页插画")
		}
	}
}
