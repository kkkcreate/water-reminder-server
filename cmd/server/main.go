package main

import (
	"context"
	"database/sql"
	"github.com/go-sql-driver/mysql"
	"github.com/kkkcreate/water-reminder-server/internal/api"
	"github.com/kkkcreate/water-reminder-server/internal/database"
	"github.com/kkkcreate/water-reminder-server/internal/mailer"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
	_ "time/tzdata"
)

func env(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}
func main() {
	dsn := os.Getenv("MYSQL_DSN")
	if dsn == "" {
		log.Fatal("必须设置 MYSQL_DSN")
	}
	cfg, e := mysql.ParseDSN(dsn)
	if e != nil {
		log.Fatal("数据库配置无效")
	}
	cfg.ParseTime = true
	cfg.Loc = time.UTC
	db, e := sql.Open("mysql", cfg.FormatDSN())
	if e != nil {
		log.Fatal("数据库配置无效")
	}
	defer db.Close()
	db.SetMaxOpenConns(20)
	db.SetMaxIdleConns(5)
	db.SetConnMaxLifetime(3 * time.Minute)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if e = db.PingContext(ctx); e != nil {
		log.Fatal("无法连接数据库")
	}
	if e = database.Migrate(ctx, db); e != nil {
		log.Fatalf("初始化数据库失败: %v", e)
	}
	if len(os.Getenv("EMAIL_CODE_KEY")) < 32 {
		log.Fatal("EMAIL_CODE_KEY 至少 32 字符，请生成随机密钥")
	}
	var sender mailer.Sender
	adminEmail, e := database.BootstrapAdministrator(ctx, db, env("ADMIN_EMAIL", os.Getenv("SMTP_FROM")))
	if e != nil {
		log.Fatalf("初始化管理员失败: %v", e)
	}
	if os.Getenv("SMTP_HOST") != "" {
		sender = mailer.SMTP{Host: os.Getenv("SMTP_HOST"), Port: env("SMTP_PORT", "587"), Username: os.Getenv("SMTP_USERNAME"), Password: os.Getenv("SMTP_PASSWORD"), From: os.Getenv("SMTP_FROM"), ImplicitTLS: env("SMTP_TLS_MODE", "starttls") == "implicit"}
	}
	srv := &http.Server{Addr: env("LISTEN_ADDR", ":8080"), Handler: api.New(db, api.Config{AdminEmail: adminEmail, Mailer: sender, CodeKey: os.Getenv("EMAIL_CODE_KEY"), TrustProxy: env("TRUST_PROXY", "false") == "true", Secure: env("COOKIE_SECURE", "true") != "false", Origin: env("PUBLIC_ORIGIN", "http://localhost:8080"), WebDir: env("WEB_DIR", "web")}), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 35 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 1 << 20}
	go func() {
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()
		for range ticker.C {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			_, e := db.ExecContext(ctx, "DELETE FROM sessions WHERE expires_at<UTC_TIMESTAMP(6)")
			_, _ = db.ExecContext(ctx, "DELETE FROM oauth_flows WHERE expires_at<UTC_TIMESTAMP(6)")
			cancel()
			if e != nil {
				log.Print("清理过期会话失败")
			}
		}
	}()
	stop := make(chan os.Signal, 1)
	stopped := make(chan struct{})
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	go func() {
		<-stop
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
		close(stopped)
	}()
	log.Printf("轻饮服务监听 %s", srv.Addr)
	if e = srv.ListenAndServe(); e != nil && e != http.ErrServerClosed {
		log.Fatal(e)
	}
	<-stopped
}
