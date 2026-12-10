#!/bin/bash
set -euo pipefail
umask 077
[[ $EUID == 0 && $# == 2 ]] || { echo '用法：sudo bash scripts/setup-deploy.sh 项目绝对路径 SSH公钥文件'; exit 64; }
project=$(realpath "$1")
key=$(cat "$2")
[[ "$key" =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+(\ [^$'\n']*)?$ ]] || { echo '需要单行 ed25519 公钥'; exit 1; }
scripts=$(cd -- "$(dirname -- "$0")" && pwd)
for command in docker curl python3 flock sudo; do command -v "$command" >/dev/null; done
[[ -f "$project/.env" && -f "$project/compose.yaml" && -f "$project/compose.test-1gb.yaml" ]]
docker compose --env-file "$project/.env" --project-directory "$project" -p water-reminder-server -f "$project/compose.yaml" -f "$project/compose.test-1gb.yaml" config --quiet
app=$(docker compose --env-file "$project/.env" --project-directory "$project" -p water-reminder-server -f "$project/compose.yaml" -f "$project/compose.test-1gb.yaml" ps -q app)
[[ -n "$app" ]] || { echo '未找到已有应用，初始化不执行首次上线'; exit 1; }
if ! id qingyin-deploy >/dev/null 2>&1; then
  useradd --system --create-home --home-dir /var/lib/qingyin-deploy-user --shell /bin/bash qingyin-deploy
fi
config=/etc/qingyin-deploy
install -d -m 700 "$config" /var/lib/qingyin-deploy
# 固定配置由管理员持有，部署账户不能修改配置或读取密码。
install -m 600 "$project/.env" "$config/.env"
install -m 600 "$project/compose.yaml" "$config/compose.yaml"
install -m 600 "$project/compose.test-1gb.yaml" "$config/compose.test-1gb.yaml"
install -m 755 "$scripts/deploy.sh" /usr/local/sbin/qingyin-deploy
install -m 755 "$scripts/deploy-gateway.sh" /usr/local/bin/qingyin-deploy-gateway
install -d -m 755 /var/lib/qingyin-deploy-user/.ssh
printf 'restrict,command="/usr/local/bin/qingyin-deploy-gateway" %s\n' "$key" > /var/lib/qingyin-deploy-user/.ssh/authorized_keys
chown -R root:root /var/lib/qingyin-deploy-user
chmod 755 /var/lib/qingyin-deploy-user
chmod 644 /var/lib/qingyin-deploy-user/.ssh/authorized_keys
printf 'qingyin-deploy ALL=(root) NOPASSWD: /usr/local/sbin/qingyin-deploy\n' > /etc/sudoers.d/qingyin-deploy
chmod 440 /etc/sudoers.d/qingyin-deploy
visudo -cf /etc/sudoers.d/qingyin-deploy
echo '初始化完成：仅允许部署正式版本，不授予 SSH 终端或端口转发权限。'
