/*
 * 批量 TTS 生成模块（仅离线批量脚本使用）：
 *   - 读取 preview.json 的正文与拼音提示；
 *   - 调用阿里云 NLS 合成整篇 WAV 与逐字时间；
 *   - 写入 data/tts/<version>/<title>.{wav,json}（覆盖该篇旧数据）。
 *
 * 网站运行时不会导入本模块，也不读取阿里云 Key。
 */

import { getAliyunVoice, synthesizeAliyun } from "./aliyun";
import { loadArticleSource, sha256Buffer } from "./article";
import {
    computeAssetKey,
    readStoredAsset,
    readVerifiedArticle,
    writeStoredAsset,
} from "./store";
import { toReadingChars } from "./text";
import { TTS_MAX_CHARS, TtsError, type ArticleAsset } from "./types";

export type SynthesizeReading = (
    text: string,
    voice: string,
    pinyinHints?: (string | null)[],
) => Promise<{
    wav: Buffer;
    durationMs: number;
    sampleRate: number;
    channels: number;
    bitsPerSample: number;
    times: { startMs: number; endMs: number }[];
}>;

export type ArticleAudioState = "ready" | "missing" | "stale";

export type InspectArticleResult = {
    state: ArticleAudioState;
    asset: ArticleAsset | null;
    voice: string;
    textLength: number;
};

function assertLength(version: string, title: string, textLength: number): void {
    if (textLength > TTS_MAX_CHARS) {
        throw new TtsError("too_long", `${version}/${title} 超过 ${TTS_MAX_CHARS} 字，暂不支持整篇朗读。`);
    }
}

function validateSynthesizedTimes(
    times: { startMs: number; endMs: number }[],
    expectedCount: number,
    durationMs: number,
): void {
    if (!Array.isArray(times) || times.length !== expectedCount) {
        throw new TtsError(
            "tts_failed",
            `朗读时间数据数量不一致：需要 ${expectedCount} 个，实际 ${Array.isArray(times) ? times.length : "无"} 个。`,
        );
    }
    if (!Number.isFinite(durationMs) || durationMs <= 0) {
        throw new TtsError("tts_failed", "朗读音频时长无效。");
    }

    let previousStart = -Infinity;
    for (let index = 0; index < times.length; index += 1) {
        const time = times[index];
        if (!time || !Number.isFinite(time.startMs) || !Number.isFinite(time.endMs)) {
            throw new TtsError("tts_failed", `第 ${index + 1} 个字的朗读时间无效。`);
        }
        if (time.startMs < 0 || time.endMs < time.startMs) {
            throw new TtsError("tts_failed", `第 ${index + 1} 个字的朗读时间范围无效。`);
        }
        if (time.startMs < previousStart) {
            throw new TtsError("tts_failed", `第 ${index + 1} 个字的朗读时间未保持递增。`);
        }
        if (time.endMs > durationMs + 1) {
            throw new TtsError("tts_failed", `第 ${index + 1} 个字的朗读时间超出音频时长。`);
        }
        previousStart = time.startMs;
    }
}

/** 检查某篇的预生成状态，不调用 TTS */
export async function inspectArticleAsset(input: {
    version: string;
    title: string;
    voice?: string;
}): Promise<InspectArticleResult> {
    const source = await loadArticleSource(input.version, input.title);
    const textLength = Array.from(source.text).length;
    assertLength(input.version, input.title, textLength);

    const voice = input.voice ?? getAliyunVoice();
    const existing = await readStoredAsset(input.version, input.title);
    if (!existing) {
        return { state: "missing", asset: null, voice, textLength };
    }

    const verified = await readVerifiedArticle({
        version: input.version,
        title: input.title,
        textHash: source.textHash,
        hintHash: source.hintHash,
        cells: source.cells,
        provider: "aliyun",
        voice,
    });

    return {
        state: verified ? "ready" : "stale",
        asset: verified?.asset ?? existing,
        voice,
        textLength,
    };
}

export async function generateArticleAsset(input: {
    version: string;
    title: string;
    force?: boolean;
    voice?: string;
    synthesize?: SynthesizeReading;
}): Promise<{ asset: ArticleAsset; audio: Buffer; generated: boolean }> {
    const source = await loadArticleSource(input.version, input.title);
    const textLength = Array.from(source.text).length;
    assertLength(input.version, input.title, textLength);

    const voice = input.voice ?? getAliyunVoice();
    const provider = "aliyun";

    if (!input.force) {
        const verified = await readVerifiedArticle({
            version: input.version,
            title: input.title,
            textHash: source.textHash,
            hintHash: source.hintHash,
            cells: source.cells,
            provider,
            voice,
        });
        if (verified) {
            return { asset: verified.asset, audio: verified.audio, generated: false };
        }
    }

    const synthesize = input.synthesize ?? synthesizeAliyun;
    const synthesized = await synthesize(source.text, voice, source.pinyinHints);
    validateSynthesizedTimes(synthesized.times, source.cells.length, synthesized.durationMs);

    const chars = toReadingChars(source.cells, synthesized.times);
    const audioHash = sha256Buffer(synthesized.wav);
    const key = computeAssetKey({
        provider,
        voice,
        version: input.version,
        title: input.title,
        textHash: source.textHash,
        hintHash: source.hintHash,
        audioHash,
    });

    const asset: ArticleAsset = {
        version: 1,
        key,
        provider,
        voice,
        textHash: source.textHash,
        hintHash: source.hintHash,
        audioHash,
        text: source.text,
        durationMs: Math.round(synthesized.durationMs),
        sampleRate: synthesized.sampleRate,
        channels: synthesized.channels,
        bitsPerSample: synthesized.bitsPerSample,
        chars,
        createdAt: new Date().toISOString(),
    };

    await writeStoredAsset(input.version, input.title, asset, synthesized.wav);
    return { asset, audio: synthesized.wav, generated: true };
}
