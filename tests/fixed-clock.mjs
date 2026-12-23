// 測試用：以 NODE_OPTIONS=--import 預先載入，把伺服器的「現在」固定在 TEST_NOW_MS
const fixedNowMs = Number(process.env.TEST_NOW_MS);

if (Number.isFinite(fixedNowMs) && fixedNowMs > 0) {
  Date.now = () => fixedNowMs;
}
