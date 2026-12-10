package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"
)

const desktopRepository = "https://github.com/kkkcreate/water-reminder"
const desktopLatest = "https://api.github.com/repos/kkkcreate/water-reminder/releases/latest"

var releaseVersion = regexp.MustCompile(`^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$`)

type desktopRelease struct {
	Version     string `json:"version"`
	Notes       string `json:"notes"`
	PublishedAt string `json:"publishedAt"`
	URL         string `json:"url"`
	ReleaseURL  string `json:"releaseUrl"`
	Size        int64  `json:"size"`
	SHA256      string `json:"sha256"`
	Signature   string `json:"-"`
}
type githubRelease struct {
	Tag         string `json:"tag_name"`
	Body        string `json:"body"`
	PublishedAt string `json:"published_at"`
	Draft       bool   `json:"draft"`
	Prerelease  bool   `json:"prerelease"`
	Assets      []struct {
		Name   string `json:"name"`
		URL    string `json:"browser_download_url"`
		Size   int64  `json:"size"`
		Digest string `json:"digest"`
	} `json:"assets"`
}
type releaseCache struct {
	mu      sync.Mutex
	data    *desktopRelease
	expires time.Time
	retryAt time.Time
}

func releaseMetadata(raw githubRelease) (desktopRelease, error) {
	result := desktopRelease{}
	if raw.Draft || raw.Prerelease || !releaseVersion.MatchString(raw.Tag) {
		return result, errors.New("正式版本格式无效")
	}
	if _, err := time.Parse(time.RFC3339, raw.PublishedAt); err != nil {
		return result, err
	}
	version := strings.TrimPrefix(raw.Tag, "v")
	name := "qingyin-" + version + "-windows-x64.msi"
	expected := desktopRepository + "/releases/download/" + raw.Tag + "/" + name
	for _, asset := range raw.Assets {
		if asset.Name == name && asset.URL == expected && asset.Size > 0 {
			result = desktopRelease{Version: version, Notes: raw.Body, PublishedAt: raw.PublishedAt, URL: expected, ReleaseURL: desktopRepository + "/releases/tag/" + raw.Tag, Size: asset.Size}
			if regexp.MustCompile(`^sha256:[0-9a-f]{64}$`).MatchString(asset.Digest) {
				result.SHA256 = strings.TrimPrefix(asset.Digest, "sha256:")
			}
			return result, nil
		}
	}
	return result, errors.New("该版本缺少 Windows 安装包")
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

func (c *releaseCache) latest(ctx context.Context) (desktopRelease, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.data != nil && time.Now().Before(c.expires) {
		return *c.data, nil
	}
	if time.Now().Before(c.retryAt) {
		return desktopRelease{}, errors.New("版本服务暂不可用，请稍后重试")
	}
	c.retryAt = time.Now().Add(30 * time.Second)
	body, err := releaseRequest(ctx, desktopLatest, 1<<20)
	if err != nil {
		return desktopRelease{}, err
	}
	var raw githubRelease
	if err = json.Unmarshal(body, &raw); err != nil {
		return desktopRelease{}, err
	}
	result, err := releaseMetadata(raw)
	if err != nil {
		return result, err
	}
	for _, asset := range raw.Assets {
		if asset.URL == result.URL+".sig" && asset.Name == "qingyin-"+result.Version+"-windows-x64.msi.sig" {
			signature, err := releaseRequest(ctx, asset.URL, 16<<10)
			if err != nil {
				return result, err
			}
			result.Signature = strings.TrimSpace(string(signature))
			break
		}
	}
	c.data = &result
	c.expires = time.Now().Add(5 * time.Minute)
	return result, nil
}
func (s *Server) desktopRelease(w http.ResponseWriter, r *http.Request) {
	info, err := s.releases.latest(r.Context())
	if err != nil {
		fail(w, 503, "暂时无法获取最新版本，请稍后重试")
		return
	}
	respond(w, 200, info)
}
func (s *Server) desktopUpdate(w http.ResponseWriter, r *http.Request) {
	info, err := s.releases.latest(r.Context())
	if err != nil {
		fail(w, 503, "暂时无法检查更新，请稍后重试")
		return
	}
	if info.Signature == "" {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	respond(w, 200, map[string]any{"version": info.Version, "notes": info.Notes, "pub_date": info.PublishedAt, "url": info.URL, "signature": info.Signature})
}
