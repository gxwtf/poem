/*
 * 朗读数据存储（非缓存）：
 *   data/tts/<version>/<title>.wav   整篇音频
 *   data/tts/<version>/<title>.json  整篇清单（逐字时间、音色、正文/拼音 hash、音频 hash 等）
 *
 * 这些文件由上线前的批量 TTS 脚本生成并随仓库部署；运行时只读，不自动生成、不自动清理。
 * 默认目录可用 TTS_DATA_DIR 覆盖（测试或特殊部署使用）。
 *
 * 一致性：
 *   - key 包含音频内容的 sha256（audioHash）与文章正文/拼音 hash；
 *   - 可用性检查会重新解析 WAV、校验时长/格式/内容 hash，以及每字 slot/char 与当前正文一致；
 *   - 异常中断导致 WAV 与 JSON 不配对时，校验会判为无效，下次批量脚本会重新生成。
 */

import { promises as fs } from "fs";
import path from "path";
import { assertValidTitle, isValidVersion, sha256, sha256Buffer } from "./article";
import { parseWav } from "./wav";
import { TTS_ASSET_VERSION, TtsError, type ArticleAsset, type Cell } from "./types";

export function getTtsDataRoot(): string {
    if (process.env.TTS_DATA_DIR) return path.resolve(process.env.TTS_DATA_DIR);
    return path.join(process.cwd(), "data", "tts");
}

export function getArticleDataPaths(version: string, title: string): { jsonPath: string; wavPath: string } {
    if (!isValidVersion(version)) {
        throw new TtsError("not_found", "没有找到这篇诗文。");
    }
    assertValidTitle(title);

    const versionRoot = path.resolve(getTtsDataRoot(), version);
    const base = path.resolve(versionRoot, title);
    if (!base.startsWith(versionRoot + path.sep)) {
        throw new TtsError("not_found", "没有找到这篇诗文。");
    }
    return { jsonPath: `${base}.json`, wavPath: `${base}.wav` };
}

export function computeAssetKey(input: {
    provider: string;
    voice: string;
    version: string;
    title: string;
    textHash: string;
    hintHash: string;
    audioHash: string;
}): string {
    return sha256([
        TTS_ASSET_VERSION,
        input.provider,
        input.voice,
        input.version,
        input.title,
        input.textHash,
        input.hintHash,
        input.audioHash,
    ].join("|")).slice(0, 32);
}

export function isCurrentAsset(
    asset: ArticleAsset,
    input: {
        version: string;
        title: string;
        textHash: string;
        hintHash: string;
        cells: Cell[];
    },
): boolean {
    if (
        asset.version !== 1
        || typeof asset.key !== "string"
        || !/^[a-f0-9]{32}$/.test(asset.key)
        || typeof asset.provider !== "string"
        || typeof asset.voice !== "string"
        || typeof asset.audioHash !== "string"
        || !/^[a-f0-9]{64}$/.test(asset.audioHash)
        || typeof asset.durationMs !== "number"
        || !Number.isFinite(asset.durationMs)
        || asset.durationMs <= 0
        || !Number.isFinite(asset.sampleRate)
        || asset.sampleRate <= 0
        || !Number.isInteger(asset.channels)
        || asset.channels <= 0
        || !Number.isInteger(asset.bitsPerSample)
        || asset.bitsPerSample <= 0
        || !Array.isArray(asset.chars)
    ) {
        return false;
    }
    if (asset.textHash !== input.textHash) return false;
    if (asset.hintHash !== input.hintHash) return false;
    if (asset.chars.length !== input.cells.length) return false;

    let previousStart = -Infinity;
    for (let index = 0; index < asset.chars.length; index += 1) {
        const char = asset.chars[index];
        const cell = input.cells[index];
        if (!char || !cell) return false;
        if (char.slot !== cell.slot || char.char !== cell.char) return false;
        if (!Number.isFinite(char.startMs) || !Number.isFinite(char.endMs)) return false;
        if (char.startMs < 0 || char.endMs < char.startMs) return false;
        if (char.startMs < previousStart) return false;
        if (char.endMs > asset.durationMs + 1) return false;
        previousStart = char.startMs;
    }

    return asset.key === computeAssetKey({
        provider: asset.provider,
        voice: asset.voice,
        version: input.version,
        title: input.title,
        textHash: input.textHash,
        hintHash: input.hintHash,
        audioHash: asset.audioHash,
    });
}

