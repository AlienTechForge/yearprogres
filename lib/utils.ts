import { DateTime } from "luxon";

const TIME_LEFT_UNITS = ["months", "days", "hours", "minutes", "seconds"] as const;

// 首頁與自訂頁、伺服器與瀏覽器共用的唯一算法：經過毫秒占整段毫秒的比例（0–100，未取整）
export function calculateProgressPercent(startMs: number, endMs: number, nowMs: number) {
  if (endMs <= startMs) {
    return nowMs >= endMs ? 100 : 0;
  }

  // 先乘後除，避免剛好整數百分比時因浮點誤差少 1
  const percent = ((nowMs - startMs) * 100) / (endMs - startMs);

  return Math.min(100, Math.max(0, percent));
}

export function getYearProgress(nowMs: number, timeZone: string) {
  const now = DateTime.fromMillis(nowMs, { zone: timeZone });
  const start = now.startOf("year");
  const end = start.plus({ years: 1 });

  return {
    year: now.year,
    percent: Math.floor(
      calculateProgressPercent(start.toMillis(), end.toMillis(), nowMs)
    ),
    secondsLeft: Math.floor((end.toMillis() - nowMs) / 1000),
    timeLeft: end.diff(now, [...TIME_LEFT_UNITS]),
  };
}

export function getCustomProgress(
  startTimeStr: string,
  endTimeStr: string,
  nowMs: number,
  timeZone: string
) {
  const start = DateTime.fromISO(startTimeStr, { zone: timeZone });
  const end = DateTime.fromISO(endTimeStr, { zone: timeZone });
  // 結束後停在結束時間，剩餘時間不會變成負數
  const now = DateTime.fromMillis(nowMs, { zone: timeZone });
  const countdownFrom = now < end ? now : end;

  return {
    percent: calculateProgressPercent(start.toMillis(), end.toMillis(), nowMs),
    // 無條件進位：真正到結束時間才會是 0（完成）
    secondsLeft: Math.ceil((end.toMillis() - countdownFrom.toMillis()) / 1000),
    timeLeft: end.diff(countdownFrom, [...TIME_LEFT_UNITS]),
  };
}
