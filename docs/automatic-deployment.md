# 自动发布与部署

原仓库的生产部署仅允许 `kkkcreate` 发起。公开仓库允许查看脚本，不会公开 GitHub Secrets 或服务器密码。fork 的仓库 ID 不同，部署任务会跳过，也不会继承原仓库的密钥。PR 只运行测试。不要给不受信任的人仓库写入或管理员权限：能够修改受信任分支工作流的人可能间接使用密钥。

## 日常更新

1. 提交代码到 `main`，等待 **Go and MySQL** 检查成功。
2. 在 Actions 打开 **Publish release → Run workflow**，分支保持 `main`，填写新版本，例如 `v3.2.2`。版本号必须与健康接口的版本一致。
3. 工作流下载该提交已测试的镜像，校验后创建正式 Release，然后部署到生产服务器。无需登录服务器或再次上传镜像。
4. 在 Actions 查看绿色结果；健康检查必须返回对应版本才算成功。

已有正式版本可通过 **Deploy production → Run workflow** 填版本号重新部署。手动发布的正式 Release 也会触发部署，但必须附带镜像和 SHA-256 文件。预发布、草稿、PR 和 fork 不部署。重复运行旧版本可能使应用降级，操作前确认数据库结构兼容。

## 首次初始化

适用于已经正常运行的域名 HTTPS + `compose.yaml` + `compose.test-1gb.yaml` 部署，Compose 项目名必须是 `water-reminder-server`。脚本只更新应用，保留 MySQL 和 Caddy 容器、数据卷及证书。

1. 管理员生成独立 Ed25519 密钥。私钥保存在 GitHub `production` Environment 的 `DEPLOY_SSH_KEY`；与服务器核对过指纹的主机公钥保存为 `DEPLOY_KNOWN_HOSTS`。不要将私钥提交到 Git，也不要关闭 SSH 主机校验。
2. `production` Environment 中添加变量 `DEPLOY_HOST`，值为服务器公网 IP。部署分支仅允许 `main`，标签仅允许 `v*`。保持仓库写入/管理权限只有可信管理员。
3. 在服务器下载当前受信任提交的三个 `scripts/*.sh` 文件，将部署公钥保存到文件，然后执行：

   ```bash
   sudo bash scripts/setup-deploy.sh /home/admin/water-reminder-server /tmp/qingyin-deploy.pub
   ```

4. 初始化安装 `/usr/local/sbin/qingyin-deploy` 与受限 SSH 网关，创建 `qingyin-deploy` 用户。该密钥不能打开终端、转发端口或运行任意命令；只接受 `deploy v数字.数字.数字`。服务器再次核对原仓库的正式 Release。
5. 用 **Deploy production** 部署当前版本，完成首次验证。

初始化会把现有 `.env` 和 Compose 配置复制到管理员专用的 `/etc/qingyin-deploy/`。后续普通应用更新不需要 `git pull`，服务器源码目录的提交号不代表实际运行版本，应查看 `/api/health`。如修改 SMTP、数据库密码、内存限制或基础设施配置，需要管理员同步修改 `/etc/qingyin-deploy/` 中的配置；Caddy 配置仍在原项目目录。

## 备份与恢复

每次更新前备份数据库与环境配置到 `/var/lib/qingyin-deploy/backups/`，仅 root 可读。镜像压缩包校验通过后才加载；部署使用镜像内容 ID，避免可变标签误指向别的版本。更新会短暂重建应用容器，不承诺零停机。

如果启动或健康检查失败，自动恢复上一镜像，并验证旧版本健康接口。数据库不会自动恢复，以免丢失部署期间用户的新数据。自动回退要求数据库迁移兼容上一版本；破坏性表结构变更必须另行设计迁移方案。备份保留在同一台服务器，还应由管理员定期复制到独立备份位置。当前不会自动删除历史备份或镜像，需要按磁盘使用情况维护。

部署历史在 GitHub Actions、production Environment 和服务器 `/var/lib/qingyin-deploy/history.log` 中查看。回退也失败时工作流保持红色，需管理员处理，不会把失败报告为成功。

## 开源与部署权限

原仓库 ID、首次发起账户 ID、重跑账户名均由 GitHub 事件提供，部署任务会核对三者。发布任务同样校验，并且仅接受主分支。公开工作流和日志中不输出部署私钥、环境配置、数据库备份或 SMTP 密码。

他人在自己服务器部署独立实例时，需要自行配置自己的凭据、域名、环境和工作流中的仓库/账户限制；不会获得原项目生产环境的访问权限。代码公开与许可证授予的使用范围是两回事，应另行查看项目许可证。
