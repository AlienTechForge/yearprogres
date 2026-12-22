// 需要先 npm run build
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import { getYearProgress } from "../lib/utils.ts";
import { startApp } from "./start-app.mjs";

test("資料庫沒有回應時，首頁仍立即回應且百分比正確", async (t) => {
  // 接受連線但永遠不回應，等同資料庫卡住
  const sockets = [];
  const database = createServer((socket) => sockets.push(socket)).listen(0, "127.0.0.1");
  await once(database, "listening");
  t.after(() => {
    sockets.forEach((socket) => socket.destroy());
    database.close();
  });

  const base = await startApp(t, {
    DB_HOST: "127.0.0.1",
    DB_PORT: String(database.address().port),
    DB_PASSWORD: "test-placeholder",
  });

  const before = getYearProgress(Date.now(), "Asia/Taipei").percent;
  const response = await fetch(base, { signal: AbortSignal.timeout(5000) });
  const html = await response.text();
  const after = getYearProgress(Date.now(), "Asia/Taipei").percent;

  assert.equal(response.status, 200);
  assert.equal(sockets.length, 0, "首頁不應該連資料庫");
  const shown = Number(html.match(/<h2[^>]*>(\d+)%<\/h2>/)?.[1]);
  assert.ok(shown === before || shown === after, `首畫面顯示 ${shown}%`);
});
