# 轻饮 · Go 多用户服务

轻饮的独立后端与网页端。使用 Go、MySQL 8.4，提供邮箱验证注册、邮箱找回密码、账户数据同步、旧版迁移和全用户饮水排行榜。Windows 和 Mac 共用的客户端源码在 [water-reminder](https://github.com/kkkcreate/water-reminder/tree/feature/cloud-multiuser)。

GitHub 登录配置、客户端下载与游客访问规则见 [GitHub 登录与客户端下载](docs/github-login.md)。

## 功能与数据规则

- 注册：邮箱 + 6 位验证码 + 密码 + 用户名 + 昵称。验证码验证通过才创建账户，邮箱即绑定邮箱。用户名全站唯一，用于登录；昵称允许重名，用于资料与排行榜展示。二者可分别在账户页修改，互不覆盖；兼容旧客户端省略用户名或昵称的请求。
- 找回密码：向邮箱发送重设验证码，验证后设置新密码，并撤销该用户的所有旧会话。不发送原密码。
- 验证码：安全随机生成、HMAC 哈希存储、10 分钟有效、只使用一次、最多 5 次错误尝试；同一邮箱和用途 60 秒重发间隔、每小时最多发送 5 次。注册和重设密码的验证码不可互用。
- 密码：bcrypt cost 12，12–72 字节。会话：随机 256 位令牌，服务端仅存 SHA-256；登录请求 `rememberMe=true` 时固定 30 天有效，普通会话最多 7 天。网页勾选「30 天免登录」时持久保存 HttpOnly / Secure / SameSite=Strict Cookie，未勾选使用会话 Cookie。Windows 3.1.0 默认勾选，使用当前 Windows 用户的 DPAPI 加密保存令牌并在启动时恢复，不保存密码。退出或重设密码会撤销相应会话。
- 每个用户独立保存饮水记录、历史目标和提醒偏好。开机启动是设备设置，不在账户之间同步。
- 排行榜：北京时间自然日、周一开始的自然周、自然月、自然年，按毫升降序；同量并列排名，每页 50 人，包含没有记录的用户。无需登录，只返回用户 ID、昵称、头像、总量，不返回邮箱或个人逐条记录。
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

已经部署完成、希望以后通过 GitHub 一键更新：参见 [自动发布与部署](docs/automatic-deployment.md)。该流程仅允许仓库所有者发布/部署，提供更新前备份、版本健康检查与失败回退。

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

Caddy 自动申请并续期 HTTPS 证书。访问 `https://你的域名` 即可使用网页；Windows 3.0.1 客户端在打包配置或本机覆盖配置中设置同一个地址，登录页无需填写地址，详见客户端仓库的「客户端服务器配置」。首次上线请实际收取注册、找回密码两种邮件，检查垃圾邮箱和发信额度。未配置邮件服务时 API 返回 503，不会跳过邮箱验证。

网页支持手机和电脑查看记录、统计、日历与排行榜。系统置顶提醒、托盘、息屏/休眠处理和开机启动需要 Windows 客户端。

首次使用 1 GB 测试套餐，请先参考下面的「1 GB 测试服务器」流程，避免直接在服务器执行构建。

## 1 GB 测试服务器

用于先跑通十来个人的注册、记录、排行和邮件流程。使用 Ubuntu 系统镜像，部署时建议保留 1–2 GB 的磁盘交换空间；交换空间只用于缓冲短时内存压力，不增加实际内存。首次连接服务器后先运行 `free -h`、`swapon --show`，根据现有交换空间情况设置，避免重复创建。

`compose.test-1gb.yaml` 限制 MySQL、Go 和 Caddy 的容器内存上限分别为 512 / 192 / 96 MiB；降低 MySQL 的连接数、缓存和临时表内存，关闭 Performance Schema 诊断采集。Go 设置软内存目标。三个容器的上限合计 800 MiB，主机和 Docker 仍需要额外内存；这是测试配置，实际资源占用需要在购买的机器上验收。CI 验证受限容器能初始化数据库、启动服务和响应 HTTPS，但 CI 主机本身不是 1 GB 云实例。

应用镜像由 GitHub Actions 构建。服务器只下载和运行镜像，不安装 Go，也不在 1 GB 机器上编译：

1. 在 GitHub 后端仓库打开 Actions，选择对应代码提交且成功的 **Go and MySQL** 运行。
2. 在运行页面底部下载 **qingyin-server-linux-amd64** 构件并解压，获得镜像压缩包和 SHA-256 校验文件。下载构件需要登录 GitHub，构件保存 30 天。镜像仅用于 x86_64 / amd64 Linux 服务器。
3. 将这两个文件上传至服务器项目目录。服务器上的代码应与该次 Actions 提交一致，避免配置与镜像版本不同。
4. 按前面的部署说明填写 `.env`，完成域名解析和 SMTP 配置，再运行：

```sh
sha256sum -c qingyin-server-image.tar.gz.sha256
sudo docker load -i qingyin-server-image.tar.gz
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml up -d --no-build
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml ps
sudo docker stats --no-stream
```

小内存流程必须带 `--no-build`，不用前面的 `up --build`。首次启动仍需要下载 MySQL 和 Caddy 镜像。查看日志、停止、更新时均使用相同的两个 `-f` 参数；更新先获取新版本代码和对应镜像，加载镜像后再次执行 `up -d --no-build`。域名和邮件尚未准备好时，先完成服务器环境检查即可，不要通过关闭邮箱验证来绕过注册步骤。

后续升级套餐时，原服务器内存升级不需要修改业务代码。保留数据库持久化卷，按需调整或移除小内存限制；如果更换服务器，则先备份和迁移 MySQL 数据、`.env`、域名解析和证书数据。不要运行 `docker compose down -v`，该选项会删除数据库卷。

## 无域名测试：通过 SSH 连接服务器

此模式适合先自行验收完整功能。网页和 Windows 客户端通过本机 `http://localhost:8080` 访问，实际数据保存在云服务器 MySQL 中，公网传输由 SSH 加密。它不是供其他人直接打开公网 IP 的共享网站入口；他人独立访问需另行配置访问方式，不要分享服务器管理员凭证。

1. 按 1 GB 流程将预构建镜像加载到服务器。在服务器项目目录复制 `.env.example` 为 `.env`，把 `DOMAIN` 设为 `localhost`，数据库密码和验证码密钥分别使用随机值，SMTP 部分填已开通邮箱的参数。`DOMAIN=localhost` 只是配置占位，不需要购买域名。
2. 普通 163 邮箱可使用 `SMTP_HOST=smtp.163.com`、`SMTP_PORT=465`、`SMTP_TLS_MODE=implicit`，用户名和发信地址填写完整邮箱地址，密码填写客户端授权码。实际收发能力需在服务器上验证。
3. 在服务器运行：

```sh
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml -f compose.test-local.yaml up -d --no-build db app
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml -f compose.test-local.yaml ps
curl --fail http://localhost:8080/api/health
```

只启动数据库和 Go 服务，不启动 Caddy、不申请 HTTPS 证书。如果此前已启动 Caddy，先使用原来的 Compose 参数执行 `stop caddy`。测试入口只绑定服务器 `127.0.0.1:8080`，不开放公网 8080 或 MySQL 3306；本模式需要能从你的电脑通过 SSH 连接服务器的 22 端口。

4. 在你自己的 Windows PowerShell 中运行下列命令，替换实际登录用户名和公网 IP：

```powershell
ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L 127.0.0.1:8080:127.0.0.1:8080 登录用户名@服务器公网IP
```

保持这个终端窗口运行，没有持续输出是正常现象。浏览器打开 **http://localhost:8080**，Windows 3.0.1 客户端需要在 `%APPDATA%\water-reminder\client-config.json` 中设置 `{"serverUrl":"http://localhost:8080"}` 并重新登录；默认安装包连接公网服务。此模式只允许这个来源地址，请勿改为 `http://127.0.0.1:8080`，否则浏览器的写入请求会因来源不匹配被拒绝。终端关闭或 SSH 断开后，本机入口停止访问，云端服务与数据仍保留。

5. 依次验证邮箱注册、450/500 ml 记录、排行、退出登录、邮箱找回密码，最后验证 Windows 客户端登录和旧数据迁移。只有实际收到邮件，才能确认 SMTP 联调完成。

无域名模式的后续日志、更新、停止均带三个 `-f` 参数。未来切换到域名 HTTPS 时，填写真实 `DOMAIN`，使用基础配置与 1 GB 配置运行 `up -d --no-build`，不再加载 `compose.test-local.yaml`。服务会移除本地 HTTP 端口映射、恢复安全 Cookie 并启动 Caddy；不要删除数据库卷。

## 公网 IP 的 HTTPS：无需购买域名

使用固定公网 IPv4、入站 TCP 80/443，以及 `compose.public-ip.yaml`，可让其他人直接访问 `https://公网IP`。本模式使用 Caddy 2.11.9 与 Let's Encrypt 的 `shortlived` 证书配置，不使用自签名证书。证书有效期较短，由持续运行的 Caddy 自动续期；保留 `caddy_data` 卷和 80/443 访问规则。官方说明：[IP 证书](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability)、[Caddy ACME 配置](https://caddyserver.com/docs/caddyfile/directives/tls#issuers)。

已通过 SSH 模式注册的用户可以继续使用原账户，数据库卷不变。本次新增的是部署配置，兼容 `9330dd8` 及 `d24713f` 已构建的应用镜像，无需重新上传应用镜像。

1. 在服务器项目目录执行 `git pull --ff-only`。在私密目录备份 `.env` 和数据库；只将 `.env` 中的 `DOMAIN` 改成实际公网 IPv4（例如 `8.208.8.35`），不加协议或端口，保留数据库密码、邮件参数及验证码密钥。
2. 使用以下三个配置文件运行。不要同时加载 `compose.test-local.yaml`，否则仍会保留本地测试的来源及 Cookie 配置。

```sh
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml -f compose.public-ip.yaml pull caddy
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml -f compose.public-ip.yaml config --quiet
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml -f compose.public-ip.yaml run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml -f compose.public-ip.yaml up -d --no-build
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml -f compose.public-ip.yaml ps
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml -f compose.public-ip.yaml logs --tail=60 caddy
```

3. 等待证书申请成功，使用 `curl --fail https://公网IP/api/health` 验证，预期返回 `{"ok":true}`。不要添加 `-k` 绕过证书校验。CI 检查 Compose 合并、来源地址、安全 Cookie、端口隔离及 Caddy 证书配置；真实证书签发和公网连通性必须在服务器验收。
4. 浏览器访问 `https://公网IP` 并重新登录，Windows 3.0.1 客户端通过打包配置或本机覆盖配置使用同一个地址，登录页无需填写地址。原来的 `http://localhost:8080` 入口会停止工作，可以关闭本机 SSH 隧道。用手机移动网络再次打开 HTTPS 地址，确认访问不依赖本机或 SSH。

以后查看日志、更新服务均使用本节的三个 `-f` 参数。切换公网入口无需运行 `down`，不要执行 `down -v`。如果需暂时恢复 SSH 测试，把 `DOMAIN` 改回 `localhost`，用公网配置执行 `stop caddy` 后，再按上一节启动 `db app`。

## 添加域名并保留 IP 客户端接口

域名解析不等于源站已经配置证书。若 Cloudflare 显示 525，需要检查源站 TLS；原来的 IP 证书不覆盖新域名。使用 `compose.domain.yaml` 可让域名和 IP 各自申请正确证书，旧客户端的 IP API 保持可用，访问 IP 网页时跳转域名。数据库、账号及 SMTP 配置保持原样。

1. 让域名管理者确认域名 A 记录指向服务器公网 IP。首次签发时建议只把该条记录改为「仅 DNS / DNS only」（灰色云朵），避免 Cloudflare 的跳转规则或回源 TLS 干扰 HTTP 验证；检查不存在指向其他服务器的 AAAA 记录。
2. 在服务器项目目录备份 `.env`，更新代码，设置 `DOMAIN=qingyin.antfe.com` 与 `PUBLIC_IP=8.208.8.35`（按实际地址替换）。此模式仍需开放 TCP 80/443。
3. 使用基础配置、1 GB 配置和域名配置启动，不同时加载本地 HTTP 或公网 IP 专用配置：

```sh
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml -f compose.domain.yaml pull caddy
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml -f compose.domain.yaml config --quiet
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml -f compose.domain.yaml run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml -f compose.domain.yaml up -d --no-build
sudo docker compose -f compose.yaml -f compose.test-1gb.yaml -f compose.domain.yaml logs --tail=60 caddy
curl --fail https://qingyin.antfe.com/api/health
curl --fail https://8.208.8.35/api/health
```

首次申请需要等待公网验证完成。CI 验证配置合并、两类证书配置和 IP 接口保留；真实签发需在服务器确认。如果重新开启 Cloudflare 代理，SSL/TLS 模式使用 Full (strict)，保持域名的 HTTP 证书验证路径可访问。无需购买证书，也不要关闭客户端证书校验或改用 Flexible 绕过错误。Caddy 会持续管理证书续期。

已安装的客户端仍可连接原 IP；等域名验收通过，再按客户端仓库说明将打包地址改为域名。以后迁移服务器时，使用固定域名的客户端无需重新填写 IP。网页登录来源切换后需重新登录，原账号和记录保留。

## 3.1.0 免登录功能升级

需要更新 Go 镜像后再使用新版客户端的 30 天免登录。仅执行 `git pull` 不会更新运行中的镜像。按 1 GB 流程下载本次成功 Actions 的 `qingyin-server-linux-amd64` 构件，上传镜像及校验文件，备份数据库和 `.env` 后加载镜像，再用当前部署方式的 Compose 参数执行 `up -d --no-build`。不需要修改数据库表结构，不删除数据库卷。

`GET /api/health` 返回 `rememberLoginDays: 30` 表示新功能已经部署。`POST /api/auth/login` 接收可选布尔字段 `rememberMe`，响应包含 `remembered` 和 `expiresAt`；原客户端未传该字段时保持普通登录兼容。免登录从本次登录起固定 30 天，不因每次打开软件而无限延长。密码重设会撤销所有会话。

## 本地开发环境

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

用户管理入口为 `/admin.html`，仅管理员可用，详见下方管理员说明。当前仍不提供用户自行修改绑定邮箱或注销账户的界面。不要向公网暴露数据库管理工具。

## v3.2.0 升级

先升级后端，再安装 v3.2.0 客户端。启动时自动创建 `user_avatars` 表，不需要手动执行 SQL，也不会重置现有用户或饮水记录。头像保存在 MySQL 中，随数据库备份保存。

新增 `PUT /api/me/avatar`，请求为 `{ "image": "data:image/jpeg;base64,..." }`，需要当前登录身份及请求验证头。只接受 JPEG/PNG，校验尺寸及大小后重新编码为 128×128 JPEG。`/api/me`、登录响应及排行榜条目新增 `avatar` 字段。

设置新增 `closeAction`（`tray` 或 `exit`）及 `quickAmounts`（两个 1–5000 的整数）。旧版备份缺失字段时默认使用 `tray` 和 `[450,500]`。

网页移除说明性提示并改为自动保存设置，使用内容摘要标识静态资源，避免升级后继续使用旧的 JS/CSS。`GET /api/health` 返回 `version: "3.2.0"` 可确认服务器已经更新。

## v3.2.1 网页免登录与同步

网页未登录时直接进入今日饮水，使用 IndexedDB 持久保存本机记录、目标及偏好设置，支持备份导入导出。登录后可在账户页同步本机记录，按 ID 去重；退出后回到本机数据。同步沿用 `/api/migrations/local`，空账户首次导入继承本机设置，已有云端数据的目标保留云端值。

写操作可携带 `X-Qingyin-Account` 账户 ID，服务端会核对当前会话，避免多标签页切换账户后误写数据。健康接口版本为 `3.2.1`。无需新增数据库迁移。

## v3.3.0 管理员与用户管理

访问 `/admin.html` 管理用户；管理员登录网页后，账户页也会显示「用户管理」。支持邮箱/昵称搜索、状态筛选、分页、注册时间、记录数量、累计饮水量、禁用/恢复、强制退出、删除账户及操作记录。普通用户与未登录用户不能调用管理 API。

首次启动时从 `ADMIN_EMAIL` 读取管理员邮箱，留空时使用 `SMTP_FROM` 的邮箱地址，写入数据库 `administrator` 表并固定。之后 SMTP 配置变化不会转移权限。已有同邮箱账户直接获得管理员角色并沿用轻饮登录密码；若尚未注册，会自动创建账户并设置不可获知的随机密码，首次使用通过 `sudo bash scripts/reset-admin-password.sh` 设置密码。不会生成通用默认密码，也不会将 SMTP 授权码作为登录密码。新角色由服务端判断，注册请求不接受角色字段。管理员自己的账户不能被禁用、强制退出或删除，也不能在页面更改固定邮箱或密码。公开注册和找回密码不接受管理员邮箱，管理员不参加排行榜；密码后续只能通过服务器脚本重设。

禁用操作撤销全部会话并阻止重新登录，恢复后需要重新登录。删除前必须输入目标邮箱，事务内清除用户、记录、目标、头像、会话、状态及该邮箱的验证码；审计保留管理员编号、目标编号、操作及时间，不保留已删账户的邮箱。服务器备份与设备上的本机数据不会随账户删除而清除。

数据库变更仅增加 `administrator`、`account_controls`、`admin_audit` 表，不修改旧记录。不要降级到 v3.3.0 之前的服务来继续运营已禁用账户的系统：旧版不执行禁用校验。管理员页面属于后端网页资源，Windows 客户端无需升级即可继续使用普通账户功能。

API：`GET /api/admin/users?q=&status=&page=1`、`GET /api/admin/audit?page=1`、`POST /api/admin/users/{id}/{disable|enable|logout|delete}`。操作请求体为 `{}`，删除请求体为 `{"confirmation":"目标邮箱"}`，均需管理员会话与请求验证头。


## 3.10.0 分平台下载与更新

Windows、Apple 芯片 Mac 和网页仍使用同一后台、同一账户和同一份云端数据，不需要数据库迁移。桌面系统独立发版，网页与服务端的版本由 `applicationVersion` 标识。

- Windows 读取正式标签 `vX.Y.Z` 的 x64 MSI 及其签名。Mac 读取 `macos-vX.Y.Z` 的 arm64 DMG，应用内更新使用同标签的 `.app.tar.gz` 和签名。客户端分别验证各自公钥。
- 网页读取 `GET /api/releases/desktop` 下 `downloads.windows` 和 `downloads.macos` 对应的版本、日期、直链和大小，缺失的平台不提供链接。顶层字段保持旧版 Windows 语义。加上 `?platform=windows` 或 `?platform=macos` 可单独查询，尚未发布时返回 204。
- `/api/releases/watch` 的 `platform=desktop` 继续只通知 Windows，`platform=macos` 只通知 Mac。自动更新分别访问 `/api/updates/windows-x86_64` 与 `/api/updates/darwin-aarch64`，缺少对应归档或签名时不推送更新。正式发布列表最多缓存两分钟。

## 3.10.1 下载页排序

网页优先显示当前系统的下载按钮。Mac 和 Windows 版本、更新公钥与安装包均保持不变。

## 3.10.2 界面更新

网页和管理页沿用绿色主题，统一按钮、表单、导航和常用操作的样式。下载页保留按平台优先排序的规则，手机可直接看到全部导航入口。

## 3.10.3 每日明细

饮水趋势中的每日明细按日期从新到旧分页，每页最多 10 天。支持直接跳页，切换统计时段回到第一页，表格不再单独上下滚动。

## 3.10.4 饮水记录

今日记录和饮水日历中的饮水量与时间移至标题下方。圆形删除按钮在鼠标悬停或键盘聚焦时显示，触屏轻点对应记录可显示或收起。

## 3.10.5 本地记录管理与控件调整

登录前后均可通过「数据同步 → 本地记录 → 查看记录」管理当前浏览器的记录。逐条删除或清空本地记录不会写入云端账户。设置、表单、登录、管理与下载页面沿用绿色主题，统一按钮、选择框、输入框和焦点样式。
