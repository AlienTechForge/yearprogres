import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import mysql from "mysql2/promise";

// lib/db.ts 的相對匯入沒有副檔名，Next 會自己補，Node 不會
registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier === "./customProgressTime" ? `${specifier}.ts` : specifier, context),
});

test("首頁不再初始化資料庫後，第一次建立自訂進度仍會先建表再寫入", async () => {
  const statements = [];
  let tableExists = false;
  const run = async (sql) => {
    statements.push(sql.trim().split(/\s+/, 2).join(" "));
    if (sql.includes("CREATE TABLE IF NOT EXISTS custom_progress_bars")) tableExists = true;
    if (sql.includes("INSERT INTO") && !tableExists) throw new Error("ER_NO_SUCH_TABLE");
    return [[{ count: 1 }]];
  };
  mysql.createPool = () => ({ query: run, execute: run });
  process.env.DB_PASSWORD = "test-placeholder";

  const { createCustomProgressBar } = await import("../lib/db.ts");
  const create = () =>
    createCustomProgressBar("測試", new Date(0), new Date(1000), "Asia/Taipei", "127.0.0.1");

  assert.equal((await create()).success, true);
  assert.deepEqual(statements, ["CREATE TABLE", "SELECT COUNT(*)", "INSERT INTO"]);

  assert.equal((await create()).success, true);
  assert.equal(statements.filter((s) => s === "CREATE TABLE").length, 1);
});
