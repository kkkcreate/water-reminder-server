package main

import (
	"context"
	"database/sql"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	_ "github.com/go-sql-driver/mysql"
	"github.com/kkkcreate/water-reminder-server/internal/database"
)

func main() {
	if len(os.Args) != 2 || os.Args[1] != "reset-password" {
		fmt.Fprintln(os.Stderr, "用法：admin reset-password（从标准输入读取新密码）")
		os.Exit(2)
	}
	raw, err := io.ReadAll(io.LimitReader(os.Stdin, 1024))
	if err != nil {
		fmt.Fprintln(os.Stderr, "读取密码失败")
		os.Exit(1)
	}
	password := []byte(strings.TrimRight(string(raw), "\r\n"))
	defer clear(password)
	defer clear(raw)
	dsn := os.Getenv("MYSQL_DSN")
	if dsn == "" {
		fmt.Fprintln(os.Stderr, "缺少数据库配置")
		os.Exit(1)
	}
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		fmt.Fprintln(os.Stderr, "数据库配置无效")
		os.Exit(1)
	}
	defer db.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err = database.ResetAdministratorPassword(ctx, db, password); err != nil {
		fmt.Fprintln(os.Stderr, "管理员密码未修改，请检查密码长度、数据库连接及管理员初始化状态")
		os.Exit(1)
	}
	fmt.Println("管理员密码已重设，旧登录会话已全部失效。")
}
