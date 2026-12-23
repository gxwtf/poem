/*
 * 朗读请求的服务端编排：
 *   - 校验参数、按 IP 限流；
 *   - 调用 getReadingSegment 从本地预生成数据取区间（不调用 TTS）；
 *   - 把所有错误收敛成 PrepareReadingResult，交给路由层返回 JSON。
 *
 * 这里不依赖 Next.js 的 Server Action 版本号：客户端的旧页面在部署后
 * 仍能通过稳定的 /api/tts/prepare 路径拿到音频，不会出现「Server Action not found」。
 */

import { getReadingSegment } from "./service";
import {
    TtsError,
    type PrepareReadingErrorCode,
    type PrepareReadingInput,
    type PrepareReadingResult,
} from "./types";

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

function rateLimit(ip: string): void {
    const fallback = process.env.NODE_ENV === "production" ? 30 : 300;
    const limit = Number(process.env.TTS_RATE_LIMIT_PER_HOUR ?? fallback);
    if (!Number.isFinite(limit) || limit <= 0) return;

    const now = Date.now();
    const bucket = buckets.get(ip);
    if (!bucket || bucket.resetAt <= now) {
        buckets.set(ip, { count: 1, resetAt: now + 60 * 60 * 1000 });
        return;
    }
    if (bucket.count >= limit) {
        throw new TtsError("rate_limited", "操作太频繁，请稍后再试。");
    }
    bucket.count += 1;
}

function validate(input: PrepareReadingInput): void {
    if (
        !input
        || typeof input.version !== "string"
        || typeof input.title !== "string"
        || typeof input.startSlot !== "string"
        || typeof input.endSlot !== "string"
        || !input.version
        || !input.title
        || !input.startSlot
        || !input.endSlot
        || input.title.length > 200
    ) {
        throw new TtsError("invalid_range", "朗读参数不完整，请重新选择范围。");
    }
}

export function statusForErrorCode(code: PrepareReadingErrorCode): number {
    switch (code) {
        case "invalid_range":
        case "too_long":
            return 400;
        case "not_found":
        case "no_audio":
            return 404;
        case "rate_limited":
            return 429;
        case "unconfigured":
            return 503;
        case "tts_failed":
            return 502;
        default:
            return 500;
    }
}

export async function prepareReadingRequest(
    input: PrepareReadingInput,
    ip: string,
): Promise<PrepareReadingResult> {
    try {
        rateLimit(ip);
        validate(input);

        const asset = await getReadingSegment(input);
        return { ok: true, asset };
    } catch (error) {
        if (error instanceof TtsError) {
            return { ok: false, code: error.code, message: error.message };
        }
        console.error("[tts] prepareReading failed", error);
        return {
            ok: false,
            code: "unknown",
            message: "朗读音频生成失败，请稍后重试。",
        };
    }
}
