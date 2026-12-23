/*
 * 阿里云智能语音交互（NLS）短文本语音合成。
 *
 * 关键点：
 *   - 先用 AccessKey 调 CreateToken 拿 NLS Token，内存缓存、提前 5 分钟刷新；
 *   - 每个请求最多 300 字符，整篇按标点分块，块间 120ms 静音；
 *   - enable_subtitle=true 时，MetaInfo 事件返回字级 subtitles；
 *   - 多个 MetaInfo 可能重复，统一交给 text.ts 的 mergeSubtitles/alignSubtitles 处理。
 */

import RPCClient from "@alicloud/pop-core";
import { SpeechSynthesizer } from "alibabacloud-nls";
import {
    CHUNK_GAP_MS,
    TTS_CHUNK_CHARS,
    TtsError,
} from "./types";
import {
    alignSubtitles,
    sanitizeTtsText,
    splitText,
    type CharTime,
    type Subtitle,
} from "./text";
import { buildSsml } from "./pinyin";
import { concatWav, ensureWav, parseWav, wavDurationMs } from "./wav";

type CreateTokenResponse = {
    Token?: {
        Id?: string;
        ExpireTime?: number;
    };
};

type AliyunSubtitle = {
    text?: string;
    begin_time?: number;
    end_time?: number;
    begin_index?: number;
    end_index?: number;
};

type MetaInfoMessage = {
    payload?: {
        subtitles?: AliyunSubtitle[];
    };
};

type ChunkResult = {
    audio: Buffer;
    subtitles: Subtitle[];
};

const TOKEN_REFRESH_BEFORE_SECONDS = 300;
const CHUNK_TIMEOUT_MS = 30_000;
const CHUNK_CONCURRENCY = 2;

let cachedToken: { token: string; expireAt: number } | null = null;
let tokenPromise: Promise<string> | null = null;

function getAccessKey(): { id: string; secret: string } {
    const id = process.env.ALIYUN_ACCESS_KEY_ID;
    const secret = process.env.ALIYUN_ACCESS_KEY_SECRET;
    if (!id || !secret) {
        throw new TtsError("unconfigured", "朗读服务未配置：缺少阿里云 AccessKey。");
    }
    return { id, secret };
}

export function getAliyunAppKey(): string {
    const appKey = process.env.NLS_APP_KEY;
    if (!appKey) {
        throw new TtsError("unconfigured", "朗读服务未配置：缺少阿里云 NLS AppKey。");
    }
    return appKey;
}

export function getAliyunGateway(): string {
    return process.env.NLS_GATEWAY_URL || "wss://nls-gateway.cn-shanghai.aliyuncs.com/ws/v1";
}

export function getAliyunVoice(): string {
    return process.env.NLS_TTS_VOICE || "siyue";
}

export function hasAliyunConfig(): boolean {
    return Boolean(
        process.env.ALIYUN_ACCESS_KEY_ID
        && process.env.ALIYUN_ACCESS_KEY_SECRET
        && process.env.NLS_APP_KEY,
    );
}

async function createToken(): Promise<string> {
    const { id, secret } = getAccessKey();
    const client = new RPCClient({
        accessKeyId: id,
        accessKeySecret: secret,
        endpoint: "https://nls-meta.cn-shanghai.aliyuncs.com",
        apiVersion: "2019-02-28",
    });

    try {
        const result = await client.request<CreateTokenResponse>("CreateToken", {}, { method: "POST" });
        const token = result.Token?.Id;
        const expireTime = result.Token?.ExpireTime;
        if (!token || !expireTime) {
            throw new TtsError("tts_failed", "阿里云 Token 获取失败：响应缺少 Token.Id。");
        }
        cachedToken = { token, expireAt: expireTime };
        return token;
    } catch (error) {
        if (error instanceof TtsError) throw error;
        const message = error instanceof Error ? error.message : String(error);
        console.error("[tts] CreateToken failed", message);
        throw new TtsError("tts_failed", "阿里云 Token 获取失败，请检查 AccessKey 是否正确。");
    }
}

/** 获取 NLS Token；force=true 时强制刷新（Token 失效时用） */
export async function getNlsToken(force = false): Promise<string> {
    const now = Date.now() / 1000;
    if (!force && cachedToken && cachedToken.expireAt - TOKEN_REFRESH_BEFORE_SECONDS > now) {
        return cachedToken.token;
    }
    if (tokenPromise) return tokenPromise;
    tokenPromise = createToken().finally(() => {
        tokenPromise = null;
    });
    return tokenPromise;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new TtsError("tts_failed", message)), timeoutMs);
        promise.then(
            (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            (error) => {
                clearTimeout(timer);
                reject(error);
            },
        );
    });
}

function toSubtitle(item: AliyunSubtitle): Subtitle | null {
    if (!item || typeof item.text !== "string" || item.text.length === 0) return null;
    return {
        text: item.text,
        beginTime: typeof item.begin_time === "number" ? item.begin_time : 0,
        endTime: typeof item.end_time === "number" ? item.end_time : 0,
        beginIndex: typeof item.begin_index === "number" ? item.begin_index : undefined,
        endIndex: typeof item.end_index === "number" ? item.end_index : undefined,
    };
}

