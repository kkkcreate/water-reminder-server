package api

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
)

func (s *Server) role(email string) string {
	if s.Cfg.AdminEmail != "" && strings.EqualFold(email, s.Cfg.AdminEmail) {
		return "admin"
	}
	return "user"
}

func (s *Server) admin(next http.Handler) http.Handler {
	return s.auth(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Context().Value(userKey{}).(User).Role != "admin" {
			fail(w, 403, "仅管理员可访问")
			return
		}
		next.ServeHTTP(w, r)
	}))
}

func adminPage(r *http.Request) (int, bool) {
	raw := r.URL.Query().Get("page")
	if raw == "" {
		return 1, true
	}
	n, e := strconv.Atoi(raw)
	return n, e == nil && n >= 1 && n <= 1000000
}

func (s *Server) adminUsers(w http.ResponseWriter, r *http.Request) {
	page, valid := adminPage(r)
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	status := r.URL.Query().Get("status")
	if !valid || len(query) > 254 || (status != "" && status != "active" && status != "disabled") {
		fail(w, 400, "筛选条件无效")
		return
	}
	tx, e := s.DB.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if e != nil {
		fail(w, 503, "账户列表暂不可用")
		return
	}
	defer tx.Rollback()
	filter := " FROM users u LEFT JOIN account_controls c ON c.user_id=u.id WHERE (LOCATE(?,u.email)>0 OR LOCATE(?,u.nickname)>0)"
	if status == "active" {
		filter += " AND COALESCE(c.disabled,0)=0"
	}
	if status == "disabled" {
		filter += " AND c.disabled=1"
	}
	var total, all, disabled int
	if e = tx.QueryRowContext(r.Context(), "SELECT COUNT(*)"+filter, query, query).Scan(&total); e != nil {
		fail(w, 503, "账户列表暂不可用")
		return
	}
	if e = tx.QueryRowContext(r.Context(), "SELECT COUNT(*),COALESCE(SUM(COALESCE(c.disabled,0)),0) FROM users u LEFT JOIN account_controls c ON c.user_id=u.id").Scan(&all, &disabled); e != nil {
		fail(w, 503, "账户列表暂不可用")
		return
	}
	rows, e := tx.QueryContext(r.Context(), "SELECT u.id,COALESCE(u.email,''),u.nickname,u.created_at,COALESCE(c.disabled,0),(SELECT COUNT(*) FROM records r WHERE r.user_id=u.id),(SELECT COALESCE(SUM(amount),0) FROM records r WHERE r.user_id=u.id),COALESCE((SELECT image FROM user_avatars a WHERE a.user_id=u.id),''),COALESCE((SELECT login FROM oauth_identities g WHERE g.user_id=u.id AND g.provider='github'),'')"+filter+" ORDER BY u.id DESC LIMIT 25 OFFSET ?", query, query, (page-1)*25)
	if e != nil {
		fail(w, 503, "账户列表暂不可用")
		return
	}
	type entry struct {
		User
		CreatedAt time.Time `json:"createdAt"`
		Disabled  bool      `json:"disabled"`
		Records   int       `json:"records"`
		Amount    int64     `json:"amount"`
	}
	items := []entry{}
	for rows.Next() {
		var x entry
		if e = rows.Scan(&x.ID, &x.Email, &x.Nickname, &x.CreatedAt, &x.Disabled, &x.Records, &x.Amount, &x.Avatar, &x.GithubLogin); e != nil {
			break
		}
		x.Role = s.accountRole(x.ID, x.Email)
		items = append(items, x)
	}
	if e == nil {
		e = rows.Err()
	}
	rows.Close()
	if e != nil {
		fail(w, 503, "账户列表暂不可用")
		return
	}
	if e = tx.Commit(); e != nil {
		fail(w, 503, "账户列表暂不可用")
		return
	}
	respond(w, 200, map[string]any{"items": items, "total": total, "page": page, "pageSize": 25, "summary": map[string]int{"total": all, "active": all - disabled, "disabled": disabled}})
}

