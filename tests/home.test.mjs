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

test("跨年後 10 分鐘內首頁顯示新年快樂，之後回到新一年的進度條", async (t) => {
  const newYear = Date.parse("2027-01-01T00:00:00+08:00");
  const homeAt = async (nowMs) => {
    const base = await startApp(t, {
      NODE_OPTIONS: `--import=${new URL("./fixed-clock.mjs", import.meta.url).href}`,
      TEST_NOW_MS: String(nowMs),
      DB_PASSWORD: "test-placeholder",
    });

    return (await fetch(base)).text();
  };

  // 跨年後 30 秒才載入（或背景分頁這時才更新）也看得到
  const celebrating = await homeAt(newYear + 30_000);
  assert.match(celebrating, /<h1[^>]*>新年快樂!<\/h1>/);

  const afterwards = await homeAt(newYear + 10 * 60_000);
  assert.doesNotMatch(afterwards, /新年快樂/);
  assert.match(afterwards, /<h1[^>]*>2027<\/h1>/);
  assert.match(afterwards, /<h2[^>]*>0%<\/h2>/);
});
