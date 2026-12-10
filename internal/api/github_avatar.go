package api

import (
	"context"
	"encoding/base64"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"time"
)

func fetchGithubAvatar(ctx context.Context, address string, transport http.RoundTripper) (string, error) {
	u, err := url.Parse(address)
	// 只请求 GitHub 官方头像域名，禁止重定向到其他站点或内网。
	if err != nil || u.Scheme != "https" || u.Host != "avatars.githubusercontent.com" || u.User != nil {
		return "", errors.New("GitHub 头像地址无效")
	}
	query := u.Query()
	query.Set("s", "128")
	u.RawQuery = query.Encode()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return "", err
	}
	request.Header.Set("User-Agent", "Qingyin-Avatar")
	request.Header.Set("Accept", "image/png,image/jpeg")
	client := &http.Client{Transport: transport, Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, err := client.Do(request)
	if err != nil {
		return "", err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", errors.New("GitHub 头像下载失败")
	}
	const limit = 256000
	raw, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil || len(raw) > limit {
		return "", errors.New("GitHub 头像读取失败")
	}
	typeName := http.DetectContentType(raw)
	if typeName != "image/png" && typeName != "image/jpeg" {
		return "", errors.New("GitHub 头像格式无效")
	}
	return normalizeAvatar("data:" + typeName + ";base64," + base64.StdEncoding.EncodeToString(raw))
}

func (s *Server) importGithubAvatar(ctx context.Context, user uint64, address string) {
	if address == "" {
		return
	}
	var exists bool
	if err := s.DB.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM user_avatars WHERE user_id=? AND image<>'')", user).Scan(&exists); err != nil || exists {
		return
	}
	fetch := s.githubAvatar
	if fetch == nil {
		fetch = func(ctx context.Context, address string) (string, error) { return fetchGithubAvatar(ctx, address, nil) }
	}
	avatar, err := fetch(ctx, address)
	// 头像获取失败不阻止登录，下次 GitHub 登录时可重新补齐。
	if err != nil || avatar == "" {
		log.Print("GitHub 头像导入暂未完成，已保留默认头像")
		return
	}
	// 原子条件更新避免覆盖下载期间用户刚上传的头像。
	if _, err = s.DB.ExecContext(ctx, "INSERT INTO user_avatars(user_id,image) VALUES(?,?) ON DUPLICATE KEY UPDATE image=IF(image='',?,image)", user, avatar, avatar); err != nil {
		log.Print("GitHub 头像保存暂未完成")
	}
}
