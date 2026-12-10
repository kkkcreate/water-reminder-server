#!/bin/bash
set -euo pipefail
# SSH 密钥只能请求正式版本部署，禁止任意命令、转发和交互终端。
if [[ "${SSH_ORIGINAL_COMMAND:-}" =~ ^deploy\ (v[0-9]+\.[0-9]+\.[0-9]+)$ ]]; then
  exec /usr/bin/sudo -n /usr/local/sbin/qingyin-deploy "${BASH_REMATCH[1]}"
fi
printf '仅允许 deploy v主版本.次版本.修订版本\n' >&2
exit 64
