// 需要先 npm run build，以及一個真的 MySQL（CI 用 mysql:8.4 服務容器）。
// 本機：TEST_DB_PORT=3306 TEST_DB_USER=… TEST_DB_PASSWORD=… TEST_DB_NAME=… npm test
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import mysql from "mysql2/promise";
import { startApp } from "./start-app.mjs";

const { TEST_DB_HOST = "127.0.0.1", TEST_DB_PORT, TEST_DB_USER, TEST_DB_PASSWORD, TEST_DB_NAME } = process.env;
// CI 一定要跑，少了設定就讓它失敗，不要悄悄略過
const skip = !TEST_DB_PORT && !process.env.CI && "未設定 TEST_DB_PORT，略過需要 MySQL 的測試";
const origin = process.env.NEXT_PUBLIC_URL || "https://yearprogres.azndev.com";

test("真的 MySQL：建立自訂進度後讀得回來，不存在的 ID 回 404", { skip }, async (t) => {
  const base = await startApp(t, {
    DB_HOST: TEST_DB_HOST,
    DB_PORT: TEST_DB_PORT,
    DB_USER: TEST_DB_USER,
    DB_PASSWORD: TEST_DB_PASSWORD,
    DB_NAME: TEST_DB_NAME,
  });

  // 伺服器剛啟動時沒有這個帳號的登入快取，第一次連線一定走完整驗證
  const missing = await fetch(`${base}/api/custom-progress/zzzzQQ0000`);
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { success: false, error: "找不到進度條" });

  // 不存在的自訂頁是 404，不是帶著「找不到」字樣的 200
  for (const path of ["/zzzzQQ00", "/custom/zzzzQQ00"]) {
    const missingPage = await fetch(`${base}${path}`);
    assert.equal(missingPage.status, 404, path);
    assert.match(await missingPage.text(), /找不到指定的進度條/);
  }

  const created = await fetch(`${base}/api/custom-progress/create`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, "cf-connecting-ip": "203.0.113.9" },
    body: JSON.stringify({ name: "測試進度", endTime: "2099-01-01T00:00:00", timeZone: "Asia/Taipei" }),
  });
  assert.equal(created.status, 201);
  const { id } = await created.json();

  const found = await fetch(`${base}/api/custom-progress/${id}`);
  assert.equal(found.status, 200);
  assert.equal((await found.json()).data.name, "測試進度");

  const page = await fetch(`${base}/${id}`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /測試進度/);

  // 新建立的資料不記錄建立者 IP
  const db = await mysql.createConnection({
    host: TEST_DB_HOST,
    port: Number(TEST_DB_PORT),
    user: TEST_DB_USER,
    password: TEST_DB_PASSWORD,
    database: TEST_DB_NAME,
    ssl: { rejectUnauthorized: false },
  });
  t.after(() => db.end());
  const [rows] = await db.execute("SELECT created_by_ip FROM custom_progress_bars WHERE id = ?", [id]);
  assert.deepEqual(rows, [{ created_by_ip: null }]);
});

test("資料庫連不上：自訂頁與 API 回 503 並請使用者稍後再試，不說成找不到", async (t) => {
  // 先佔一個埠再關掉，連過去會立刻被拒絕
  const closed = createServer().listen(0, "127.0.0.1");
  await once(closed, "listening");
  const { port } = closed.address();
  closed.close();

  const base = await startApp(t, {
    DB_HOST: "127.0.0.1",
    DB_PORT: String(port),
    DB_PASSWORD: "test-placeholder",
  });

  for (const path of ["/abcdEFGH", "/custom/abcdEFGH"]) {
    const page = await fetch(`${base}${path}`);
    const html = await page.text();
    assert.equal(page.status, 503, path);
    assert.match(html, /暫時無法讀取進度條/);
    assert.doesNotMatch(html, /找不到/);
  }

  const api = await fetch(`${base}/api/custom-progress/abcdEFGH`);
  assert.equal(api.status, 503);

  const created = await fetch(`${base}/api/custom-progress/create`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ name: "測試進度", endTime: "2099-01-01T00:00:00", timeZone: "Asia/Taipei" }),
  });
  assert.equal(created.status, 503);
});

test("代碼格式不對的網址是 404，不需要查資料庫", async (t) => {
  const base = await startApp(t, { DB_PASSWORD: "test-placeholder" });

  for (const path of ["/no-such-page", "/custom/no-such-page"]) {
    const page = await fetch(`${base}${path}`);
    assert.equal(page.status, 404, path);
    assert.match(await page.text(), /找不到進度條/);
  }
});
