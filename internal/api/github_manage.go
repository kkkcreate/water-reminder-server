package api

import (
	"context"
	"errors"
	"strconv"
)

func (s *Server) githubManage(ctx context.Context, flow string, p githubProfile, user uint64) (uint64, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	var locked uint64
	if err = tx.QueryRowContext(ctx, "SELECT id FROM users WHERE id=? FOR UPDATE", user).Scan(&locked); err != nil {
		return 0, err
	}
	var session []byte
	var mode, expected, current string
	if err = tx.QueryRowContext(ctx, "SELECT session_hash,mode,expected_identity FROM oauth_management WHERE flow_id=?", flow).Scan(&session, &mode, &expected); err != nil {
		return 0, err
	}
	var active bool
	if err = tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM sessions s LEFT JOIN account_controls c ON c.user_id=s.user_id WHERE s.token_hash=? AND s.user_id=? AND s.expires_at>UTC_TIMESTAMP(6) AND COALESCE(c.disabled,0)=0)", session, user).Scan(&active); err != nil || !active {
		return 0, errors.New("登录已失效")
	}
	if err = tx.QueryRowContext(ctx, "SELECT COALESCE((SELECT external_id FROM oauth_identities WHERE user_id=? AND provider='github'),'')", user).Scan(&current); err != nil {
		return 0, err
	}
	if current != expected {
		return 0, errors.New("绑定已变更，请重新发起")
	}
	external := strconv.FormatInt(p.ID, 10)
	if mode == "verify" {
		if current == "" || external != current {
			return 0, errors.New("请选择已绑定的 GitHub 账号")
		}
		err = grantVerification(ctx, tx, user, session)
	} else if mode == "replace" {
		var other uint64
		if err = tx.QueryRowContext(ctx, "SELECT COALESCE((SELECT user_id FROM oauth_identities WHERE provider='github' AND external_id=?),0)", external).Scan(&other); err != nil {
			return 0, err
		}
		if other != 0 && other != user {
			return 0, errors.New("GitHub 已绑定其他账户")
		}
		if _, err = tx.ExecContext(ctx, "DELETE FROM oauth_identities WHERE user_id=? AND provider='github'", user); err == nil {
			_, err = tx.ExecContext(ctx, "INSERT INTO oauth_identities(provider,external_id,user_id,login) VALUES('github',?,?,?)", external, user, p.Login)
		}
		if err == nil {
			_, err = tx.ExecContext(ctx, "DELETE FROM account_verifications WHERE user_id=?", user)
		}
		if err == nil {
			_, err = tx.ExecContext(ctx, "DELETE FROM sessions WHERE user_id=? AND token_hash<>?", user, session)
		}
		if err == nil {
			_, err = tx.ExecContext(ctx, "DELETE FROM oauth_flows WHERE bind_user=? AND id<>?", user, flow)
		}
	} else {
		return 0, errors.New("授权用途无效")
	}
	if err != nil {
		return 0, err
	}
	return user, tx.Commit()
}