/** 校验 WAV 格式、非空数据、格式参数、时长与内容 hash 是否与清单一致 */
export function validateStoredAudio(audio: Buffer, asset: ArticleAsset): boolean {
    if (!Buffer.isBuffer(audio) || audio.length < 44) return false;
    if (typeof asset.audioHash !== "string" || asset.audioHash !== sha256Buffer(audio)) return false;

    let info;
    try {
        info = parseWav(audio);
    } catch {
        return false;
    }
    if (info.data.length === 0) return false;
    if (info.sampleRate !== asset.sampleRate) return false;
    if (info.channels !== asset.channels) return false;
    if (info.bitsPerSample !== asset.bitsPerSample) return false;

    const frameBytes = info.channels * (info.bitsPerSample / 8);
    if (!(frameBytes > 0) || info.data.length % frameBytes !== 0) return false;

    const durationMs = (info.data.length / (info.sampleRate * frameBytes)) * 1000;
    if (!Number.isFinite(durationMs) || durationMs <= 0) return false;
    return Math.abs(durationMs - asset.durationMs) <= 1.5;
}

export async function readStoredAsset(version: string, title: string): Promise<ArticleAsset | null> {
    let jsonPath: string;
    try {
        ({ jsonPath } = getArticleDataPaths(version, title));
    } catch {
        return null;
    }
    try {
        const parsed = JSON.parse(await fs.readFile(jsonPath, "utf8")) as ArticleAsset;
        if (
            !parsed
            || parsed.version !== 1
            || typeof parsed.key !== "string"
            || !Array.isArray(parsed.chars)
            || typeof parsed.durationMs !== "number"
        ) {
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

export async function readStoredAudio(version: string, title: string): Promise<Buffer | null> {
    let wavPath: string;
    try {
        ({ wavPath } = getArticleDataPaths(version, title));
    } catch {
        return null;
    }
    try {
        return await fs.readFile(wavPath);
    } catch {
        return null;
    }
}

/**
 * 读取一篇文章当前可用的数据（清单 + 音频）。
 * 任一校验失败都返回 null：清单缺失/过期/正文切分变化、WAV 损坏或与清单不配对。
 */
export async function readVerifiedArticle(input: {
    version: string;
    title: string;
    textHash: string;
    hintHash: string;
    cells: Cell[];
    provider?: string;
    voice?: string;
}): Promise<{ asset: ArticleAsset; audio: Buffer } | null> {
    const asset = await readStoredAsset(input.version, input.title);
    if (!asset) return null;
    if (!isCurrentAsset(asset, input)) return null;
    if (input.provider !== undefined && asset.provider !== input.provider) return null;
    if (input.voice !== undefined && asset.voice !== input.voice) return null;

    const audio = await readStoredAudio(input.version, input.title);
    if (!audio || !validateStoredAudio(audio, asset)) return null;
    return { asset, audio };
}

export async function writeStoredAsset(
    version: string,
    title: string,
    asset: ArticleAsset,
    audio: Buffer,
): Promise<void> {
    const { jsonPath, wavPath } = getArticleDataPaths(version, title);
    if (!validateStoredAudio(audio, asset)) {
        throw new TtsError("tts_failed", "生成的音频与清单不一致，已取消写入。");
    }
    await fs.mkdir(path.dirname(jsonPath), { recursive: true });

    // 两个文件无法在 POSIX 上原子成对替换：先替换 WAV 再替换 JSON。
    // 若中途失败，manifest.key/audioHash 与 WAV 不匹配，读取校验会判为无效并在下次批量运行时重新生成。
    const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const tempWav = `${wavPath}.${suffix}.tmp`;
    const tempJson = `${jsonPath}.${suffix}.tmp`;

    try {
        await fs.writeFile(tempWav, audio);
        await fs.writeFile(tempJson, JSON.stringify(asset), "utf8");
        await fs.rename(tempWav, wavPath);
        await fs.rename(tempJson, jsonPath);
    } catch (error) {
        await fs.rm(tempWav, { force: true }).catch(() => {});
        await fs.rm(tempJson, { force: true }).catch(() => {});
        throw error;
    }
}
