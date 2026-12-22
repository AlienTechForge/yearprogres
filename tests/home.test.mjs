// 需要先 npm run build：啟動與正式環境相同的 standalone 伺服器
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { getYearProgress } from "../lib/utils.ts";

async function listen(onConnection) {
  const server = createServer(onConnection).listen(0, "127.0.0.1");
  await once(server, "listening");
  return server;
}

test("資料庫沒有回應時，首頁仍立即回應且百分比正確", async (t) => {
  // 接受連線但永遠不回應，等同資料庫卡住
  const sockets = [];
  const database = await listen((socket) => sockets.push(socket));
  const placeholder = await listen();
  const port = placeholder.address().port;
  placeholder.close();

  const app = spawn(process.execPath, [".next/standalone/server.js"], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      DB_HOST: "127.0.0.1",
      DB_PORT: String(database.address().port),
      DB_PASSWORD: "test-placeholder",
    },
    stdio: "ignore",
  });
  t.after(() => {
    app.kill();
    sockets.forEach((socket) => socket.destroy());
    database.close();
  });

  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; ; attempt += 1) {
    const ready = await fetch(`${base}/api/health`).then((res) => res.ok, () => false);
    if (ready) break;
    assert.ok(attempt < 100, "伺服器沒有啟動，請先執行 npm run build");
    await sleep(200);
  }

  const before = getYearProgress(Date.now(), "Asia/Taipei").percent;
  const response = await fetch(base, { signal: AbortSignal.timeout(5000) });
  const html = await response.text();
  const after = getYearProgress(Date.now(), "Asia/Taipei").percent;

  assert.equal(response.status, 200);
  assert.equal(sockets.length, 0, "首頁不應該連資料庫");
  const shown = Number(html.match(/<h2[^>]*>(\d+)%<\/h2>/)?.[1]);
  assert.ok(shown === before || shown === after, `首畫面顯示 ${shown}%`);
});
