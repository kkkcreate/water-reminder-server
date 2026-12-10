package database

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/mail"
	"strings"

	"github.com/kkkcreate/water-reminder-server/internal/model"
	"golang.org/x/crypto/bcrypt"
)

// 首次绑定后固定管理员邮箱，修改 SMTP 配置不会转移管理权限。
func BootstrapAdministrator(ctx context.Context, db *sql.DB, candidate string) (string, error) {
	var fixed sql.NullInt64
	if err := db.QueryRowContext(ctx, "SELECT user_id FROM administrator_account WHERE id=1").Scan(&fixed); err == nil {
		if !fixed.Valid {
			return "", nil
		}
		var address string
		err = db.QueryRowContext(ctx, "SELECT COALESCE(email,'') FROM users WHERE id=?", fixed.Int64).Scan(&address)
		return address, err
	}
	var email string
	err := db.QueryRowContext(ctx, "SELECT email FROM administrator WHERE id=1").Scan(&email)
	if err == nil {
		return email, ensureAdministratorAccount(ctx, db, email)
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
	if err != nil {
		return "", err
	}
	return email, ensureAdministratorAccount(ctx, db, email)
}

// 未注册的管理员只创建账户，随机密码不保存明文；首次使用通过服务器管理脚本设置。
func ensureAdministratorAccount(ctx context.Context, db *sql.DB, email string) error {
	var exists bool
	if err := db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM users WHERE email=?)", email).Scan(&exists); err != nil {
		return err
	}
	if exists {
		_, err := db.ExecContext(ctx, "INSERT IGNORE INTO administrator_account(id,user_id) SELECT 1,id FROM users WHERE email=?", email)
		return err
	}
	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(hex.EncodeToString(secret)), 12)
	if err != nil {
		return err
	}
	fresh := model.Fresh()
	settings, err := json.Marshal(fresh.Settings)
	if err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	result, err := tx.ExecContext(ctx, "INSERT IGNORE INTO users(email,nickname,password_hash,settings) VALUES(?,?,?,?)", email, "管理员", hash, settings)
	if err != nil {
		return err
	}
	added, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if added > 0 {
		id, err := result.LastInsertId()
		if err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, "INSERT INTO goals(user_id,day,amount) VALUES(?,?,?)", id, model.Today(), fresh.Settings.Goal); err != nil {
			return err
		}
	}
	if _, err = tx.ExecContext(ctx, "INSERT IGNORE INTO administrator_account(id,user_id) SELECT 1,id FROM users WHERE email=?", email); err != nil {
		return err
	}
	return tx.Commit()
}
