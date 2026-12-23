/*
 * 朗读模式（TTS）公共类型与常量。
 *
 * 这里只放类型和纯常量，客户端可以安全地 `import type`，不会把服务端代码带进浏览器。
 */

export type TtsProvider = "aliyun" | "mock";

export type PoemCharJson = {
    char: string;
    pinyin?: string;
};

export type PoemSentenceJson = {
    sentence: PoemCharJson[];
    notes?: unknown[];
    translation?: { translation: string };
};

export type PoemParagraphJson = {
    paragraph: PoemSentenceJson[];
};

export type PoemPreviewJson = {
    preview: PoemParagraphJson[];
};

/** 一个字格在全文中的位置；slot 形如 p{段}-s{句}-{句内下标} */
export type Cell = {
    slot: string;
    char: string;
    /** 数据里人工校对过的读音；朗读模式用它生成 SSML 拼音提示 */
    pinyin?: string;
    para: number;
    sentence: number;
    index: number;
};

/** 返回给客户端的逐字时间（相对整篇音频的绝对毫秒） */
export type ReadingChar = {
    slot: string;
    char: string;
    startMs: number;
    endMs: number;
};

/** 朗读数据目录中的整篇资产清单（data/tts/<version>/<title>.json） */
export type ArticleAsset = {
    version: 1;
    key: string;
    provider: TtsProvider;
    voice: string;
    textHash: string;
    /** 拼音提示的 hash；提示变化时缓存 key 也会变化 */
    hintHash?: string;
    /** 整篇 WAV 内容的 sha256；key 与 ETag 都包含它，重新生成音频后 URL 必然变化 */
    audioHash: string;
    text: string;
    durationMs: number;
    sampleRate: number;
    channels: number;
    bitsPerSample: number;
    chars: ReadingChar[];
    createdAt: string;
};

/** 客户端请求一个朗读区间 */
export type PrepareReadingInput = {
    version: string;
    title: string;
    startSlot: string;
    endSlot: string;
};

/** 区间切片信息（chars 使用整篇音频的绝对时间） */
export type PrepareReadingAsset = {
    key: string;
    audioUrl: string;
    offsetMs: number;
    durationMs: number;
    voice: string;
    chars: ReadingChar[];
};

export type PrepareReadingErrorCode =
    | "invalid_range"
    | "too_long"
    | "not_found"
    | "no_audio"
    | "unconfigured"
    | "rate_limited"
    | "tts_failed"
    | "unknown";

export type PrepareReadingResult =
    | { ok: true; asset: PrepareReadingAsset }
    | { ok: false; code: PrepareReadingErrorCode; message: string };

/** 阿里云短文本语音合成单次最多 300 字符 */
/**
 * 每块请求的字符数。
 *
 * 阿里云单次上限是 300 字，但实测 MetaInfo 字幕在长块里可能只覆盖前
 * 200 字左右；150 字一块能保证每块都有完整字幕，代价是请求数多一点。
 */
export const TTS_CHUNK_CHARS = 150;

/** 整篇最多字符数，超过则拒绝生成 */
export const TTS_MAX_CHARS = 8000;

/** 切片时首字前、末字后保留的静音，避免爆音并给用户一点准备时间 */
export const SEGMENT_LEAD_MS = 200;
export const SEGMENT_TAIL_MS = 300;

/** 块与块之间的静音 */
export const CHUNK_GAP_MS = 120;

/**
 * 朗读数据资产版本。
 * 解析/对齐逻辑变化时改这个值，旧的预生成数据会被视为过期（提示“本篇暂无音频”），
 * 需要重新运行批量 TTS 脚本生成。
 */
export const TTS_ASSET_VERSION = "v9";

export class TtsError extends Error {
    code: PrepareReadingErrorCode;

    constructor(code: PrepareReadingErrorCode, message: string) {
        super(message);
        this.name = "TtsError";
        this.code = code;
    }
}
