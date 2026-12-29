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

# Actions 紀錄是公開的，只印彙總；失敗的容器馬上會被移除，所以原文留在主機上（只保留最近一次）。
# 整段在子 shell 執行，出錯也不影響後面的回復。
report_failure_log() (
  export LC_ALL=C
  umask 077
  log=~/.yearprogres/last-failed-deploy.log
  mkdir -p "${log%/*}" && rm -f "${log}" && : >"${log}" || exit 1
  docker logs --tail=200 "${CONTAINER_NAME}" >"${log}" 2>&1 || true

  echo "容器日誌彙總：行數 $(wc -l <"${log}")、錯誤 $(grep -acE '⨯|失敗|錯誤|failed|Error:' "${log}")、警告 $(grep -acE '⚠|[Ww]arning' "${log}")"
  echo "例外類型（次數 名稱）："
  grep -aoE '([A-Z][A-Za-z]*)?(Error|Exception)\b' "${log}" | sort | uniq -c | sort -rn | head -n 20
  echo "原文在部署主機 runner 帳號家目錄的 .yearprogres/last-failed-deploy.log"
)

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
report_failure_log || echo "容器日誌沒有保存成功"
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
