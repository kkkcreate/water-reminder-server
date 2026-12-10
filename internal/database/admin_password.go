package database

import (
	"context"
	"database/sql"
	"errors"

	"golang.org/x/crypto/bcrypt"
)

// 管理员密码只由服务器命令调用本函数重设，不注册为 HTTP 接口。
func ResetAdministratorPassword(ctx context.Context, db *sql.DB, password []byte) error {
	if len(password) < 12 || len(password) > 72 {
		return errors.New("密码需 12–72 字节")
	}
	hash, err := bcrypt.GenerateFromPassword(password, 12)
	if err != nil {
		return errors.New("密码处理失败")
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var id uint64
	if err = tx.QueryRowContext(ctx, "SELECT u.id FROM users u JOIN administrator a ON a.email=u.email JOIN administrator_account o ON o.user_id=u.id WHERE a.id=1 AND o.id=1 FOR UPDATE").Scan(&id); err != nil {
		return errors.New("未找到固定管理员账户，请先完成服务初始化")
	}
	if _, err = tx.ExecContext(ctx, "UPDATE users SET password_hash=? WHERE id=?", hash, id); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO account_profiles(user_id,username,has_password) VALUES(?,CONCAT('user_',?),1) ON DUPLICATE KEY UPDATE has_password=1", id, id); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM sessions WHERE user_id=?", id); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM oauth_flows WHERE bind_user=? OR result_user=?", id, id); err != nil {
		return err
	}
	return tx.Commit()
}
