package mailer

import (
	"context"
	"crypto/tls"
	"fmt"
	"mime"
	"net"
	"net/mail"
	"net/smtp"
	"time"
)

type Sender interface {
	Send(context.Context, string, string, string) error
}
type SMTP struct {
	Host, Port, Username, Password, From string
	ImplicitTLS                          bool
}

func (s SMTP) Send(ctx context.Context, to, purpose, code string) error {
	from, err := mail.ParseAddress(s.From)
	if err != nil || from.Address != s.From {
		return fmt.Errorf("发信地址无效")
	}
	target, err := mail.ParseAddress(to)
	if err != nil || target.Address != to {
		return fmt.Errorf("收信地址无效")
	}
	cfg := &tls.Config{ServerName: s.Host, MinVersion: tls.VersionTLS12}
	dialer := &net.Dialer{Timeout: 10 * time.Second}
	addr := net.JoinHostPort(s.Host, s.Port)
	var conn net.Conn
	if s.ImplicitTLS {
		conn, err = (&tls.Dialer{NetDialer: dialer, Config: cfg}).DialContext(ctx, "tcp", addr)
	} else {
		conn, err = dialer.DialContext(ctx, "tcp", addr)
	}
	if err != nil {
		return err
	}
	defer conn.Close()
	deadline := time.Now().Add(15 * time.Second)
	if d, ok := ctx.Deadline(); ok && d.Before(deadline) {
		deadline = d
	}
	_ = conn.SetDeadline(deadline)
	c, err := smtp.NewClient(conn, s.Host)
	if err != nil {
		return err
	}
	defer c.Close()
	if !s.ImplicitTLS {
		if err = c.StartTLS(cfg); err != nil {
			return err
		}
	}
	if s.Username != "" {
		if err = c.Auth(smtp.PlainAuth("", s.Username, s.Password, s.Host)); err != nil {
			return err
		}
	}
	if err = c.Mail(s.From); err != nil {
		return err
	}
	if err = c.Rcpt(to); err != nil {
		return err
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	action := "注册并绑定邮箱"
	if purpose == "reset" {
		action = "重设登录密码"
	}
	if purpose == "security" {
		action = "验证账户身份"
	}
	if purpose == "bind" {
		action = "绑定或更换邮箱"
	}
	body := fmt.Sprintf("From: %s\r\nTo: %s\r\nSubject: %s\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n你正在%s，验证码为：%s\r\n\r\n验证码 10 分钟内有效，只能使用一次。请勿向他人透露。\r\n如果不是你本人操作，请忽略此邮件。\r\n\r\n轻饮\r\n", s.From, to, mime.QEncoding.Encode("UTF-8", "轻饮 · 邮箱验证码"), action, code)
	if _, err = w.Write([]byte(body)); err != nil {
		return err
	}
	if err = w.Close(); err != nil {
		return err
	}
	_ = c.Quit()
	return nil
}
