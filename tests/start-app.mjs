// 啟動與正式環境相同的 standalone 伺服器（需要先 npm run build），回傳網址
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";

export async function startApp(t, env) {
  const placeholder = createServer().listen(0, "127.0.0.1");
  await once(placeholder, "listening");
  const port = placeholder.address().port;
  placeholder.close();

  const app = spawn(process.execPath, [".next/standalone/server.js"], {
    env: { ...process.env, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(port), ...env },
    stdio: "ignore",
  });
  t.after(() => app.kill());

  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; ; attempt += 1) {
    const ready = await fetch(`${base}/api/health`).then((res) => res.ok, () => false);
    if (ready) return base;
    assert.ok(attempt < 100, "伺服器沒有啟動，請先執行 npm run build");
    await sleep(200);
  }
}
