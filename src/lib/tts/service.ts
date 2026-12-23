/*
 * 朗读业务（运行时）：
 *   - 只读取 data/tts 中预生成的整篇音频与清单；
 *   - 不调用任何 TTS 服务，不读取、也不需要任何 TTS API Key；
 *   - 读取时校验正文/拼音 hash、逐字 slot/char、音频内容 hash、WAV 格式与时长；
 *   - 任一校验不通过统一抛出 no_audio：本篇暂无音频。
 */

import { loadArticleSource } from "./article";
import { readVerifiedArticle } from "./store";
import { resolveRange } from "./text";
import {
    SEGMENT_LEAD_MS,
    SEGMENT_TAIL_MS,
    TtsError,
    type ArticleAsset,
    type Cell,
    type PrepareReadingAsset,
    type PrepareReadingInput,
} from "./types";

type AvailableReading = {
    asset: ArticleAsset;
    cells: Cell[];
};

async function loadAvailableReading(version: string, title: string): Promise<AvailableReading> {
    const source = await loadArticleSource(version, title);
    const verified = await readVerifiedArticle({
        version,
        title,
        textHash: source.textHash,
        hintHash: source.hintHash,
        cells: source.cells,
    });

    if (!verified) {
        throw new TtsError("no_audio", "本篇暂无音频");
    }

    return { asset: verified.asset, cells: source.cells };
}

/** 本篇是否有与当前正文/拼音/切分匹配的预生成音频（供朗读模式入口检查） */
export async function hasReadingAudio(version: string, title: string): Promise<boolean> {
    try {
        await loadAvailableReading(version, title);
        return true;
    } catch {
        return false;
    }
}

export async function getReadingSegment(input: PrepareReadingInput): Promise<PrepareReadingAsset> {
    const { asset, cells } = await loadAvailableReading(input.version, input.title);
    const range = resolveRange(cells, input.startSlot, input.endSlot);
    const rangeChars = asset.chars.slice(range.startIndex, range.endIndex + 1);

    if (rangeChars.length === 0) {
        throw new TtsError("invalid_range", "所选范围没有可朗读的正文。");
    }

    const first = rangeChars[0];
    const last = rangeChars[rangeChars.length - 1];
    const startMs = Math.max(0, Math.floor(first.startMs - SEGMENT_LEAD_MS));
    const endMs = Math.min(asset.durationMs, Math.ceil(last.endMs + SEGMENT_TAIL_MS));

    if (endMs <= startMs) {
        throw new TtsError("invalid_range", "所选范围的音频为空，请重新选择。");
    }

    const audioUrl = `/api/tts/audio/${encodeURIComponent(input.version)}/${encodeURIComponent(input.title)}?v=${asset.key}&startMs=${startMs}&endMs=${endMs}`;

    return {
        key: asset.key,
        audioUrl,
        offsetMs: startMs,
        durationMs: endMs - startMs,
        voice: asset.voice,
        chars: rangeChars,
    };
}
