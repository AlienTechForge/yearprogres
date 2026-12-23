import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeTimeZone } from "../lib/customProgressTime.ts";
import { calculateProgressPercent, getCustomProgress, getYearProgress } from "../lib/utils.ts";

const TAIPEI = "Asia/Taipei";
const DAY_MS = 86_400_000;
const at = (iso) => Date.parse(iso);

test("平年：2026-03-01 是 16%，不是用 30 天月份換算出的 17%", () => {
  assert.equal(getYearProgress(at("2026-03-01T00:00:00Z"), "UTC").percent, 16);
  assert.equal(getYearProgress(at("2026-03-01T00:00:00+08:00"), TAIPEI).percent, 16);
});

test("閏年以 366 天計算", () => {
  // 第 183 天結束剛好過半；平年同一時刻已超過一半
  assert.equal(getYearProgress(at("2028-07-02T00:00:00Z"), "UTC").percent, 50);
  assert.equal(getYearProgress(at("2028-07-01T23:59:59Z"), "UTC").percent, 49);
  assert.equal(getYearProgress(at("2028-12-31T00:00:00Z"), "UTC").percent, 99);
});

test("平年與閏年剛好整數百分比時不會少 1", () => {
  for (const [year, days] of [[2026, 365], [2028, 366]]) {
    const start = Date.UTC(year, 0, 1);
    for (let percent = 0; percent < 100; percent += 1) {
      const boundary = start + (days * DAY_MS * percent) / 100;
      assert.equal(getYearProgress(boundary, "UTC").percent, percent);
      if (percent > 0) {
        assert.equal(getYearProgress(boundary - 1, "UTC").percent, percent - 1);
      }
    }
  }
});

test("跨年：台北已是新年時 UTC 仍在舊年", () => {
  const now = at("2027-01-01T00:00:00+08:00");
  const taipei = getYearProgress(now, TAIPEI);
  const utc = getYearProgress(now, "UTC");

  assert.deepEqual([taipei.year, taipei.percent, taipei.secondsLeft], [2027, 0, 365 * 86_400]);
  assert.deepEqual([utc.year, utc.percent, utc.secondsLeft], [2026, 99, 8 * 3600]);

  // 最後一秒顯示新年快樂（secondsLeft 為 0）
  assert.equal(getYearProgress(now - 500, TAIPEI).secondsLeft, 0);
  assert.equal(getYearProgress(now - 1000, TAIPEI).secondsLeft, 1);
});

test("自訂區間：比例依實際經過時間，與顯示時區無關", () => {
  const start = "2026-12-01T00:00:00.000Z";
  const end = "2027-03-11T00:00:00.000Z"; // 共 100 天，跨年且跨大小月

  for (const zone of ["UTC", TAIPEI]) {
    for (const days of [0, 25, 31, 62, 99]) {
      const result = getCustomProgress(start, end, at(start) + days * DAY_MS, zone);
      assert.equal(result.percent, days);
      assert.equal(result.secondsLeft, (100 - days) * 86_400);
    }
  }
});

test("自訂區間：開始前為 0，結束前一刻未完成，結束後固定 100", () => {
  const start = "2028-02-28T00:00:00.000Z";
  const end = "2028-03-01T00:00:00.000Z"; // 含 2/29
  const run = (now) => getCustomProgress(start, end, now, TAIPEI);

  assert.equal(run(at(start) - DAY_MS).percent, 0);
  assert.equal(run(at("2028-02-29T00:00:00Z")).percent, 50);

  const almost = run(at(end) - 1);
  assert.ok(almost.percent < 100 && almost.secondsLeft === 1);

  const after = run(at(end) + DAY_MS);
  assert.deepEqual([after.percent, after.secondsLeft, after.timeLeft.toMillis()], [100, 0, 0]);
});

test("區間長度為 0 或顛倒時不會產生 NaN", () => {
  assert.equal(calculateProgressPercent(10, 10, 9), 0);
  assert.equal(calculateProgressPercent(10, 10, 10), 100);
  assert.equal(calculateProgressPercent(10, 5, 20), 100);
});

test("跨年慶祝：從舊年最後一秒到新年開始後 10 分鐘內都算，不是只有一秒", () => {
  const newYear = at("2027-01-01T00:00:00+08:00");
  const isNewYear = (now, zone = TAIPEI) => getYearProgress(now, zone).isNewYear;

  assert.equal(isNewYear(newYear - 1000), false);
  assert.equal(isNewYear(newYear - 999), true);
  assert.equal(isNewYear(newYear), true);
  // 分頁在背景被延後更新，幾分鐘後才醒來
  assert.equal(isNewYear(newYear + 5 * 60_000), true);
  assert.equal(isNewYear(newYear + 10 * 60_000 - 1), true);
  assert.equal(isNewYear(newYear + 10 * 60_000), false);
  // 依訪客自己的時區：台北跨年時 UTC 還沒到
  assert.equal(isNewYear(newYear, "UTC"), false);
  assert.equal(isNewYear(at("2026-07-01T00:00:00+08:00")), false);
});

test("無法辨識的時區改用預設時區，年進度不會是 NaN", () => {
  // 瀏覽器偵測不到系統時區時會回報 Etc/Unknown，Intl 不接受這個值
  for (const zone of ["Etc/Unknown", "Invalid/Zone", "", undefined, "x".repeat(65)]) {
    assert.equal(normalizeTimeZone(zone), TAIPEI);
  }
  assert.equal(normalizeTimeZone("America/New_York"), "America/New_York");

  const now = at("2026-07-01T00:00:00Z");
  assert.ok(Number.isNaN(getYearProgress(now, "Etc/Unknown").percent));
  assert.equal(getYearProgress(now, normalizeTimeZone("Etc/Unknown")).percent, 49);
});
