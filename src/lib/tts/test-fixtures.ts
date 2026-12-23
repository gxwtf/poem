/*
 * 单元测试夹具：用 mock 合成器写出一篇"已预生成"的朗读数据（不调用任何外部服务）。
 */

import { loadArticleSource, sha256Buffer } from "./article";
import { synthesizeMock } from "./mock";
import { computeAssetKey, writeStoredAsset } from "./store";
import { toReadingChars } from "./text";
import type { ArticleAsset } from "./types";

export async function seedStoredArticle(
    version: string,
    title: string,
    options?: { voice?: string },
): Promise<ArticleAsset> {
    const source = await loadArticleSource(version, title);
    const voice = options?.voice ?? "siyue";
    const synthesized = synthesizeMock(source.text);
    const audioHash = sha256Buffer(synthesized.wav);
    const asset: ArticleAsset = {
        version: 1,
        key: computeAssetKey({
            provider: "aliyun",
            voice,
            version,
            title,
            textHash: source.textHash,
            hintHash: source.hintHash,
            audioHash,
        }),
        provider: "aliyun",
        voice,
        textHash: source.textHash,
        hintHash: source.hintHash,
        audioHash,
        text: source.text,
        durationMs: Math.round(synthesized.durationMs),
        sampleRate: synthesized.sampleRate,
        channels: synthesized.channels,
        bitsPerSample: synthesized.bitsPerSample,
        chars: toReadingChars(source.cells, synthesized.times),
        createdAt: new Date().toISOString(),
    };
    await writeStoredAsset(version, title, asset, synthesized.wav);
    return asset;
}