func (s *Server) adminAction(w http.ResponseWriter, r *http.Request) {
	actor := r.Context().Value(userKey{}).(User)
	id, e := strconv.ParseUint(r.PathValue("id"), 10, 64)
	action := r.PathValue("action")
	if e != nil || id == 0 || (action != "disable" && action != "enable" && action != "logout" && action != "delete") {
		fail(w, 400, "管理操作无效")
		return
	}
	var input struct {
		Confirmation string `json:"confirmation"`
	}
	if !decode(w, r, &input) {
		return
	}
	tx, e := s.DB.BeginTx(r.Context(), nil)
	if e != nil {
		fail(w, 503, "管理操作暂不可用")
		return
	}
	defer tx.Rollback()
	var email string
	e = tx.QueryRowContext(r.Context(), "SELECT COALESCE(email,'') FROM users WHERE id=? FOR UPDATE", id).Scan(&email)
	if errors.Is(e, sql.ErrNoRows) {
		fail(w, 404, "账户不存在")
		return
	}
	if e != nil {
		fail(w, 503, "管理操作暂不可用")
		return
	}
	if id == actor.ID || s.accountRole(id, email) == "admin" {
		fail(w, 403, "不能对管理员账户执行此操作")
		return
	}
	switch action {
	case "disable", "enable":
		_, e = tx.ExecContext(r.Context(), "INSERT INTO account_controls(user_id,disabled) VALUES(?,?) ON DUPLICATE KEY UPDATE disabled=?", id, action == "disable", action == "disable")
	case "delete":
		confirmation := email
		if confirmation == "" {
			confirmation = "#" + strconv.FormatUint(id, 10)
		}
		if strings.ToLower(strings.TrimSpace(input.Confirmation)) != confirmation {
			fail(w, 400, "请准确输入要删除的账户邮箱")
			return
		}
		// 删除账户关联数据，但保留仅含账户编号的管理审计记录。
		if _, e = tx.ExecContext(r.Context(), "DELETE FROM email_codes WHERE email=?", email); e == nil {
			_, e = tx.ExecContext(r.Context(), "DELETE FROM users WHERE id=?", id)
		}
	}
	if e == nil && action != "enable" {
		_, e = tx.ExecContext(r.Context(), "DELETE FROM sessions WHERE user_id=?", id)
	}
	if e == nil {
		_, e = tx.ExecContext(r.Context(), "INSERT INTO admin_audit(actor_id,target_id,action) VALUES(?,?,?)", actor.ID, id, action)
	}
	if e != nil {
		fail(w, 503, "管理操作未完成，请刷新核对后重试")
		return
	}
	if e = tx.Commit(); e != nil {
		fail(w, 503, "管理操作结果未知，请刷新核对后重试")
		return
	}
	respond(w, 200, map[string]bool{"ok": true})
}

func (s *Server) adminAudit(w http.ResponseWriter, r *http.Request) {
	page, valid := adminPage(r)
	if !valid {
		fail(w, 400, "页码无效")
		return
	}
	rows, e := s.DB.QueryContext(r.Context(), "SELECT a.id,a.actor_id,a.target_id,a.action,a.created_at,COALESCE(u.email,'') FROM admin_audit a LEFT JOIN users u ON u.id=a.target_id ORDER BY a.id DESC LIMIT 51 OFFSET ?", (page-1)*50)
	if e != nil {
		fail(w, 503, "操作记录暂不可用")
		return
	}
	defer rows.Close()
	type entry struct {
		ID        uint64    `json:"id"`
		ActorID   uint64    `json:"actorId"`
		TargetID  uint64    `json:"targetId"`
		Action    string    `json:"action"`
		CreatedAt time.Time `json:"createdAt"`
		Email     string    `json:"email"`
	}
	items := []entry{}
	for rows.Next() {
		var x entry
		if e = rows.Scan(&x.ID, &x.ActorID, &x.TargetID, &x.Action, &x.CreatedAt, &x.Email); e != nil {
			fail(w, 503, "操作记录暂不可用")
			return
		}
		items = append(items, x)
	}
	if rows.Err() != nil {
		fail(w, 503, "操作记录暂不可用")
		return
	}
	more := len(items) > 50
	if more {
		items = items[:50]
	}
	respond(w, 200, map[string]any{"items": items, "page": page, "hasMore": more})
}
