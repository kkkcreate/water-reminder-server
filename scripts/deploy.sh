#!/bin/bash
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
[[ $EUID == 0 && $# == 1 && $1 =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 64
version=$1
config=/etc/qingyin-deploy
state=/var/lib/qingyin-deploy
mkdir -p "$state"
exec 9>"$state/lock"
flock -n 9 || { echo '已有部署正在执行'; exit 75; }
cd "$config"
compose=(docker compose --env-file "$config/.env" -p water-reminder-server -f "$config/compose.yaml" -f "$config/compose.test-1gb.yaml")
[[ ! -f "$config/image.yaml" ]] || compose+=(-f "$config/image.yaml")
app=$("${compose[@]}" ps -q app)
[[ -n "$app" ]] || { echo '未找到运行中的应用，需先完成首次部署'; exit 1; }
previous=$(docker inspect --format '{{.Image}}' "$app")
origin=$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$app" | sed -n 's/^PUBLIC_ORIGIN=//p')
[[ "$origin" =~ ^https://([a-zA-Z0-9.-]+)$ ]] || { echo '仅支持已启用域名 HTTPS 的部署'; exit 1; }
domain=${BASH_REMATCH[1]}
health() {
  curl --noproxy '*' -fsS --connect-timeout 3 --max-time 5 \
    --resolve "$domain:443:127.0.0.1" "$origin/api/health"
}
health > "$state/before-health.json"
previous_version=$(python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] is True; print(d.get("version",""))' < "$state/before-health.json")
work=$(mktemp -d "$state/run-$version-XXXXXXXX")
changed=0
restore() {
  code=$?
  trap - EXIT HUP INT TERM
  if (( code != 0 && changed == 1 )); then
    echo '部署失败，正在恢复上一个应用镜像（不覆盖数据库）'
    printf 'services:\n  app:\n    image: "%s"\n    pull_policy: never\n' "$previous" > "$config/image.yaml"
    if "${compose[@]}" up -d --no-build --no-deps --force-recreate app; then
      recovered=0
      for attempt in {1..30}; do
        if health > "$work/rollback-health.json" 2>/dev/null && python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] is True and d.get("version","")==sys.argv[1]' "$previous_version" < "$work/rollback-health.json"; then
          recovered=1; break
        fi
        sleep 2
      done
      if (( recovered )); then echo '旧版本已恢复'; else echo '回退健康检查失败，请检查服务器；数据库备份已保留' >&2; fi
    else
      echo '回退启动失败，请检查服务器；数据库备份已保留' >&2
    fi
  fi
  rm -f "$work/qingyin-server-image.tar.gz"
  exit "$code"
}
trap restore EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP
echo "开始部署 $version"
curl -fsSL --retry 3 --connect-timeout 15 --max-time 120 \
  "https://api.github.com/repos/kkkcreate/water-reminder-server/releases/tags/$version" -o "$work/release.json"
python3 - "$work/release.json" "$version" <<'PY'
import json, sys
with open(sys.argv[1]) as f:
    r = json.load(f)
assert r['tag_name'] == sys.argv[2] and not r['draft'] and not r['prerelease']
assert r['author']['login'] in ('kkkcreate', 'github-actions[bot]')
assert {'qingyin-server-image.tar.gz', 'qingyin-server-image.tar.gz.sha256'} <= {a['name'] for a in r['assets']}
PY
base="https://github.com/kkkcreate/water-reminder-server/releases/download/$version"
for file in qingyin-server-image.tar.gz qingyin-server-image.tar.gz.sha256; do
  curl -fsSL --retry 3 --connect-timeout 15 --max-time 300 "$base/$file" -o "$work/$file"
done
# 只校验固定文件名，拒绝校验文件注入其他路径。
checksum=$(cat "$work/qingyin-server-image.tar.gz.sha256")
[[ "$checksum" =~ ^([a-f0-9]{64})[[:space:]]+qingyin-server-image.tar.gz$ ]] || exit 1
expected=${BASH_REMATCH[1]}
actual=$(sha256sum "$work/qingyin-server-image.tar.gz")
[[ ${actual%% *} == "$expected" ]] || { echo '镜像校验失败'; exit 1; }
python3 - "$work/qingyin-server-image.tar.gz" <<'PY'
import json, sys, tarfile
with tarfile.open(sys.argv[1], 'r:gz') as archive:
    with archive.extractfile('manifest.json') as f:
        manifest = json.load(f)
assert len(manifest) == 1 and manifest[0]['RepoTags'] == ['qingyin-server:test']
PY
backup="$state/backups/$(date -u +%Y%m%dT%H%M%SZ)-$version"
mkdir -p "$backup"
cp "$config/.env" "$backup/.env"
printf '%s\n' "$previous" > "$backup/previous-image"
"${compose[@]}" exec -T db sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysqldump -u"$MYSQL_USER" --single-transaction --no-tablespaces "$MYSQL_DATABASE"' | gzip > "$backup/database.sql.gz"
gzip -t "$backup/database.sql.gz"
test "$(stat -c %s "$backup/database.sql.gz")" -gt 100
docker load -i "$work/qingyin-server-image.tar.gz"
image=$(docker image inspect --format '{{.Id}}' qingyin-server:test)
[[ $(docker image inspect --format '{{.Architecture}}' "$image") == amd64 ]]
docker tag "$image" "qingyin-server:deploy-$version"
# 持久化镜像选择；主机重启及后续部署均沿用已选镜像。
if [[ ! -f "$config/image.yaml" ]]; then compose+=(-f "$config/image.yaml"); fi
changed=1
printf 'services:\n  app:\n    image: "%s"\n    pull_policy: never\n' "$image" > "$config/image.yaml"
"${compose[@]}" up -d --no-build --no-deps --force-recreate app
for attempt in {1..60}; do
  if health > "$work/health.json" 2>/dev/null && python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["ok"] is True and d["version"]==sys.argv[1]' "${version#v}" < "$work/health.json"; then
    changed=0
    printf '%s %s %s\n' "$(date -u +%FT%TZ)" "$version" "$image" >> "$state/history.log"
    echo "部署成功：$version；数据库备份：$backup"
    exit 0
  fi
  sleep 2
done
echo '新版本健康检查失败' >&2
exit 1
