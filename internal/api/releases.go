package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
)

const desktopRepository = "https://github.com/kkkcreate/water-reminder"
const desktopReleases = "https://api.github.com/repos/kkkcreate/water-reminder/releases"
const releasePageSize = 100

var releaseVersion = regexp.MustCompile(`^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$`)
var assetDigest = regexp.MustCompile(`^sha256:[0-9a-f]{64}$`)

type desktopRelease struct {
	Platform     string `json:"platform"`
	Version      string `json:"version"`
	Notes        string `json:"notes"`
	PublishedAt  string `json:"publishedAt"`
	URL          string `json:"url"`
	ReleaseURL   string `json:"releaseUrl"`
	Size         int64  `json:"size"`
	SHA256       string `json:"sha256"`
	UpdateURL    string `json:"-"`
	SignatureURL string `json:"-"`
	Signature    string `json:"-"`
}

type releaseCatalog map[string]*desktopRelease

type githubRelease struct {
	Tag         string        `json:"tag_name"`
	Body        string        `json:"body"`
	PublishedAt string        `json:"published_at"`
	Draft       bool          `json:"draft"`
	Prerelease  bool          `json:"prerelease"`
	Assets      []githubAsset `json:"assets"`
}

type githubAsset struct {
	Name   string `json:"name"`
	URL    string `json:"browser_download_url"`
	Size   int64  `json:"size"`
	Digest string `json:"digest"`
}

type releaseCache struct {
	mu      sync.Mutex
	data    releaseCatalog
	expires time.Time
	retryAt time.Time
}

func releaseMetadata(raw githubRelease) (desktopRelease, error) {
	var result desktopRelease
	// Windows 沿用 vX.Y.Z，Mac 在同一仓库独立发布 macos-vX.Y.Z。
	tag := strings.TrimPrefix(raw.Tag, "macos-")
	if raw.Draft || raw.Prerelease || !releaseVersion.MatchString(tag) {
		return result, errors.New("正式版本格式无效")
	}
	if _, err := time.Parse(time.RFC3339, raw.PublishedAt); err != nil {
		return result, err
	}
	version := strings.TrimPrefix(tag, "v")
	platform := "windows"
	installer := "qingyin-" + version + "-windows-x64.msi"
	archive := installer
	if tag != raw.Tag {
		platform = "macos"
		prefix := "qingyin-" + version + "-macos-arm64"
		installer, archive = prefix+".dmg", prefix+".app.tar.gz"
	}
	base := desktopRepository + "/releases/download/" + raw.Tag + "/"
	result = desktopRelease{Platform: platform, Version: version, Notes: raw.Body, PublishedAt: raw.PublishedAt, ReleaseURL: desktopRepository + "/releases/tag/" + raw.Tag}
	for _, asset := range raw.Assets {
		if asset.Size <= 0 || asset.URL != base+asset.Name {
			continue
		}
		if asset.Name == installer {
			result.URL, result.Size = asset.URL, asset.Size
			if assetDigest.MatchString(asset.Digest) {
				result.SHA256 = strings.TrimPrefix(asset.Digest, "sha256:")
			}
		}
		if asset.Name == archive {
			result.UpdateURL = asset.URL
		}
		if asset.Name == archive+".sig" {
			result.SignatureURL = asset.URL
		}
	}
	if result.URL == "" {
		return desktopRelease{}, errors.New("该平台缺少有效安装包")
	}
	return result, nil
}

func releaseRequest(ctx context.Context, url string, limit int64) ([]byte, error) {
	request, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("User-Agent", "Qingyin-Release-Service")
	client := &http.Client{Timeout: 12 * time.Second, CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) > 5 || req.URL.Scheme != "https" {
			return errors.New("下载地址无效")
		}
		return nil
	}}
	response, err := client.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, errors.New("版本服务暂不可用")
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, errors.New("版本信息过大")
	}
	return data, nil
}

