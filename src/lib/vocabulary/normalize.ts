import { pinyin } from "pinyin"

/**
 * 这些规则只消除书写差异，不尝试替用户“理解”释义。
 * 改规则时必须同时升级 NORMALIZATION_VERSION，并重建别名和公开卡片。
 */
export const NORMALIZATION_VERSION = "nfkc-punct-v1"

const PUNCTUATION: Record<string, string> = {
    "，": ",",
    "。": ".",
    "；": ";",
    "：": ":",
    "！": "!",
    "？": "?",
    "（": "(",
    "）": ")",
    "【": "[",
    "】": "]",
    "“": '"',
    "”": '"',
    "‘": "'",
    "’": "'",
    "《": "<",
    "》": ">",
    "〈": "<",
    "〉": ">",
    "、": ",",
    "…": ".",
    "—": "-",
    "–": "-",
    "　": " ",
}

const ZERO_WIDTH = /[\u200B-\u200D\uFEFF]/g

function canonicalPunctuation(value: string): string {
    return Array.from(value, (char) => PUNCTUATION[char] ?? char).join("")
}

function base(value: string): string {
    return canonicalPunctuation(value.normalize("NFKC").replace(ZERO_WIDTH, "")).trim()
}

/** 字词用于分组的键。保留字词里的符号和否定词，只统一空白、标点和拉丁字母大小写。 */
export function normalizeTerm(value: string): string {
    return base(value).replace(/\s+/gu, "").toLocaleLowerCase("und")
}

/** 释义用于分组、比较和筛选的键。不做同义词、繁简或词干转换。 */
export function normalizeDefinition(value: string): string {
    return base(value)
        .replace(/\s+/gu, "")
        .replace(/[.?!;]+$/u, "")
        .toLocaleLowerCase("und")
}

/** 在语料中定位字词时使用的键：只保留文字和数字，忽略标点、空白和引号。 */
export function normalizeForQuote(value: string): string {
    return Array.from(base(value).normalize("NFKC").toLocaleLowerCase("und"))
        .filter((char) => /[\p{L}\p{N}]/u.test(char))
        .join("")
}

/**
 * 中文按拼音排序；同音或无法转写的文字继续用规范化字词区分。
 * 分组永远不使用这个键：多音字不影响一个字词是否与另一个字词同义。
 */
export function buildTermSortKey(term: string): string {
    const termNorm = normalizeTerm(term)
    let phonetic = termNorm
    try {
        phonetic = pinyin(term, { style: "normal" })
            .map((parts) => parts[0] ?? "")
            .join(" ")
            .toLocaleLowerCase("und")
    } catch {
        // 生僻字或特殊输入不能阻止保存，回退到字词本身仍保证确定排序。
    }
    // PostgreSQL text 不能包含 NUL；用单元分隔符把拼音和同音兜底键分开。
    return `${phonetic}\u001f${termNorm}`
}

/** 只用于解析用户输入和内部值，返回值是被清理过的展示文本，不改写原文。 */
export function cleanDisplayText(value: string): string {
    return value.replace(ZERO_WIDTH, "").trim()
}

/** 把一个类型上不能为 null 的字符串数组安全转换成 Prisma SQL 的 OR 条件。 */
export function likePattern(value: string): string {
    return `%${value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`
}
