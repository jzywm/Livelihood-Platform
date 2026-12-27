#!/usr/bin/env bash
# W148 8.3a 容器起栈实测脚本（仅本机；不提交）
# 使用：bash docs/qa/w148-8.3a-container-20261220/run-8.3a.sh
# 说明：密钥只从仓库外的一次性 env 文件读取，脚本不打印变量值；证据落本目录。
set -Eeuo pipefail

REPO=$(cd "$(dirname "$0")/../../.." && pwd)
EVID="$REPO/docs/qa/w148-8.3a-container-20261220"
ENVDIR='C:/Users/Administrator/.w148-handover-8.3a'
SECRETS="$ENVDIR/secrets.env"
PORTS="$ENVDIR/ports.env"
COMPOSE=(docker compose -f "$REPO/infra/docker-compose.handover.yml" --env-file "$SECRETS" --env-file "$PORTS")
BIZ=(acc cred prod profile aicore assist trade delivery gateway)
CLEANED=0

cd "$REPO"
mkdir -p "$EVID"

log() { local line; line=$(printf '[%s] %s' "$(date -Is)" "$*"); printf '%s\n' "$line" >> "$EVID/run.log"; printf '%s\n' "$line"; }
dc() { "${COMPOSE[@]}" "$@"; }
cid() { dc ps -q "$1" 2>/dev/null | head -1; }
health_of() {
  local id; id=$(cid "$1")
  if [ -z "$id" ]; then echo missing; return; fi
  docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}no-health{{end}}' "$id" 2>/dev/null || echo inspect-failed
}
status_of() {
  local id; id=$(cid "$1")
  if [ -z "$id" ]; then echo missing; return; fi
  docker inspect --format '{{.State.Status}}' "$id" 2>/dev/null || echo inspect-failed
}
wait_healthy() {
  local timeout="${WAIT_TIMEOUT:-900}" s deadline id h st last
  shift $(( $# > 0 ? 0 : 0 ))
  local services=("$@")
  for s in "${services[@]}"; do
    deadline=$((SECONDS + timeout)); last=''
    while :; do
      id=$(cid "$s" || true); h=$(health_of "$s" || true); st=$(status_of "$s" || true)
      if [ "$h" != "$last" ] || [ $((SECONDS % 30)) -lt 5 ]; then
        echo "$(date -Is) service=$s container=${id:-<none>} state=$st health=$h" >> "$EVID/health-wait.log"
        last=$h
      fi
      if [ "$h" = "healthy" ]; then
        echo "$(date -Is) service=$s HEALTHY" >> "$EVID/health-wait.log"
        break
      fi
      if [ "$st" = "exited" ] || [ "$st" = "dead" ]; then
        echo "$(date -Is) service=$s terminal state=$st health=$h" >> "$EVID/health-wait.log"
        return 1
      fi
      if [ "$SECONDS" -ge "$deadline" ]; then
        echo "$(date -Is) TIMEOUT service=$s state=$st health=$h" >> "$EVID/health-wait.log"
        return 1
      fi
      sleep 5
    done
  done
}

collect_failure() {
  {
    echo "=== date=$(date -Is) ==="
    echo "--- docker compose ps -a ---"
    dc ps -a 2>&1 || true
    echo "--- health ---"
    for s in mysql redis acc cred prod profile aicore assist trade delivery gateway h5; do
      echo "$s state=$(status_of "$s" || true) health=$(health_of "$s" || true)"
    done
    echo "--- compose logs tail (secrets redacted) ---"
    dc logs --no-color --tail=120 2>&1 || true
  } > "$EVID/failure-raw.txt"
  python - "$EVID/failure-raw.txt" "$SECRETS" <<'PY'
import pathlib, sys
p = pathlib.Path(sys.argv[1]); text = p.read_text(encoding="utf-8", errors="ignore")
for line in pathlib.Path(sys.argv[2]).read_text(encoding="utf-8").splitlines():
    if line and not line.startswith("#") and "=" in line:
        k, v = line.split("=", 1)
        if v: text = text.replace(v, f"<REDACTED:{k}>")
p.write_text(text, encoding="utf-8", newline="\n")
PY
}

do_down() {
  [ "$CLEANED" = "1" ] && return 0
  CLEANED=1
  log "down: docker compose down（保留镜像与卷）"
  set +e
  dc down > "$EVID/down.txt" 2>&1
  echo "DOWN_EXIT=$?" >> "$EVID/down.txt"
  set -e
  cat "$EVID/down.txt"
}

on_exit() {
  local rc=$?
  if [ "$rc" -ne 0 ] && [ "$CLEANED" = "0" ]; then
    log "脚本失败 rc=$rc，采集失败现场并 down"
    collect_failure || true
    do_down || true
  fi
  exit "$rc"
}
trap on_exit EXIT

[ -f "$SECRETS" ] || { echo "missing secrets env (not printing values)"; exit 2; }
[ -f "$PORTS" ] || { echo "missing ports env"; exit 2; }
: > "$EVID/health-wait.log"
log "开始 8.3a 起栈；env 变量名：7 个必填密钥 + HANDOVER_GATEWAY_PORT + HANDOVER_H5_PORT（值不落证据）"
{
  echo "started_at=$(date -Is)"
  echo "--- host listeners before up ---"
  netstat -ano | grep -E ':(8081|5173|18081|15173)\s' || true
  echo "--- docker ps before up ---"
  docker ps --format '{{.Names}}\t{{.Status}}\t{{.Ports}}'
} > "$EVID/host-before-up.txt"

# 阶段 1：mysql/redis
log "阶段1：up mysql redis"
set +e
dc up -d mysql redis > "$EVID/up-01-mysql-redis.txt" 2>&1
rc=$?
set -e
echo "UP_EXIT=$rc" >> "$EVID/up-01-mysql-redis.txt"
cat "$EVID/up-01-mysql-redis.txt"
[ "$rc" -eq 0 ] || exit 1
wait_healthy mysql redis

# 阶段 2：其余 8 个业务服务（acc/cred/prod/profile/aicore/assist/trade/delivery）
log "阶段2：up 其余 8 个业务服务"
set +e
dc up -d acc cred prod profile aicore assist trade delivery > "$EVID/up-02-backends.txt" 2>&1
rc=$?
set -e
echo "UP_EXIT=$rc" >> "$EVID/up-02-backends.txt"
cat "$EVID/up-02-backends.txt"
[ "$rc" -eq 0 ] || exit 1
wait_healthy acc cred prod profile aicore assist trade delivery

# 阶段 3：gateway
log "阶段3：up gateway"
set +e
dc up -d gateway > "$EVID/up-03-gateway.txt" 2>&1
rc=$?
set -e
echo "UP_EXIT=$rc" >> "$EVID/up-03-gateway.txt"
cat "$EVID/up-03-gateway.txt"
[ "$rc" -eq 0 ] || exit 1
wait_healthy gateway

# 阶段 4：h5
log "阶段4：up h5"
set +e
dc up -d h5 > "$EVID/up-04-h5.txt" 2>&1
rc=$?
set -e
echo "UP_EXIT=$rc" >> "$EVID/up-04-h5.txt"
cat "$EVID/up-04-h5.txt"
[ "$rc" -eq 0 ] || exit 1
wait_healthy h5

# 采集：ps、health、端口映射、9 服务探活、H5、stats
log "采集最终状态"
{
  echo "=== $(date -Is) docker compose ps -a ==="
  dc ps -a 2>&1 || true
  echo "=== docker inspect state/health (all project containers) ==="
  for s in mysql redis acc cred prod profile aicore assist trade delivery gateway h5; do
    id=$(cid "$s" || true)
    if [ -n "$id" ]; then
      docker inspect --format '{{.Name}} state={{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}no-health{{end}} started={{.State.StartedAt}}' "$id" 2>&1 || true
    else
      echo "service=$s container=<none>"
    fi
  done
  echo "=== docker compose port ==="
  for pair in 'mysql 3306' 'redis 6379' 'acc 8080' 'cred 8085' 'prod 8086' 'profile 8088' 'aicore 8083' 'assist 8082' 'trade 8087' 'delivery 8084' 'gateway 8081' 'h5 80'; do
    set -- $pair
    printf 'service=%s target=%s -> ' "$1" "$2"
    dc port "$1" "$2" 2>&1 || echo "(no published port)"
  done
  echo "=== host listeners while up ==="
  netstat -ano | grep -E ':(8081|5173|18081|15173)\s' || true
} > "$EVID/final-state.txt" 2>&1

# 9 个业务服务探活（8 个经 gateway 容器按服务名访问，gateway 从宿主 18081 探）
log "9 服务探活"
{
  echo "=== $(date -Is) 9 个业务服务探活 ==="
  gw=$(cid gateway)
  echo "gateway_container=$gw"
  probe_one() {
    local svc="$1" url="$2"
    echo "--- $svc ---"
    echo "command: docker exec $gw sh -c 'wget -q -S -O - \"$url\" 2>&1'"
    set +e
    docker exec "$gw" sh -c "wget -q -S -O - '$url' 2>&1"
    rc=$?
    set -e
    echo "EXIT=$rc"
  }
  probe_one acc 'http://acc:8080/acc/captcha?type=IMAGE'
  probe_one cred 'http://cred:8085/cred/merchants?page=1&size=1'
  probe_one prod 'http://prod:8086/health'
  probe_one profile 'http://profile:8088/health'
  probe_one aicore 'http://aicore:8083/health'
  probe_one assist 'http://assist:8082/assist/health'
  probe_one trade 'http://trade:8087/health'
  probe_one delivery 'http://delivery:8084/health'
  echo "--- gateway (host) ---"
  echo "command: curl -sS -i http://127.0.0.1:18081/gateway/health"
  set +e
  curl -sS -i --max-time 10 http://127.0.0.1:18081/gateway/health
  rc=$?
  set -e
  echo
  echo "EXIT=$rc"
} > "$EVID/probes-9-services.txt" 2>&1

# H5 首页与 /healthz、字节、sha256、与产物比对
log "H5 首页采集与比对"
{
  echo "=== $(date -Is) H5 ==="
  echo "command: curl -sS -D h5-index.headers.txt -o h5-index.downloaded.html -w 'http_code=%{http_code} size_download=%{size_download} time_total=%{time_total}' http://127.0.0.1:15173/"
  set +e
  curl -sS --max-time 30 -D "$EVID/h5-index.headers.txt" -o "$EVID/h5-index.downloaded.html" -w 'http_code=%{http_code} size_download=%{size_download} time_total=%{time_total}\n' http://127.0.0.1:15173/
  rc=$?
  set -e
  echo "CURL_EXIT=$rc"
  echo "--- headers ---"
  cat "$EVID/h5-index.headers.txt"
  echo "--- /healthz ---"
  set +e
  curl -sS -i --max-time 10 http://127.0.0.1:15173/healthz
  rc=$?
  set -e
  echo
  echo "CURL_EXIT=$rc"
} > "$EVID/h5-http.txt" 2>&1
python - "$EVID" <<'PY'
import hashlib, pathlib, sys
d = pathlib.Path(sys.argv[1])
dl = d/"h5-index.downloaded.html"
art = pathlib.Path("成果/06-启动包/h5/index.html")
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
out = [f"downloaded_bytes={dl.stat().st_size}", f"downloaded_sha256={sha(dl)}", f"artifact={art}", f"artifact_bytes={art.stat().st_size}", f"artifact_sha256={sha(art)}", f"cmp_identical={dl.read_bytes() == art.read_bytes()}"]
(d/"h5-sha256-compare.txt").write_text("\n".join(out) + "\n", encoding="utf-8", newline="\n")
print("\n".join(out))
PY

# stats、宿主保持情况
docker stats --no-stream $(for s in mysql redis acc cred prod profile aicore assist trade delivery gateway h5; do cid "$s"; done) > "$EVID/docker-stats.txt" 2>&1 || true
{
  echo "=== $(date -Is) host while up ==="
  netstat -ano | grep -E ':(8081|5173|18081|15173)\s' || true
  echo "--- host 5173 status ---"
  curl -sS -o /dev/null -w 'http_code=%{http_code}\n' --max-time 10 http://127.0.0.1:5173/ || true
} > "$EVID/host-while-up.txt" 2>&1

# 明确 down 并验证宿主回归
log "down 后验证"
set +e
dc down > "$EVID/down.txt" 2>&1
rc=$?
set -e
echo "DOWN_EXIT=$rc" >> "$EVID/down.txt"
CLEANED=1
cat "$EVID/down.txt"
for i in $(seq 1 30); do
  if ! netstat -ano | grep -qE ':(18081|15173)\s+.*LISTENING'; then break; fi
  sleep 1
done
{
  echo "=== $(date -Is) host after down ==="
  echo "--- docker compose ps -a ---"
  dc ps -a 2>&1 || true
  echo "--- remaining project containers (docker ps -a grep) ---"
  docker ps -a --format '{{.Names}}\t{{.Status}}' | grep '^minsheng-handover-' || echo '(none)'
  echo "--- host listeners 8081/5173/18081/15173 ---"
  netstat -ano | grep -E ':(8081|5173|18081|15173)\s' || true
  echo "--- host 18081/15173 expected closed ---"
  for p in 18081 15173; do
    if netstat -ano | grep -qE ":${p}\s+.*LISTENING"; then echo "port $p STILL LISTENING"; else echo "port $p closed"; fi
  done
  echo "--- host 5173 still serving ---"
  curl -sS -o /dev/null -w 'http_code=%{http_code}\n' --max-time 10 http://127.0.0.1:5173/ || true
  echo "--- host 8081 pid ---"
  netstat -ano | grep -E ':8081\s+.*LISTENING' || true
  echo "--- retained images ---"
  docker images --format '{{.Repository}}:{{.Tag}}\t{{.Size}}' | grep '^msz/' || true
  echo "--- retained volumes ---"
  docker volume ls --filter name=minsheng-handover --format '{{.Name}}'
} > "$EVID/host-after-down.txt" 2>&1

log "8.3a 实测流程完成（仅 8.3a；8.3 整体不由本脚本判定）"
