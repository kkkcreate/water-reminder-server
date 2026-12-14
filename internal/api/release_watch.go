package api

import (
	"context"
	"net/http"
	"time"
)

const applicationVersion = "3.10.11"

// 长轮询在版本变化时立即返回，空闲连接定期结束，兼容现有代理超时。
func (s *Server) watchRelease(w http.ResponseWriter, r *http.Request) {
	platform, known := r.URL.Query().Get("platform"), r.URL.Query().Get("version")
	if (platform != "web" && platform != "desktop" && platform != "macos") || !releaseVersion.MatchString("v"+known) {
		fail(w, http.StatusBadRequest, "版本订阅参数无效")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		version := applicationVersion
		if platform != "web" {
			catalog, err := s.releases.latest(ctx)
			if err != nil {
				fail(w, http.StatusServiceUnavailable, "版本通知暂不可用")
				return
			}
			// 旧版 desktop 只订阅 Windows，Mac 单独判断归档和签名。
			target := "windows"
			if platform == "macos" {
				target = "macos"
			}
			version = known
			if info := catalog[target]; info != nil && info.Signature != "" && info.UpdateURL != "" {
				version = info.Version
			}
		}
		if version != known {
			respond(w, http.StatusOK, map[string]string{"version": version})
			return
		}
		select {
		case <-ctx.Done():
			w.WriteHeader(http.StatusNoContent)
			return
		case <-ticker.C:
		}
	}
}
