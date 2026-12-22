// 用假的 docker 指令驗證 scripts/deploy.sh，不會碰到真的 docker
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const NEW = "ghcr.io/example/app:new";
const OLD = "sha256:old";

// $FAKE/container 存在代表容器存在，內容是它的映像
const FAKE_DOCKER = `#!/usr/bin/env bash
echo "$*" >> "$FAKE/calls"
image="$(cat "$FAKE/container" 2>/dev/null)"
case "$1" in
  ps) [ "$PS_FAILS" = 1 ] && exit 1; [ -z "$image" ] || echo abc123 ;;
  inspect)
    [ -n "$image" ] || exit 1
    case "$3" in
      "{{.Image}}") echo "$image" ;;
      *) case " $BAD " in *" $image "*) echo "$BAD_STATE" ;; *) echo "running 0 healthy" ;; esac ;;
    esac ;;
  stop) [ -n "$image" ] ;;
  rm) [ -n "$image" ] && rm "$FAKE/container" ;;
  run)
    [ -z "$image" ] || { echo "name conflict" >&2; exit 125; }
    echo "\${@: -1}" > "$FAKE/container"
    case " $RUN_FAILS " in *" \${@: -1} "*) exit 125 ;; esac ;;
  logs) ;;
  *) echo "unexpected docker $1" >&2; exit 99 ;;
esac
`;

function deploy({ running, env = {} }) {
  const dir = mkdtempSync(join(tmpdir(), "deploy-test-"));
  try {
    writeFileSync(join(dir, "docker"), FAKE_DOCKER);
    chmodSync(join(dir, "docker"), 0o755);
    if (running) writeFileSync(join(dir, "container"), running);

    const result = spawnSync("bash", ["scripts/deploy.sh", NEW], {
      encoding: "utf8",
      env: {
        PATH: `${dir}:${process.env.PATH}`,
        FAKE: dir,
        CONTAINER_NAME: "app",
        DOCKER_NETWORK: "net",
        HOST_PORT: "4001",
        NEXT_PUBLIC_URL: "https://example.test",
        DB_USER: "u",
        DB_PASSWORD: "p",
        DB_NAME: "d",
        HEALTH_TIMEOUT_SECONDS: "1",
        HEALTH_INTERVAL_SECONDS: "0.1",
        BAD_STATE: "running 0 unhealthy",
        ...env,
      },
    });
    const container = join(dir, "container");
    return {
      status: result.status,
      output: result.stdout + result.stderr,
      image: existsSync(container) ? readFileSync(container, "utf8").trim() : null,
      calls: readFileSync(join(dir, "calls"), "utf8"),
    };
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test("成功：換成新映像", () => {
  const result = deploy({ running: OLD });
  assert.equal(result.status, 0, result.output);
  assert.equal(result.image, NEW);
});

test("有設定資料庫 CA 憑證時會交給容器", () => {
  const result = deploy({ running: OLD, env: { DB_SSL_CA: "pem-placeholder" } });
  assert.equal(result.status, 0, result.output);
  assert.match(result.calls, /^run .*-e DB_SSL_CA=pem-placeholder /m);
});

for (const [name, env] of [
  ["健康檢查失敗", { BAD: NEW }],
  ["健康檢查一直沒結果", { BAD: NEW, BAD_STATE: "running 0 starting" }],
  ["容器反覆重啟", { BAD: NEW, BAD_STATE: "running 1 healthy" }],
  ["容器啟動後就結束", { BAD: NEW, BAD_STATE: "exited 0 unhealthy" }],
  ["docker run 本身失敗", { RUN_FAILS: NEW }],
]) {
  test(`失敗（${name}）：回到原本的映像 ID，而且部署標示為失敗`, () => {
    const result = deploy({ running: OLD, env });
    assert.equal(result.status, 1, result.output);
    assert.equal(result.image, OLD);
    assert.match(result.output, /已回復到原映像 sha256:old/);
  });
}

test("回復後的舊版也不健康：明確回報回復失敗", () => {
  const result = deploy({ running: OLD, env: { BAD: `${NEW} ${OLD}` } });
  assert.equal(result.status, 1);
  assert.match(result.output, /回復失敗/);
});

test("第一次部署或舊容器不存在：可直接部署", () => {
  const result = deploy({});
  assert.equal(result.status, 0, result.output);
  assert.equal(result.image, NEW);
});

test("舊容器不存在且新版失敗：不亂猜回復對象，明確回報", () => {
  const result = deploy({ env: { BAD: NEW } });
  assert.equal(result.status, 1);
  assert.equal(result.image, null);
  assert.match(result.output, /沒有前一版可以回復/);
  assert.equal(result.calls.match(/^run /gm).length, 1);
});

test("查不到現況（docker 異常）：在動到舊容器前就中止", () => {
  const result = deploy({ running: OLD, env: { PS_FAILS: "1" } });
  assert.notEqual(result.status, 0);
  assert.equal(result.image, OLD);
  assert.doesNotMatch(result.calls, /^(stop|rm|run) /m);
});
