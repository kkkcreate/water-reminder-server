package api

import (
	"bytes"
	"encoding/base64"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	_ "image/png"
	"net/http"
	"strings"
)

func normalizeAvatar(value string) (string, error) {
	bad := errors.New("请选择有效的 JPG 或 PNG 头像")
	if len(value) > 350000 {
		return "", bad
	}
	prefix, encoded, ok := strings.Cut(value, ",")
	if !ok || (prefix != "data:image/jpeg;base64" && prefix != "data:image/png;base64") {
		return "", bad
	}
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return "", bad
	}
	config, _, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || config.Width < 1 || config.Height < 1 || config.Width > 1024 || config.Height > 1024 {
		return "", bad
	}
	source, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return "", bad
	}
	// 重新编码并裁剪为固定尺寸，去除元数据且限制数据库存储体积。
	target := image.NewRGBA(image.Rect(0, 0, 128, 128))
	size := min(config.Width, config.Height)
	left, top := (config.Width-size)/2, (config.Height-size)/2
	for y := 0; y < 128; y++ {
		for x := 0; x < 128; x++ {
			r, g, b, a := source.At(left+x*size/128, top+y*size/128).RGBA()
			target.SetRGBA(x, y, color.RGBA{uint8((r + 65535 - a) >> 8), uint8((g + 65535 - a) >> 8), uint8((b + 65535 - a) >> 8), 255})
		}
	}
	var out bytes.Buffer
	if err = jpeg.Encode(&out, target, &jpeg.Options{Quality: 85}); err != nil {
		return "", err
	}
	return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(out.Bytes()), nil
}

func (s *Server) avatar(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Image *string `json:"image"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 360000)
	if !decode(w, r, &body) {
		return
	}
	if body.Image == nil {
		fail(w, 400, "请提供头像")
		return
	}
	var avatar string
	var err error
	// 显式传入空字符串表示删除，保留空头像记录以尊重用户的选择。
	if *body.Image != "" {
		avatar, err = normalizeAvatar(*body.Image)
	}
	if err != nil {
		fail(w, 400, err.Error())
		return
	}
	user := r.Context().Value(userKey{}).(User)
	if _, err = s.DB.ExecContext(r.Context(), "INSERT INTO user_avatars(user_id,image) VALUES(?,?) ON DUPLICATE KEY UPDATE image=?", user.ID, avatar, avatar); err != nil {
		fail(w, 500, "头像保存失败")
		return
	}
	user.Avatar = avatar
	respond(w, 200, user)
}
