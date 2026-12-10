package api

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestReleaseValidation(t *testing.T) {
	raw := `{"tag_name":"v3.4.0","published_at":"2026-12-10T01:00:00Z","assets":[{"name":"qingyin-3.4.0-windows-x64.msi","browser_download_url":"https://github.com/kkkcreate/water-reminder/releases/download/v3.4.0/qingyin-3.4.0-windows-x64.msi","size":100}]}`
	var input githubRelease
	json.Unmarshal([]byte(raw), &input)
	result, e := releaseMetadata(input)
	if e != nil || result.Version != "3.4.0" {
		t.Fatal(e)
	}
	for _, invalid := range []string{strings.ReplaceAll(raw, "github.com/kkkcreate", "evil.test/kkkcreate"), strings.ReplaceAll(raw, "v3.4.0", "v3.4.0-beta.1"), strings.ReplaceAll(raw, "https:", "http:"), strings.ReplaceAll(raw, `"size":100`, `"size":0`), strings.Replace(raw, `"assets":`, `"draft":true,"assets":`, 1)} {
		json.Unmarshal([]byte(invalid), &input)
		if _, e = releaseMetadata(input); e == nil {
			t.Fatal("无效版本被接受", invalid)
		}
	}
	s := &Server{releases: releaseCache{data: &result, expires: time.Now().Add(time.Minute)}}
	w := httptest.NewRecorder()
	s.desktopUpdate(w, httptest.NewRequest("GET", "/", nil))
	if w.Code != 204 {
		t.Fatal("缺少签名不应推送更新")
	}
	s.releases.data.Signature = "signed"
	w = httptest.NewRecorder()
	s.desktopUpdate(w, httptest.NewRequest("GET", "/", nil))
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"signature":"signed"`) {
		t.Fatal("更新信息无效")
	}
}
