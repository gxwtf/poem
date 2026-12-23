/*
 * 朗读模式的拼音提示。
 *
 * 古诗文里的多音字/通假字，TTS 默认读音经常是错的（例如「孝公既没」的「没」读 méi、
 * 「合从缔交」的「从」读 cóng）。preview.json 里的 pinyin 是人工校对过的读音，
 * 这里把它转成阿里云 SSML <phoneme alphabet="py" ph="..."> 需要的「带数字声调」格式，
 * 只对有歧义的字加标签，避免整篇每个字都套标签影响自然度。
 */

import { pinyin as toPinyin } from "pinyin";
import { isBlank, isPunctuation } from "@/lib/poem-text";
import type { Cell } from "./types";

type Tone = {
    base: string;
    tone: string;
};

const TONE_MAP: Record<string, Tone> = {
    "ā": { base: "a", tone: "1" },
    "á": { base: "a", tone: "2" },
    "ǎ": { base: "a", tone: "3" },
    "à": { base: "a", tone: "4" },
    "ē": { base: "e", tone: "1" },
    "é": { base: "e", tone: "2" },
    "ě": { base: "e", tone: "3" },
    "è": { base: "e", tone: "4" },
    "ī": { base: "i", tone: "1" },
    "í": { base: "i", tone: "2" },
    "ǐ": { base: "i", tone: "3" },
    "ì": { base: "i", tone: "4" },
    "ō": { base: "o", tone: "1" },
    "ó": { base: "o", tone: "2" },
    "ǒ": { base: "o", tone: "3" },
    "ò": { base: "o", tone: "4" },
    "ū": { base: "u", tone: "1" },
    "ú": { base: "u", tone: "2" },
    "ǔ": { base: "u", tone: "3" },
    "ù": { base: "u", tone: "4" },
    "ǖ": { base: "v", tone: "1" },
    "ǘ": { base: "v", tone: "2" },
    "ǚ": { base: "v", tone: "3" },
    "ǜ": { base: "v", tone: "4" },
    "ń": { base: "n", tone: "2" },
    "ň": { base: "n", tone: "3" },
    "ǹ": { base: "n", tone: "4" },
    "ḿ": { base: "m", tone: "2" },
};

const HINT_CACHE = new Map<string, string | null>();

/**
 * 把 `mò` / `qín` / `nǚ` 转成阿里云 `<phoneme ph>` 需要的 `mo4` / `qin2` / `nv3`。
 * 多音节或脏值（如 `guòQián`）返回 null，宁可不加提示也不发非法 SSML。
 */
export function toNumberedPinyin(value: string | undefined): string | null {
    const text = (value ?? "").trim().toLowerCase();
    if (!text) return null;
    if (/\s/.test(text)) return null;

    let base = "";
    let tone = "5";
    let toneCount = 0;
    for (const char of Array.from(text)) {
        // 单独的 ü 是韵母，不是声调符号：nüè 只有一个声调（在 e 上），
        // 不能把 ü 也算成一个声调，否则会被误判成多音节脏值。
        if (char === "ü") {
            base += "v";
            continue;
        }
        const mapped = TONE_MAP[char];
        if (mapped) {
            base += mapped.base;
            tone = mapped.tone;
            toneCount += 1;
            continue;
        }
        if (/^[a-z]$/.test(char)) {
            base += char;
            continue;
        }
        return null;
    }

    // 一个汉字只有一个音节：多个声调符号，或者长度超过 6 个字母，
    // 基本就是「整词拼音挂在单字上」的脏值。
    if (!base || !/^[a-z]+$/.test(base) || base.length > 6 || toneCount > 1) return null;
    if (!/[aeiouv]/.test(base)) return null;
    return `${base}${tone}`;
}

function defaultReading(char: string): string[] {
    try {
        return toPinyin(char, { heteronym: true }).flat();
    } catch {
        return [];
    }
}

/**
 * 这个字是 TTS 容易读错、且 preview 里有可信读音时，返回数字声调拼音；
 * 否则返回 null，保持纯文本。
 */
export function pinyinHintFor(char: string, previewPinyin: string | undefined): string | null {
    if (!char || !previewPinyin || isPunctuation(char) || isBlank(char)) return null;

    const key = `${char}|${previewPinyin}`;
    const cached = HINT_CACHE.get(key);
    if (cached !== undefined) return cached;

    const preview = toNumberedPinyin(previewPinyin);
    if (!preview) {
        HINT_CACHE.set(key, null);
        return null;
    }

    const readings = defaultReading(char);
    if (readings.length === 0) {
        HINT_CACHE.set(key, null);
        return null;
    }

    // 只在校对读音与 TTS 默认读音不同时才加标签。多音字如果默认读音
    // 本来就是对的（如「据 jù」），交给 TTS 自己处理更自然，也避免
    // 逐字标签破坏「不/一」这类字的变调。
    const hint = toNumberedPinyin(readings[0]) !== preview ? preview : null;
    HINT_CACHE.set(key, hint);
    return hint;
}

/** 与 buildArticleText 等长的逐字提示；没有提示的位置是 null */
export function buildPinyinHints(cells: Cell[]): (string | null)[] {
    return cells.map((cell) => pinyinHintFor(cell.char, cell.pinyin));
}

function escapeXml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

/**
 * 把一块纯文本包成 SSML；没有提示时原样返回纯文本。
 * 标签不计入阿里云 300 字限制，所以每块仍然按纯文本长度切。
 */
export function buildSsml(text: string, hints: (string | null)[] | undefined): string {
    const chars = Array.from(text);
    if (!hints || !hints.some((hint) => hint !== null)) return text;

    const body = chars.map((char, index) => {
        const hint = hints[index];
        if (!hint) return escapeXml(char);
        return `<phoneme alphabet="py" ph="${hint}">${escapeXml(char)}</phoneme>`;
    }).join("");

    return `<speak>${body}</speak>`;
}