async function synthesizeChunk(text: string, voice: string, ssmlText?: string): Promise<ChunkResult> {
    const token = await getNlsToken();
    const appkey = getAliyunAppKey();
    const client = new SpeechSynthesizer({
        url: getAliyunGateway(),
        appkey,
        token,
    });

    const audioChunks: Buffer[] = [];
    const subtitles: Subtitle[] = [];

    client.on("data", (data) => {
        if (data && data.length > 0) audioChunks.push(Buffer.from(data));
    });

    client.on("meta", (message) => {
        try {
            const parsed = JSON.parse(message) as MetaInfoMessage;
            const items = parsed.payload?.subtitles ?? [];
            for (const item of items) {
                const subtitle = toSubtitle(item);
                if (subtitle) subtitles.push(subtitle);
            }
        } catch (error) {
            console.error("[tts] invalid MetaInfo", error);
        }
    });

    const params = client.defaultStartParams(voice);
    params.text = ssmlText ?? text;
    params.voice = voice;
    params.format = "wav";
    params.sample_rate = 16000;
    params.enable_subtitle = true;

    try {
        await withTimeout(
            new Promise<void>((resolve, reject) => {
                let settled = false;
                const done = (error?: Error) => {
                    if (settled) return;
                    settled = true;
                    if (error) reject(error);
                    else resolve();
                };

                client.on("failed", (message) => {
                    done(new TtsError("tts_failed", `阿里云合成失败：${message}`));
                });
                // 正常完成时 SDK 先发 completed 再关连接；closed 只作为诊断，不主动判失败，
                // 否则可能在 completed 之前收到 WebSocket close 而误报。
                client.on("closed", () => {
                    console.warn("[tts] Aliyun websocket closed");
                });
                client.start(params, true, 6000).then(
                    () => done(),
                    (error) => done(error instanceof Error ? error : new Error(String(error))),
                );
            }),
            CHUNK_TIMEOUT_MS,
            "阿里云合成超时，请稍后重试。",
        );
    } finally {
        client.shutdown();
    }

    if (audioChunks.length === 0) {
        throw new TtsError("tts_failed", "阿里云没有返回音频数据。");
    }

    // 阿里云 `format: "wav"` 在部分版本返回裸 PCM，统一补成标准 WAV 再交给下游
    const audio = ensureWav(Buffer.concat(audioChunks), {
        sampleRate: 16000,
        channels: 1,
        bitsPerSample: 16,
    });

    return { audio, subtitles };
}

function isTokenError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return /40000001|token|Token/.test(message) && !/超时/.test(message);
}

async function synthesizeChunkWithRetry(text: string, voice: string, ssmlText?: string): Promise<ChunkResult> {
    try {
        return await synthesizeChunk(text, voice, ssmlText);
    } catch (error) {
        if (isTokenError(error)) {
            await getNlsToken(true);
            return synthesizeChunk(text, voice, ssmlText);
        }
        throw error;
    }
}

async function mapLimit<T, R>(
    items: T[],
    limit: number,
    worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
    const results = new Array<R>(items.length);
    let cursor = 0;
    const runners = Array.from(
        { length: Math.max(1, Math.min(limit, items.length)) },
        async () => {
            while (true) {
                const index = cursor;
                cursor += 1;
                if (index >= items.length) return;
                results[index] = await worker(items[index], index);
            }
        },
    );
    await Promise.all(runners);
    return results;
}

/**
 * 合成整篇文本。
 * 返回逐字时间（相对整篇音频的绝对毫秒）；调用方负责把它们映射到 slot。
 */
export async function synthesizeAliyun(
    text: string,
    voice: string,
    pinyinHints?: (string | null)[],
): Promise<{
    wav: Buffer;
    durationMs: number;
    sampleRate: number;
    channels: number;
    bitsPerSample: number;
    times: CharTime[];
}> {
    const sanitized = sanitizeTtsText(text);
    const chunks = splitText(sanitized.text, TTS_CHUNK_CHARS);
    if (chunks.length === 0) {
        throw new TtsError("invalid_range", "没有可朗读的文本。");
    }

    const results = await mapLimit(chunks, CHUNK_CONCURRENCY, async (chunk) => {
        const hints = pinyinHints?.slice(chunk.start, chunk.end);
        const ssml = buildSsml(chunk.text, hints);
        return synthesizeChunkWithRetry(chunk.text, voice, ssml === chunk.text ? undefined : ssml);
    });

    const durations = results.map((result) => wavDurationMs(result.audio));
    const times: CharTime[] = [];
    let offset = 0;

    for (let index = 0; index < results.length; index += 1) {
        const aligned = alignSubtitles(
            chunks[index].text,
            results[index].subtitles,
            offset,
            durations[index],
        );
        times.push(...aligned);
        offset += durations[index] + CHUNK_GAP_MS;
    }

    const merged = concatWav(results.map((result) => result.audio), CHUNK_GAP_MS);

    // 做一次格式检查，避免把异常格式缓存下来
    parseWav(merged.buffer);

    return {
        wav: merged.buffer,
        durationMs: merged.durationMs,
        sampleRate: merged.sampleRate,
        channels: merged.channels,
        bitsPerSample: merged.bitsPerSample,
        times,
    };
}
