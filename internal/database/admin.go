package database

import (
	"context"
	"database/sql"
	"fmt"
	"net/mail"
	"strings"
)

// 首次绑定后固定管理员邮箱，修改 SMTP 配置不会转移管理权限。
func BootstrapAdministrator(ctx context.Context, db *sql.DB, candidate string) (string, error) {
	var email string
	err := db.QueryRowContext(ctx, "SELECT email FROM administrator WHERE id=1").Scan(&email)
	if err == nil {
		return email, nil
	}
	if err != sql.ErrNoRows {
		return "", err
	}
	if strings.TrimSpace(candidate) == "" {
		return "", nil
	}
	address, err := mail.ParseAddress(strings.TrimSpace(candidate))
	if err != nil || len(address.Address) > 254 {
		return "", fmt.Errorf("管理员邮箱配置无效")
	}
	email = strings.ToLower(address.Address)
	if _, err = db.ExecContext(ctx, "INSERT IGNORE INTO administrator(id,email) VALUES(1,?)", email); err != nil {
		return "", err
	}
	err = db.QueryRowContext(ctx, "SELECT email FROM administrator WHERE id=1").Scan(&email)
	return email, err
}
