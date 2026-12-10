package database

import (
	"context"
	"database/sql"
	_ "embed"
	"encoding/json"
	"errors"
	"github.com/kkkcreate/water-reminder-server/internal/model"
	"strings"
)

//go:embed schema.sql
var schema string
var ErrConflict = errors.New("数据已被另一台设备修改，请刷新后重试")

func Migrate(ctx context.Context, db *sql.DB) error {
	for _, q := range strings.Split(schema, ";") {
		if strings.TrimSpace(q) != "" {
			if _, e := db.ExecContext(ctx, q); e != nil {
				return e
			}
		}
	}
	var nullable string
	if err := db.QueryRowContext(ctx, "SELECT IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='users' AND COLUMN_NAME='email'").Scan(&nullable); err != nil {
		return err
	}
	if nullable == "NO" {
		_, err := db.ExecContext(ctx, "ALTER TABLE users MODIFY email VARCHAR(254) NULL")
		return err
	}
	return nil
}

type Querier interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

func Load(ctx context.Context, q Querier, id uint64) (model.Data, error) {
	d := model.Fresh()
	d.Goals = map[string]int{}
	var settings []byte
	if e := q.QueryRowContext(ctx, "SELECT settings, revision FROM users WHERE id=?", id).Scan(&settings, &d.Revision); e != nil {
		return d, e
	}
	if e := json.Unmarshal(settings, &d.Settings); e != nil {
		return d, e
	}
	rows, e := q.QueryContext(ctx, "SELECT record_id,amount,DATE_FORMAT(day,'%Y-%m-%d'),recorded_at FROM records WHERE user_id=? ORDER BY day,record_id", id)
	if e != nil {
		return d, e
	}
	for rows.Next() {
		var r model.Record
		if e = rows.Scan(&r.ID, &r.Amount, &r.Day, &r.At); e != nil {
			rows.Close()
			return d, e
		}
		d.Records = append(d.Records, r)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return d, e
	}
	rows, e = q.QueryContext(ctx, "SELECT DATE_FORMAT(day,'%Y-%m-%d'),amount FROM goals WHERE user_id=?", id)
	if e != nil {
		return d, e
	}
	defer rows.Close()
	for rows.Next() {
		var day string
		var n int
		if e = rows.Scan(&day, &n); e != nil {
			return d, e
		}
		d.Goals[day] = n
	}
	return d, rows.Err()
}
func Snapshot(ctx context.Context, db *sql.DB, id uint64) (model.Data, error) {
	tx, e := db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if e != nil {
		return model.Data{}, e
	}
	defer tx.Rollback()
	d, e := Load(ctx, tx, id)
	if e != nil {
		return d, e
	}
	return d, tx.Commit()
}
func Write(ctx context.Context, tx *sql.Tx, id uint64, d model.Data) error {
	b, e := json.Marshal(d.Settings)
	if e != nil {
		return e
	}
	if _, e = tx.ExecContext(ctx, "UPDATE users SET settings=?,revision=revision+1 WHERE id=?", b, id); e != nil {
		return e
	}
	if _, e = tx.ExecContext(ctx, "DELETE FROM records WHERE user_id=?", id); e != nil {
		return e
	}
	if _, e = tx.ExecContext(ctx, "DELETE FROM goals WHERE user_id=?", id); e != nil {
		return e
	}

	for start := 0; start < len(d.Records); start += 500 {
		end := start + 500
		if end > len(d.Records) {
			end = len(d.Records)
		}
		marks := make([]string, 0, end-start)
		args := make([]any, 0, (end-start)*5)
		for _, r := range d.Records[start:end] {
			marks = append(marks, "(?,?,?,?,?)")
			args = append(args, id, r.ID, r.Amount, r.Day, r.At)
		}
		if _, e = tx.ExecContext(ctx, "INSERT INTO records(user_id,record_id,amount,day,recorded_at) VALUES "+strings.Join(marks, ","), args...); e != nil {
			return e
		}
	}
	marks := []string{}
	args := []any{}
	flush := func() error {
		if len(marks) == 0 {
			return nil
		}
		_, err := tx.ExecContext(ctx, "INSERT INTO goals(user_id,day,amount) VALUES "+strings.Join(marks, ","), args...)
		marks = nil
		args = nil
		return err
	}
	for day, n := range d.Goals {
		marks = append(marks, "(?,?,?)")
		args = append(args, id, day, n)
		if len(marks) == 500 {
			if e = flush(); e != nil {
				return e
			}
		}
	}
	if e = flush(); e != nil {
		return e
	}

	return nil
}
func Save(ctx context.Context, db *sql.DB, id uint64, d model.Data, merge bool) (model.Data, int, error) {
	if e := model.Validate(d); e != nil {
		return d, 0, e
	}
	tx, e := db.BeginTx(ctx, nil)
	if e != nil {
		return d, 0, e
	}
	defer tx.Rollback()
	var rev int64
	if e = tx.QueryRowContext(ctx, "SELECT revision FROM users WHERE id=? FOR UPDATE", id).Scan(&rev); e != nil {
		return d, 0, e
	}
	added := 0
	if merge {
		current, e := Load(ctx, tx, id)
		if e != nil {
			return d, 0, e
		}
		ids := map[string]model.Record{}
		for _, r := range current.Records {
			ids[r.ID] = r
		}
		for _, r := range d.Records {
			if old, ok := ids[r.ID]; ok {
				if old != r {
					return d, 0, errors.New("备份中有同 ID 但内容不同的记录，已取消全部导入")
				}
			} else {
				current.Records = append(current.Records, r)
				added++
			}
		}
		for day, n := range d.Goals {
			if _, ok := current.Goals[day]; !ok {
				current.Goals[day] = n
			}
		}
		if rev == 0 && len(ids) == 0 {
			current.Settings = d.Settings
			current.Goals = d.Goals
		}
		d = current
	} else if d.Revision != rev {
		return d, 0, ErrConflict
	}
	if e = model.Validate(d); e != nil {
		return d, 0, e
	}
	d.Settings.AutoStart = false
	if e = Write(ctx, tx, id, d); e != nil {
		return d, 0, e
	}
	d.Revision = rev + 1
	return d, added, tx.Commit()
}