type fetchRelease func(context.Context, string, int64) ([]byte, error)

// GitHub 的 latest 只有一个。按平台分别选出最近正式发布的有效安装包，跳过草稿和预发布。
func loadCatalog(ctx context.Context, fetch fetchRelease) (releaseCatalog, error) {
	catalog := releaseCatalog{}
	for page := 1; ; page++ {
		url := fmt.Sprintf("%s?per_page=%d&page=%d", desktopReleases, releasePageSize, page)
		body, err := fetch(ctx, url, 8<<20)
		if err != nil {
			return nil, err
		}
		var releases []githubRelease
		if err = json.Unmarshal(body, &releases); err != nil {
			return nil, err
		}
		for _, raw := range releases {
			info, err := releaseMetadata(raw)
			if err != nil {
				continue
			}
			if previous := catalog[info.Platform]; previous != nil {
				published, _ := time.Parse(time.RFC3339, info.PublishedAt)
				last, _ := time.Parse(time.RFC3339, previous.PublishedAt)
				if !published.After(last) {
					continue
				}
			}
			catalog[info.Platform] = &info
		}
		if len(catalog) == 2 || len(releases) < releasePageSize {
			break
		}
	}
	if len(catalog) == 0 {
		return nil, errors.New("没有可用的桌面安装包")
	}
	// 两端各自使用与更新包同标签、同名的签名，某一端失败时另一端仍能更新。
	var wg sync.WaitGroup
	for _, info := range catalog {
		if info.UpdateURL == "" || info.SignatureURL == "" {
			continue
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			if signature, err := fetch(ctx, info.SignatureURL, 16<<10); err == nil {
				info.Signature = strings.TrimSpace(string(signature))
			}
		}()
	}
	wg.Wait()
	return catalog, nil
}

func (c *releaseCache) latest(ctx context.Context) (releaseCatalog, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.data != nil && time.Now().Before(c.expires) {
		return c.data, nil
	}
	if time.Now().Before(c.retryAt) {
		return nil, errors.New("版本服务暂不可用，请稍后重试")
	}
	c.retryAt = time.Now().Add(30 * time.Second)
	catalog, err := loadCatalog(ctx, releaseRequest)
	if err != nil {
		return nil, err
	}
	c.data = catalog
	c.expires = time.Now().Add(2 * time.Minute)
	return catalog, nil
}

func (s *Server) desktopRelease(w http.ResponseWriter, r *http.Request) {
	platform := r.URL.Query().Get("platform")
	if platform != "" && platform != "windows" && platform != "macos" {
		fail(w, 400, "不支持的桌面平台")
		return
	}
	catalog, err := s.releases.latest(r.Context())
	if err != nil {
		fail(w, 503, "暂时无法获取最新版本，请稍后重试")
		return
	}
	if platform != "" {
		info := catalog[platform]
		if info == nil {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		respond(w, 200, info)
		return
	}
	// 顶层字段保持旧 Windows 客户端的语义，网页按 downloads 展示独立版本。
	respond(w, 200, struct {
		*desktopRelease
		Downloads releaseCatalog `json:"downloads"`
	}{catalog["windows"], catalog})
}

func (s *Server) desktopUpdate(w http.ResponseWriter, r *http.Request) {
	catalog, err := s.releases.latest(r.Context())
	if err != nil {
		fail(w, 503, "暂时无法检查更新，请稍后重试")
		return
	}
	platform := "windows"
	switch r.URL.Path {
	case "/api/updates/darwin-aarch64":
		platform = "macos"
	case "/api/updates/windows-x86_64":
	default:
		http.NotFound(w, r)
		return
	}
	info := catalog[platform]
	if info == nil || info.Signature == "" || info.UpdateURL == "" {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	respond(w, 200, map[string]any{"version": info.Version, "notes": info.Notes, "pub_date": info.PublishedAt, "url": info.UpdateURL, "signature": info.Signature})
}
