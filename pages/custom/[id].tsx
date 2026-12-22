import { GetServerSideProps, NextPage } from "next";
import Link from "next/link";
import { DateTime } from "luxon";
import { useEffect, useRef, useState } from "react";
import { showFireworks } from "../../lib/fireworks/showFireworks";
import Head from "next/head";
import { generateNextSeo } from "next-seo/pages";
import Icon from "@mdi/react";
import { mdiInstagram, mdiGithub } from "@mdi/js";
import { getCustomProgressBar } from "../../lib/db";
import { normalizeTimeZone, readUtcDateTime } from "../../lib/customProgressTime";
import { isValidCustomProgressId } from "../../lib/security";
import { getCustomProgress } from "../../lib/utils";

const TIMER_INTERVAL_MS = 1000; // 1s
const IS_CLOSE_THRESHOLD = 10; // 調整為只在最後10秒顯示倒數

interface Props {
  nowMs: number;
  progressName: string;
  id: string;
  timeZone: string;
  startTimeStr: string;
  endTimeStr: string;
  error?: string;
}

const CustomProgress: NextPage<Props> = ({
  nowMs: serverNowMs,
  progressName,
  id,
  timeZone,
  startTimeStr,
  error,
  endTimeStr,
}) => {
  const [nowMs, setNowMs] = useState(serverNowMs);
  const {
    percent: progressPercent,
    secondsLeft: currentTimeLeftInSeconds,
    timeLeft: timeLeftDuration,
  } = getCustomProgress(startTimeStr, endTimeStr, nowMs, timeZone);
  const progressPercentLabel = formatProgressPercent(progressPercent);
  const startTimeDisplay = formatDateTimeInZone(startTimeStr, timeZone);
  const endTimeDisplay = formatDateTimeInZone(endTimeStr, timeZone);
  // 倒計時結束時顯示完成了！
  const messageToDisplay = currentTimeLeftInSeconds <= 0 ? "完成了！" : currentTimeLeftInSeconds;
  // 只在最後10秒內觸發特殊顯示
  const isCloseToEnd = currentTimeLeftInSeconds > 0 && currentTimeLeftInSeconds <= IS_CLOSE_THRESHOLD;

  useEffect(() => {
    const endMs = Date.parse(endTimeStr);
    const updateNow = () => {
      const now = Date.now();
      setNowMs(now);

      // 已結束就不必再更新
      if (now >= endMs) {
        clearInterval(intervalId);
      }
    };
    const intervalId = setInterval(updateNow, TIMER_INTERVAL_MS);

    updateNow();

    return () => clearInterval(intervalId);
  }, [endTimeStr]);

  // 追蹤是否已顯示煙火
  // 用 ref 記錄，避免在 effect 內同步 setState（react-hooks/set-state-in-effect）
  const fireworksShownRef = useRef(false);
  
  useEffect(() => {
    // 在倒數結束時顯示煙火，且只顯示一次
    if (currentTimeLeftInSeconds <= 0 && !fireworksShownRef.current) {
      fireworksShownRef.current = true;
      showFireworks();
    }
  }, [currentTimeLeftInSeconds]);

  // 如果有錯誤，顯示錯誤訊息
  if (error) {
    return (
      <div className="h-screen w-screen flex items-center justify-center">
        <div className="text-center p-8 max-w-md">
          <h1 className="text-2xl font-bold mb-4">找不到進度條</h1>
          <p className="mb-6">{error}</p>
          <Link href="/" className="underline">返回年進度條</Link>
        </div>
      </div>
    );
  }

  const url = `${process.env.NEXT_PUBLIC_URL || 'https://yearprogres.azndev.com'}/custom/${id}`;
  const siteName = "自訂進度條";
  const title = `${progressName}`;
  const description = `${progressPercentLabel}%`;

  return (
    <div>
      <Head>
        {generateNextSeo({
          title,
          description,
          canonical: url,
          openGraph: {
            url,
            title,
            description,
            images: [
              { 
                url: `${process.env.NEXT_PUBLIC_URL || 'https://yearprogres.azndev.com'}/api/og?title=${encodeURIComponent(progressName)}&percentPassed=${progressPercentLabel}`,
                width: 1200, 
                height: 630, 
                alt: title 
              }
            ],
            site_name: siteName,
          },
          twitter: {
            handle: "@r6alien",
            cardType: "summary_large_image",
          },
        })}
      </Head>

      <main className="h-screen w-screen flex">
        {isCloseToEnd ? (
          <section className="m-auto flex items-center justify-center w-full p-4">
            <h1 className="font-black text-8xl text-center">
              {messageToDisplay}
            </h1>
          </section>
        ) : (
          <section className="m-auto flex flex-col items-center gap-8 w-full h-full max-w-2xl p-4 min-h-0">
            <h1 className="mt-auto font-black text-6xl wrap-break-word text-center">{progressName}</h1>
            <div className="h-8 w-full border shrink-0">
              <div
                className="bg-gray-300 h-full"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <h2 className="font-extrabold text-4xl">{`${progressPercentLabel}%`}</h2>
            <div className="text-center text-sm leading-6 text-gray-600">
              <div>開始：{startTimeDisplay}</div>
              <div>結束：{endTimeDisplay}</div>
              <div>時區：{timeZone}</div>
            </div>
            <div className="mt-auto font-mono min-h-[40px] text-base sm:text-lg text-center">
              {timeLeftDuration && (
                <span>
                  {currentTimeLeftInSeconds <= 0 ? (
                    <span className="text-green-600 font-bold">已完成</span>
                  ) : (
                    <>
                      剩下&nbsp;
                      {timeLeftDuration.months > 0 &&
                        `${timeLeftDuration.months} 個月, `}
                      {timeLeftDuration.days > 0 &&
                        `${timeLeftDuration.days} 天, `}
                      {timeLeftDuration.hours} 小時, {timeLeftDuration.minutes}{" "}
                      分鐘, {Math.floor(timeLeftDuration.seconds)} 秒鐘
                    </>
                  )}
                </span>
              )}
            </div>
            <div className="text-sm inline-flex gap-4 items-center justify-center p-4">
              <a href="https://www.instagram.com/r6alien">
                <Icon
                  path={mdiInstagram}
                  title="關注我的Instagram"
                  size={0.8}
                />
              </a>
              <a href="https://github.com/Alien7666">
                <Icon
                  path={mdiGithub}
                  title="關注我的GitHub"
                  size={0.8}
                />
              </a>
            </div>

            <div>
              <Link href="/" className="underline text-sm">返回年進度條</Link>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};

function formatProgressPercent(percent: number) {
  if (!Number.isFinite(percent) || percent <= 0) {
    return "0";
  }

  if (percent >= 100) {
    return "100";
  }

  if (percent < 1) {
    return percent.toFixed(2);
  }

  if (percent < 10) {
    return percent.toFixed(1);
  }

  return Math.floor(percent).toString();
}

function formatDateTimeInZone(value: string, timeZone: string) {
  const dateTime = DateTime.fromISO(value, { zone: "utc" }).setZone(timeZone);

  if (!dateTime.isValid) {
    return "";
  }

  return dateTime.toFormat("yyyy-MM-dd HH:mm:ss");
}

export const getServerSideProps: GetServerSideProps<Props> = async ({
  params,
}) => {
  try {
    const id = params?.id as string;

    if (!isValidCustomProgressId(id)) {
      return {
        props: {
          nowMs: 0,
          progressName: "",
          id: "",
          timeZone: normalizeTimeZone(undefined),
          startTimeStr: "",
          endTimeStr: "",
          error: "無效的進度條 ID",
        },
      };
    }

    // 從資料庫獲取自訂進度條資訊
    const result = await getCustomProgressBar(id);

    if (!result.success) {
      return {
        props: {
          nowMs: 0,
          progressName: "",
          id: id,
          timeZone: normalizeTimeZone(undefined),
          startTimeStr: "",
          endTimeStr: "",
          error: "找不到指定的進度條",
        },
      };
    }

    const data = result.data as any;
    const timeZone = normalizeTimeZone(data.time_zone);
    const startTime = readUtcDateTime(data.start_time);
    const endTime = readUtcDateTime(data.end_time);

    if (!startTime.isValid || !endTime.isValid) {
      return {
        props: {
          nowMs: 0,
          progressName: "",
          id: id,
          timeZone,
          startTimeStr: "",
          endTimeStr: "",
          error: "進度條時間資料無效",
        },
      };
    }

    return {
      props: {
        nowMs: Date.now(),
        progressName: data.name,
        id: id,
        timeZone,
        startTimeStr: startTime.toUTC().toISO() || "",
        endTimeStr: endTime.toUTC().toISO() || "",
      },
    };
  } catch (error) {
    console.error("獲取自訂進度條時發生錯誤:", error);
    return {
      props: {
        nowMs: 0,
        progressName: "",
        id: params?.id as string || "",
        timeZone: normalizeTimeZone(undefined),
        startTimeStr: "",
        endTimeStr: "",
        error: "獲取進度條資訊時發生錯誤",
      },
    };
  }
};

export default CustomProgress;
