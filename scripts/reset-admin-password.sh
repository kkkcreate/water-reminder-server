#!/bin/bash
set -Eeuo pipefail
set +x
umask 077
[[ $# == 0 && -t 0 ]] || { echo '请在服务器交互终端直接执行此脚本，不传入密码参数'; exit 64; }
mapfile -t containers < <(docker ps -q --filter label=com.docker.compose.project=water-reminder-server --filter label=com.docker.compose.service=app)
[[ ${#containers[@]} == 1 ]] || { echo '未找到唯一运行中的轻饮服务容器'; exit 1; }
trap 'unset admin_password admin_confirmation' EXIT
read -r -s -p '管理员新密码（12–72 字节）：' admin_password
printf '\n'
read -r -s -p '再次输入：' admin_confirmation
printf '\n'
[[ "$admin_password" == "$admin_confirmation" ]] || { echo '两次密码不一致，未修改'; exit 1; }
# 密码仅通过标准输入传递，不出现在命令历史、进程参数或日志中。
printf '%s\n' "$admin_password" | docker exec -i "${containers[0]}" /app/admin reset-password
