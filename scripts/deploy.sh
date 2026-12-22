#!/usr/bin/env bash
# 換上新映像；應用層健康檢查沒過就換回原本的映像。由 ci-cd.yml 的 deploy job 呼叫。
# 用法：deploy.sh <新映像>
set -euo pipefail

new_image="$1"
timeout="${HEALTH_TIMEOUT_SECONDS:-120}"
interval="${HEALTH_INTERVAL_SECONDS:-2}"

start_container() {
  docker run -d \
    --name "${CONTAINER_NAME}" \
    --restart=unless-stopped \
    --network "${DOCKER_NETWORK}" \
    -p "${HOST_PORT}:3000" \
    -e NODE_ENV=production \
    -e NEXT_PUBLIC_URL="${NEXT_PUBLIC_URL}" \
    -e DB_HOST=mysql \
    -e DB_PORT=3306 \
    -e DB_USER="${DB_USER}" \
    -e DB_PASSWORD="${DB_PASSWORD}" \
    -e DB_NAME="${DB_NAME}" \
    -e DB_SSL_CA="${DB_SSL_CA:-}" \
    "$1"
}

# 看 Dockerfile 的 HEALTHCHECK（實際請求 /api/health）結果，不是只看容器有沒有在跑
wait_healthy() {
  local deadline=$((SECONDS + timeout)) state
  while :; do
    state="$(docker inspect -f '{{.State.Status}} {{.RestartCount}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "${CONTAINER_NAME}")" || return 1
    case "${state}" in
      "running 0 healthy") return 0 ;;
      "running 0 starting" | "created 0 "*) ;;
      *) echo "容器狀態異常：${state}"; return 1 ;;
    esac
    if [ "${SECONDS}" -ge "${deadline}" ]; then
      echo "等待健康檢查逾時（${timeout} 秒）：${state}"
      return 1
    fi
    sleep "${interval}"
  done
}

# 標籤會移動，所以記映像 ID。查詢失敗時 set -e 會在動到舊容器之前就中止。
previous_image=""
container_id="$(docker ps -aq --filter "name=^/${CONTAINER_NAME}$")"
if [ -n "${container_id}" ]; then
  previous_image="$(docker inspect -f '{{.Image}}' "${CONTAINER_NAME}")"
fi
echo "現行映像：${previous_image:-（無）}"

docker stop "${CONTAINER_NAME}" 2>/dev/null || true
docker rm "${CONTAINER_NAME}" 2>/dev/null || true

if start_container "${new_image}" && wait_healthy; then
  echo "部署成功：${new_image}"
  exit 0
fi

echo "::error::新版本未通過健康檢查：${new_image}"
docker logs --tail=200 "${CONTAINER_NAME}" || true
docker rm -f "${CONTAINER_NAME}" || true

if [ -z "${previous_image}" ]; then
  echo "::error::沒有前一版可以回復，服務目前停止"
  exit 1
fi

if start_container "${previous_image}" && wait_healthy; then
  echo "::warning::已回復到原映像 ${previous_image}"
else
  echo "::error::回復失敗，服務可能停止：${previous_image}"
fi
exit 1
