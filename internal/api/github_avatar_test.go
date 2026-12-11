package api

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

type avatarTransport func(*http.Request) (*http.Response, error)

func (f avatarTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestGithubAvatarDownload(t *testing.T) {
	_, encoded, _ := strings.Cut(testAvatar(), ",")
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, url string
		status    int
		body      []byte
		valid     bool
	}{
		{"正常头像", "https://avatars.githubusercontent.com/u/123?v=4&s=2048", 200, raw, true},
		{"内网地址", "https://127.0.0.1/avatar", 200, raw, false},
		{"伪装域名", "https://avatars.githubusercontent.com.evil.test/a", 200, raw, false},
		{"非标准端口", "https://avatars.githubusercontent.com:8443/a", 200, raw, false},
		{"非加密地址", "http://avatars.githubusercontent.com/a", 200, raw, false},
		{"重定向", "https://avatars.githubusercontent.com/a", 302, raw, false},
		{"上游错误", "https://avatars.githubusercontent.com/a", 503, raw, false},
		{"损坏图片", "https://avatars.githubusercontent.com/a", 200, []byte("invalid"), false},
		{"超大响应", "https://avatars.githubusercontent.com/a", 200, bytes.Repeat([]byte("x"), 256001), false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			calls := 0
			transport := avatarTransport(func(r *http.Request) (*http.Response, error) {
				calls++
				if r.URL.Scheme != "https" || r.URL.Host != "avatars.githubusercontent.com" || r.URL.Query().Get("s") != "128" || r.Header.Get("Authorization") != "" {
					t.Fatal("头像请求未受限或携带授权凭证")
				}
				return &http.Response{StatusCode: tc.status, Header: http.Header{"Location": []string{"http://127.0.0.1/private"}}, Body: io.NopCloser(bytes.NewReader(tc.body)), Request: r}, nil
			})
			image, err := fetchGithubAvatar(context.Background(), tc.url, transport)
			if tc.valid {
				if err != nil || !strings.HasPrefix(image, "data:image/jpeg;base64,") {
					t.Fatal("头像未转换为本地图片", err)
				}
			} else if err == nil || image != "" {
				t.Fatal("无效头像未被拒绝")
			}
			if calls > 1 {
				t.Fatal("不应跟随头像重定向")
			}
		})
	}
}

func TestGithubAvatarImportIntegration(t *testing.T) {
	db := testDB(t)
	s := &Server{DB: db}
	ctx := context.Background()
	user, err := s.githubUser(ctx, githubProfile{ID: 701, Login: "avatar-user"}, 0)
	if err != nil {
		t.Fatal(err)
	}
	avatar, err := normalizeAvatar(testAvatar())
	if err != nil {
		t.Fatal(err)
	}
	url := "https://avatars.githubusercontent.com/u/701"
	read := func() string {
		t.Helper()
		var value string
		if err := db.QueryRow("SELECT COALESCE((SELECT image FROM user_avatars WHERE user_id=?),'')", user).Scan(&value); err != nil {
			t.Fatal(err)
		}
		return value
	}
	s.githubAvatar = func(context.Context, string) (string, error) { return "", errors.New("下载超时") }
	s.importGithubAvatar(ctx, user, url)
	if read() != "" {
		t.Fatal("失败应保留默认头像")
	}
	s.githubAvatar = func(context.Context, string) (string, error) { return avatar, nil }
	s.importGithubAvatar(ctx, user, url)
	if read() != avatar {
		t.Fatal("已有无头像账户未补齐")
	}
	s.githubAvatar = func(context.Context, string) (string, error) {
		t.Fatal("已有头像不应再次下载")
		return "", nil
	}
	s.importGithubAvatar(ctx, user, url)
	if read() != avatar {
		t.Fatal("已有头像被覆盖")
	}
	if _, err := db.Exec("UPDATE user_avatars SET image='' WHERE user_id=?", user); err != nil {
		t.Fatal(err)
	}
	s.importGithubAvatar(ctx, user, url)
	if read() != "" {
		t.Fatal("主动删除的头像不应自动恢复")
	}
	if _, err := db.Exec("DELETE FROM user_avatars WHERE user_id=?", user); err != nil {
		t.Fatal(err)
	}
	s.githubAvatar = func(context.Context, string) (string, error) {
		if _, err := db.Exec("INSERT INTO user_avatars(user_id,image) VALUES(?,?)", user, testAvatar()); err != nil {
			t.Fatal(err)
		}
		return avatar, nil
	}
	s.importGithubAvatar(ctx, user, url)
	if read() != testAvatar() {
		t.Fatal("下载期间自行上传的头像被覆盖")
	}
}
