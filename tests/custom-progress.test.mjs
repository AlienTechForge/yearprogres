// 需要先 npm run build，以及一個真的 MySQL（CI 用 mysql:8.4 服務容器）。
// 本機：TEST_DB_PORT=3306 TEST_DB_USER=… TEST_DB_PASSWORD=… TEST_DB_NAME=… npm test
import assert from "node:assert/strict";
import { test } from "node:test";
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

  const created = await fetch(`${base}/api/custom-progress/create`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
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
});
