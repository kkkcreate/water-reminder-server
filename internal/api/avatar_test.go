package api

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"strings"
	"testing"
)

func testAvatar() string {
	var buf bytes.Buffer
	_ = png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 32, 16)))
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
}

func TestAvatarValidation(t *testing.T) {
	result, err := normalizeAvatar(testAvatar())
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := base64.StdEncoding.DecodeString(strings.TrimPrefix(result, "data:image/jpeg;base64,"))
	config, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || format != "jpeg" || config.Width != 128 || config.Height != 128 {
		t.Fatal("头像未按固定尺寸编码")
	}
	for _, invalid := range []string{"https://example.test/a.jpg", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64,YWJj", strings.Repeat("a", 350001)} {
		if _, err := normalizeAvatar(invalid); err == nil {
			t.Fatal("应拒绝非法头像")
		}
	}
	var huge bytes.Buffer
	_ = png.Encode(&huge, image.NewRGBA(image.Rect(0, 0, 1025, 1)))
	if _, err := normalizeAvatar("data:image/png;base64," + base64.StdEncoding.EncodeToString(huge.Bytes())); err == nil {
		t.Fatal("应拒绝过大尺寸")
	}
}
