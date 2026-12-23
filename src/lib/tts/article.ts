/*
 * 朗读文章的源数据读取：
 *   - 读取 src/data/poem/<version>/<title>/preview.json；
 *   - 扁平化成字格，拼出朗读全文；
 *   - 计算正文 hash 与拼音提示 hash，供目录数据校验和批量生成使用。
 *
 * 纯读取，不涉及 TTS、API Key 或网络。
 */

import { createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { buildPinyinHints } from "./pinyin";
import { buildArticleText, flattenPreview } from "./text";
import { TtsError, type Cell, type PoemPreviewJson } from "./types";

export function sha256(value: string): string {
    return createHash("sha256").update(value, "utf8").digest("hex");
}

export function sha256Buffer(value: Buffer): string {
    return createHash("sha256").update(value).digest("hex");
}

export function isValidVersion(version: string): version is "junior" | "senior" {
    return version === "junior" || version === "senior";
}

export function assertValidTitle(title: string): void {
    if (
        !title
        || title.includes("\0")
        || title.includes("/")
        || title.includes("\\")
        || title === "."
        || title === ".."
    ) {
        throw new TtsError("not_found", "没有找到这篇诗文。");
    }
}

export type ArticleSource = {
    cells: Cell[];
    text: string;
    pinyinHints: (string | null)[];
    textHash: string;
    hintHash: string;
};

export async function loadArticleSource(version: string, title: string): Promise<ArticleSource> {
    if (!isValidVersion(version)) {
        throw new TtsError("not_found", "没有找到这篇诗文。");
    }
    assertValidTitle(title);

    const root = path.resolve(process.cwd(), "src", "data", "poem");
    const versionRoot = path.resolve(root, version);
    const file = path.resolve(versionRoot, title, "preview.json");
    if (!file.startsWith(versionRoot + path.sep)) {
        throw new TtsError("not_found", "没有找到这篇诗文。");
    }

    let realFile: string;
    try {
        realFile = await fs.realpath(file);
    } catch {
        throw new TtsError("not_found", "没有找到这篇诗文的朗读数据。");
    }
    if (!realFile.startsWith(root + path.sep)) {
        throw new TtsError("not_found", "没有找到这篇诗文。");
    }

    let parsed: PoemPreviewJson;
    try {
        parsed = JSON.parse(await fs.readFile(realFile, "utf8")) as PoemPreviewJson;
    } catch {
        throw new TtsError("not_found", "诗文朗读数据解析失败。");
    }
    if (!parsed || !Array.isArray(parsed.preview)) {
        throw new TtsError("not_found", "诗文朗读数据格式不正确。");
    }

    const cells = flattenPreview(parsed);
    const text = buildArticleText(cells);
    if (cells.length === 0 || Array.from(text).length === 0) {
        throw new TtsError("invalid_range", "这篇诗文没有可朗读的正文。");
    }

    const pinyinHints = buildPinyinHints(cells);
    return {
        cells,
        text,
        pinyinHints,
        textHash: sha256(text),
        hintHash: sha256(JSON.stringify(pinyinHints)),
    };
}
