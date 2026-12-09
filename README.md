# 轻饮 · Go 多用户服务

轻饮的独立后端与网页端。使用 Go、MySQL 8.4，提供邮箱验证注册、邮箱找回密码、账户数据同步、旧版迁移和全用户饮水排行榜。Windows 客户端源码在 [water-reminder](https://github.com/kkkcreate/water-reminder/tree/feature/cloud-multiuser)。

## 功能与数据规则

- 注册：邮箱 + 6 位验证码 + 密码 + 昵称。验证码验证通过才创建账户，邮箱即绑定邮箱。
- 找回密码：向邮箱发送重设验证码，验证后设置新密码，并撤销该用户的所有旧会话。不发送原密码。
- 验证码：安全随机生成、HMAC 哈希存储、10 分钟有效、只使用一次、最多 5 次错误尝试；同一邮箱和用途 60 秒重发间隔、每小时最多发送 5 次。注册和重设密码的验证码不可互用。
- 密码：bcrypt cost 12，12–72 字节。会话：随机 256 位令牌，服务端仅存 SHA-256，7 天有效；网页使用 HttpOnly / Secure / SameSite=Strict Cookie，桌面使用 Bearer，令牌仅保留在内存。
- 每个用户独立保存饮水记录、历史目标和提醒偏好。开机启动是设备设置，不在账户之间同步。
- 排行榜：北京时间自然日、周一开始的自然周、自然月、自然年，按毫升降序；同量并列排名，每页 50 人，包含没有记录的用户。只返回用户 ID、昵称、总量，不返回邮箱或个人逐条记录。
- 所有记录属于用户自报数据，支持补记和删除，因此排行榜不具有竞赛防作弊功能。
- 保存使用用户行锁和 revision 比较；多设备并发修改返回 409，客户端刷新后重试。数据库事务保证不会部分写入。
- 迁移兼容本地版 version 1 JSON，以用户内 record ID 去重。相同 ID、相同内容跳过；相同 ID、不同内容整次回滚。空账户首次迁移继承原设置和历史目标，已有账户的同日目标以云端为准。原记录日期不改写，榜单按记录的 day 字段归属日期。
- 单份请求最多 16 MiB、每账户最多 100,000 条记录和 20,000 个历史目标节点。当前采用完整账户快照同步，适合个人/小型社区，规模扩大时需升级增量 API 和排行榜聚合表。

## 目录

```text
cmd/server/           服务入口与环境配置
internal/api/         HTTP、认证、验证码、排行榜及集成测试
internal/database/    MySQL 表结构、事务与账户存储
internal/mailer/      强制 TLS 的 SMTP 发信实现
internal/model/       数据验证与时间周期
web/                  可直接部署的网页资源
deploy/Caddyfile      HTTPS 反向代理
compose.yaml          Go + MySQL + Caddy
```

## 云服务器部署

需要一台安装 Docker Engine 和 Compose 插件的 Linux 服务器、一个指向服务器公网 IP 的域名，以及 SMTP 发信服务。开放入站 80/443，允许出站访问 SMTP。MySQL 3306 和应用 8080 不映射到公网。

```sh
git clone https://github.com/kkkcreate/water-reminder-server.git
cd water-reminder-server
cp .env.example .env
```

编辑 `.env`：设置 DOMAIN（不含 https://）、两个独立数据库密码、EMAIL_CODE_KEY，以及 SMTP 配置。用 `openssl rand -hex 32` 分别生成密码/密钥，避免 DSN 特殊字符；`.env` 已忽略，不要提交。邮箱使用服务商提供的 SMTP 授权码。587 端口通常使用 `SMTP_TLS_MODE=starttls`，465 端口使用 `implicit`，两者均验证 TLS 证书，不允许明文回退。SMTP_FROM 必须是服务商允许的发信地址；域名邮箱按服务商要求设置 SPF/DKIM。

```sh
docker compose up -d --build
docker compose logs --tail=100 app caddy
curl https://你的域名/api/health
```

Caddy 自动申请并续期 HTTPS 证书。访问 `https://你的域名` 即可使用网页；Windows 客户端在「账户与同步」填写同一个地址。首次上线请实际收取注册、找回密码两种邮件，检查垃圾邮箱和发信额度。未配置邮件服务时 API 返回 503，不会跳过邮箱验证。

网页支持手机和电脑查看记录、统计、日历与排行榜。系统置顶提醒、托盘、息屏/休眠处理和开机启动需要 Windows 客户端。

## 本地开发

要求 Go 1.26+、MySQL 8.4。创建独立的 `qingyin` 数据库和具备该库建表/读写权限的数据库用户，然后设置：

```sh
export MYSQL_DSN='qingyin:password@tcp(127.0.0.1:3306)/qingyin?parseTime=true&charset=utf8mb4'
export EMAIL_CODE_KEY='至少32字符的随机密钥'
export PUBLIC_ORIGIN='http://localhost:8080'
export COOKIE_SECURE=false
export LISTEN_ADDR='127.0.0.1:8080'
# 同时设置 SMTP_HOST、SMTP_PORT、SMTP_USERNAME、SMTP_PASSWORD、SMTP_FROM。
go run ./cmd/server
```

仅本机开发使用 HTTP/COOKIE_SECURE=false。直接对外部署时 TRUST_PROXY 保持 false；Compose 因应用仅能通过 Caddy 对外访问而设为 true，使用 Caddy 重写的客户端 IP 头限流。不要在可被直接访问的后端上信任该头。

## 旧用户迁移

1. 在旧客户端导出 JSON 备份，保留副本。
2. 在新网页或 Windows 客户端完成邮箱验证码注册并登录。
3. Windows 端点击「迁移本机记录」；网页或跨电脑使用「导入 JSON 备份」。确认目标账户后导入。
4. 在日历和趋势中核对历史记录与目标。可再次导入同一备份，已存在的记录会跳过。

不要直接把不同用户的数据合并成一个账户。账户登录不自动上传本地数据，迁移由用户明确点击发起。服务器数据库备份和用户 JSON 导出是两种不同层次的备份。

## 测试与维护

```sh
go vet ./...
go test ./...
TEST_MYSQL_DSN='root:test-password@tcp(127.0.0.1:3306)/?parseTime=true' go test -race -count=1 ./...
```

集成测试需要能创建/删除测试库的 MySQL 账户，每次创建随机 `qingyin_test_*` 数据库，结束后清理，不使用业务库。测试通过内存邮件发送器验证验证码流程，不向真实邮箱发信。CI 使用独立 MySQL 8.4 容器运行集成测试。

网页源文件由客户端仓库的 `src/` 维护：在客户端仓库执行 `npm run sync:web -- ../water-reminder-server/web`，再提交本仓库网页变更。避免手改两份资源造成不一致。

上线前定期备份 MySQL；下面命令在容器内读取已有密码，输出完整业务库备份（包含账户和会话数据，需私密保存）：

```sh
docker compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysqldump -uqingyin --single-transaction --no-tablespaces qingyin' > qingyin.sql
```

恢复请先停止 app 并验证备份，向目标库导入；不要对现有生产数据盲目覆盖。升级前备份数据和 `.env`，执行 `git pull && docker compose up -d --build`。持久化数据在 Docker volumes，`docker compose down` 保留数据，带 `-v` 会删除数据库卷。

目前没有管理用户的运营后台、修改绑定邮箱或注销账户界面；本仓库的「后台」指应用后端服务。不要向公网暴露数据库管理工具。
