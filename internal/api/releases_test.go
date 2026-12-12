package api

import (
	"context"
	"encoding/json"
	"errors"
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
	s := &Server{releases: releaseCache{data: releaseCatalog{"windows": &result}, expires: time.Now().Add(time.Minute)}}
	w := httptest.NewRecorder()
	s.desktopUpdate(w, httptest.NewRequest("GET", "/api/updates/windows-x86_64", nil))
	if w.Code != 204 {
		t.Fatal("缺少签名不应推送更新")
	}
	s.releases.data["windows"].Signature = "signed"
	w = httptest.NewRecorder()
	s.desktopUpdate(w, httptest.NewRequest("GET", "/api/updates/windows-x86_64", nil))
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"signature":"signed"`) {
		t.Fatal("更新信息无效")
	}
}

func testRelease(tag, version, day string) githubRelease {
	release := githubRelease{Tag: tag, Body: tag + " 说明", PublishedAt: "2026-12-" + day + "T00:00:00Z"}
	suffixes := []string{"-windows-x64.msi", "-windows-x64.msi.sig"}
	if strings.HasPrefix(tag, "macos-") {
		suffixes = []string{"-macos-arm64.dmg", "-macos-arm64.app.tar.gz", "-macos-arm64.app.tar.gz.sig"}
	}
	for _, suffix := range suffixes {
		name := "qingyin-" + version + suffix
		release.Assets = append(release.Assets, githubAsset{Name: name, Size: 100, URL: desktopRepository + "/releases/download/" + tag + "/" + name})
	}
	return release
}

func mockedCatalog(t *testing.T, releases ...githubRelease) releaseCatalog {
	t.Helper()
	catalog, err := loadCatalog(context.Background(), func(_ context.Context, url string, _ int64) ([]byte, error) {
		switch {
		case strings.HasPrefix(url, desktopReleases+"?"):
			return json.Marshal(releases)
		case strings.HasSuffix(url, ".msi.sig"):
			return []byte("windows-signed"), nil
		case strings.HasSuffix(url, ".app.tar.gz.sig"):
			return []byte("mac-signed"), nil
		default:
			return nil, errors.New("非预期的地址")
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	return catalog
}

func TestSeparateDesktopReleases(t *testing.T) {
	windows := testRelease("v3.9.10", "3.9.10", "11")
	mac := testRelease("macos-v3.10.0", "3.10.0", "12")
	draft := testRelease("macos-v4.0.0", "4.0.0", "15")
	draft.Draft = true
	beta := testRelease("v5.0.0", "5.0.0", "16")
	beta.Prerelease = true
	invalid := testRelease("macos-v4.0.1", "4.0.1", "17")
	invalid.Assets[0].URL = "https://evil.test/app.dmg"
	catalog := mockedCatalog(t, draft, beta, invalid, windows, mac, testRelease("v3.9.9", "3.9.9", "10"))
	if len(catalog) != 2 || catalog["windows"].Version != "3.9.10" || catalog["macos"].Version != "3.10.0" {
		t.Fatalf("平台选版错误 %+v", catalog)
	}
	s := &Server{releases: releaseCache{data: catalog, expires: time.Now().Add(time.Hour)}}
	get := func(path string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("GET", path, nil)
		if strings.HasPrefix(path, "/api/updates/") {
			s.desktopUpdate(w, r)
		} else {
			s.desktopRelease(w, r)
		}
		return w
	}
	if get("/api/updates/darwin-x86_64").Code != 404 {
		t.Fatal("未支持的架构不应返回更新包")
	}
	var web struct {
		Version   string
		URL       string
		Downloads releaseCatalog
	}
	w := get("/api/releases/desktop")
	if err := json.Unmarshal(w.Body.Bytes(), &web); err != nil || web.Version != "3.9.10" || web.URL != windows.Assets[0].URL || web.Downloads["macos"].Version != "3.10.0" || web.Downloads["macos"].URL != mac.Assets[0].URL || strings.Contains(w.Body.String(), "signed") {
		t.Fatal("网页或旧版 Windows 接口异常", w.Body)
	}
	for _, tc := range []struct{ platform, target, version, url, signature, other string }{
		{"windows", "windows-x86_64", "3.9.10", windows.Assets[0].URL, "windows-signed", "macos-v"},
		{"macos", "darwin-aarch64", "3.10.0", mac.Assets[1].URL, "mac-signed", ".msi"},
	} {
		detail := get("/api/releases/desktop?platform=" + tc.platform)
		if detail.Code != 200 || !strings.Contains(detail.Body.String(), tc.version) || strings.Contains(detail.Body.String(), tc.other) {
			t.Fatal("客户端收到错误平台信息", detail.Body)
		}
		update := get("/api/updates/" + tc.target)
		var response struct{ URL, Signature, Version, Notes string }
		if err := json.Unmarshal(update.Body.Bytes(), &response); err != nil || response.Version != tc.version || response.Signature != tc.signature || response.URL != tc.url || !strings.Contains(response.Notes, tc.version) {
			t.Fatal("更新包与版本或签名不符", update.Body)
		}
	}
	s.releases.data = mockedCatalog(t, windows)
	if get("/api/releases/desktop?platform=macos").Code != 204 || get("/api/updates/darwin-aarch64").Code != 204 || get("/api/updates/windows-x86_64").Code != 200 {
		t.Fatal("仅发布 Windows 时行为异常")
	}
	s.releases.data = mockedCatalog(t, mac)
	if get("/api/releases/desktop?platform=windows").Code != 204 || get("/api/updates/windows-x86_64").Code != 204 || get("/api/updates/darwin-aarch64").Code != 200 {
		t.Fatal("仅发布 Mac 时行为异常")
	}
	if strings.Contains(get("/api/releases/desktop").Body.String(), ".msi") {
		t.Fatal("Mac 不应伪造 Windows 附件")
	}
	s.releases.data = mockedCatalog(t, mac, testRelease("v3.10.0", "3.10.0", "13"))
	if get("/api/updates/darwin-aarch64").Code != 200 || s.releases.data["macos"].PublishedAt != mac.PublishedAt || s.releases.data["windows"].Version != "3.10.0" {
		t.Fatal("Windows 同号独立发布影响了 Mac")
	}
	mac.Assets[2].URL = windows.Assets[1].URL
	s.releases.data = mockedCatalog(t, mac, windows)
	if get("/api/updates/darwin-aarch64").Code != 204 || get("/api/updates/windows-x86_64").Code != 200 {
		t.Fatal("签名不可跨平台复用")
	}
}

func TestCatalogPaginationAndSignatureFailure(t *testing.T) {
	first := make([]githubRelease, releasePageSize)
	first[0] = testRelease("v3.9.10", "3.9.10", "11")
	catalog, err := loadCatalog(context.Background(), func(_ context.Context, url string, _ int64) ([]byte, error) {
		switch {
		case strings.HasSuffix(url, "&page=1"):
			return json.Marshal(first)
		case strings.HasSuffix(url, "&page=2"):
			return json.Marshal([]githubRelease{testRelease("macos-v3.10.0", "3.10.0", "09")})
		case strings.HasSuffix(url, ".msi.sig"):
			return nil, errors.New("模拟 Windows 签名暂时不可用")
		case strings.HasSuffix(url, ".app.tar.gz.sig"):
			return []byte("mac-signed"), nil
		default:
			return nil, errors.New("非预期的请求")
		}
	})
	if err != nil || len(catalog) != 2 || catalog["windows"].Signature != "" || catalog["macos"].Signature != "mac-signed" {
		t.Fatalf("分页或平台隔离异常 %+v %v", catalog, err)
	}
}
