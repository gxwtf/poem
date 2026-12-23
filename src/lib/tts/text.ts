/*
 * 朗读模式的文本处理：
 *   - 把 preview.json 扁平化成带稳定 slot 的字格；
 *   - 把用户选的 [l, r] 规范化（反序交换、起止吸附到正文字）；
 *   - 按阿里云 300 字上限切块（默认 150 字一块，优先标点断句，保证字幕完整）；
 *   - 把阿里云返回的字幕时间对齐到每个字，并补齐标点/被跳过的字。
 *
 * 全部是纯函数，便于单元测试；不依赖浏览器或网络。
 */

import { isBlank, isPunctuation } from "@/lib/poem-text";
import {
    CHUNK_GAP_MS,
    TTS_CHUNK_CHARS,
    TtsError,
    type Cell,
    type PoemPreviewJson,
    type ReadingChar,
} from "./types";

export type Chunk = {
    text: string;
    /** 在整篇文本中的起始码点下标（含） */
    start: number;
    /** 结束码点下标（不含） */
    end: number;
};

export type Subtitle = {
    text: string;
    beginTime: number;
    endTime: number;
    beginIndex?: number;
    endIndex?: number;
};

export type CharTime = {
    startMs: number;
    endMs: number;
};

/** 把 preview.json 按阅读顺序摊平，slot 与 DOM 上的 data-char-slot 完全一致 */
export function flattenPreview(preview: PoemPreviewJson): Cell[] {
    const cells: Cell[] = [];
    preview.preview.forEach((para, paraIndex) => {
        para.paragraph.forEach((sentence, sentenceIndex) => {
            sentence.sentence.forEach((char, charIndex) => {
                cells.push({
                    slot: `p${paraIndex}-s${sentenceIndex}-${charIndex}`,
                    char: char.char,
                    pinyin: char.pinyin?.trim() || undefined,
                    para: paraIndex,
                    sentence: sentenceIndex,
                    index: charIndex,
                });
            });
        });
    });
    return cells;
}

/** 标点/空白不是「要朗读的字」 */
export function isNonTextCell(cell: Cell): boolean {
    return isPunctuation(cell.char) || isBlank(cell.char);
}

/**
 * 解析并规范化区间。
 *
 * 规则：
 *   - startSlot / endSlot 必须存在，反序自动交换；
 *   - 起点向后、终点向前吸附到非标点非空白字；
 *   - 区间内没有正文字时抛 invalid_range。
 */
export function resolveRange(
    cells: Cell[],
    startSlot: string,
    endSlot: string,
): { startIndex: number; endIndex: number; cells: Cell[] } {
    const startFound = cells.findIndex((cell) => cell.slot === startSlot);
    const endFound = cells.findIndex((cell) => cell.slot === endSlot);
    if (startFound < 0 || endFound < 0) {
        throw new TtsError("invalid_range", "朗读范围无效，请重新选择。");
    }

    let start = Math.min(startFound, endFound);
    let end = Math.max(startFound, endFound);

    while (start <= end && isNonTextCell(cells[start])) start += 1;
    while (end >= start && isNonTextCell(cells[end])) end -= 1;

    if (start > end) {
        throw new TtsError("invalid_range", "所选范围没有可朗读的正文。");
    }

    return {
        startIndex: start,
        endIndex: end,
        cells: cells.slice(start, end + 1),
    };
}

/** 整篇朗读文本（含标点，标点用于 TTS 断句） */
export function buildArticleText(cells: Cell[]): string {
    return cells.map((cell) => cell.char).join("");
}

const SENTENCE_CUTS = "。！？；…!?;";
const COMMA_CUTS = "，、：,:";

function hasText(text: string): boolean {
    return Array.from(text).some((char) => !isPunctuation(char) && !isBlank(char));
}

/**
 * 按码点切块，每块 <= maxChars。
 *
 * 优先在块尾部 40% 范围内的句末标点切，其次逗号类标点，最后硬切。
 * 纯标点块会尽量并入下一块/上一块，避免单独请求一段只有标点的文本。
 */
export function splitText(text: string, maxChars = TTS_CHUNK_CHARS): Chunk[] {
    const chars = Array.from(text);
    const total = chars.length;
    if (total === 0) return [];

    const chunks: Chunk[] = [];
    let cursor = 0;

    while (cursor < total) {
        let end = Math.min(cursor + maxChars, total);

        if (end < total) {
            const minCut = cursor + Math.floor(maxChars * 0.6);
            let cut = -1;

            for (let i = end - 1; i >= minCut; i -= 1) {
                if (SENTENCE_CUTS.includes(chars[i])) {
                    cut = i + 1;
                    break;
                }
            }
            if (cut < 0) {
                for (let i = end - 1; i >= minCut; i -= 1) {
                    if (COMMA_CUTS.includes(chars[i])) {
                        cut = i + 1;
                        break;
                    }
                }
            }
            if (cut > cursor) end = cut;
        }

        let piece = chars.slice(cursor, end).join("");
        if (!hasText(piece) && end < total) {
            // 纯标点/空白块：继续往后吞到出现正文，最多吞到 maxChars 之外一点
            while (end < total && !hasText(piece) && end - cursor < maxChars + 40) {
                end += 1;
                piece = chars.slice(cursor, end).join("");
            }
        }

        chunks.push({ text: piece, start: cursor, end });
        cursor = end;
    }

    // 末尾纯标点块并入上一块（不超上限时）
    if (chunks.length >= 2) {
        const last = chunks[chunks.length - 1];
        const prev = chunks[chunks.length - 2];
        if (!hasText(last.text) && Array.from(prev.text).length + Array.from(last.text).length <= maxChars) {
            prev.text += last.text;
            prev.end = last.end;
            chunks.pop();
        }
    }

    return chunks;
}

/**
 * 合并多次 MetaInfo 返回的字幕。
 *
 * 阿里云文档明确：多个 MetaInfo 事件里的字幕可能重复或包含此前内容，
 * 所以按 begin_index + text 去重，后到的覆盖先到的。
 */
export function mergeSubtitles(events: Subtitle[]): Subtitle[] {
    // 阿里云的 MetaInfo 是累积式推送：同一条字幕会在多个事件里重复出现，
    // 且后到的事件通常带有更完整的 end_time。
    //
    // 不能按 begin_index 去重/排序：实测 begin_index 在 SSML/长文本里不是
    // 全文稳定下标（同一次合成里会出现整体偏移），而且同一个字后文再次出现时，
    // 错误的 index 会把后文的字幕误配到前文。这里只按「文本 + begin_time」
    // 识别同一条字幕，保留结束时间最晚的一条；最终按 begin_time 排序，由
    // alignSubtitles 按文本顺序从游标匹配。
    const byKey = new Map<string, Subtitle>();
    for (const item of events) {
        const key = `${item.text}|${item.beginTime}`;
        const previous = byKey.get(key);
        if (!previous || item.endTime > previous.endTime) {
            byKey.set(key, item);
        }
    }

    return [...byKey.values()].sort((a, b) => (
        a.beginTime - b.beginTime
        || a.endTime - b.endTime
        || (a.text < b.text ? -1 : a.text > b.text ? 1 : 0)
    ));
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function fillSame(times: (CharTime | null)[], start: number, end: number, ms: number): void {
    for (let i = start; i < end; i += 1) times[i] = { startMs: ms, endMs: ms };
}

/** 把一段没有字幕的字按前后时间均匀铺开，避免整段变成 0ms */
function fillGap(
    times: (CharTime | null)[],
    start: number,
    end: number,
    fromMs: number,
    toMs: number,
): void {
    const count = end - start;
    if (count <= 0) return;
    const span = Math.max(0, toMs - fromMs);
    for (let i = 0; i < count; i += 1) {
        const charStart = fromMs + Math.floor((span * i) / count);
        const charEnd = fromMs + Math.floor((span * (i + 1)) / count);
        times[start + i] = { startMs: charStart, endMs: Math.max(charStart, charEnd) };
    }
}

/** 把同一时间点起步的一串正文均匀铺到下一个时间点，避免整段同时揭开 */
function spreadEqualStarts(
    times: CharTime[],
    chars: string[],
    maxAbsolute: number,
): CharTime[] {
    let i = 0;
    while (i < times.length) {
        let j = i + 1;
        while (j < times.length && Math.abs(times[j].startMs - times[i].startMs) < 0.5) {
            j += 1;
        }

        if (j - i > 1) {
            const textCount = chars
                .slice(i, j)
                .filter((char) => !isPunctuation(char) && !isBlank(char))
                .length;
            if (textCount >= 2) {
                const start = times[i].startMs;
                let next = maxAbsolute;
                for (let k = j; k < times.length; k += 1) {
                    if (times[k].startMs > start + 0.5) {
                        next = times[k].startMs;
                        break;
                    }
                }
                const span = next - start;
                if (span > 0) {
                    const count = j - i;
                    for (let k = 0; k < count; k += 1) {
                        const charStart = start + (span * k) / count;
                        const charEnd = start + (span * (k + 1)) / count;
                        times[i + k] = {
                            startMs: charStart,
                            endMs: Math.max(charStart, charEnd),
                        };
                    }
                }
            }
        }

        i = j;
    }
    return times;
}

/** 把 begin=end 的占位正文补成有时长的小段，避免整段 0ms */
function fillZeroRuns(
    times: (CharTime | null)[],
    chars: string[],
    durationMs: number,
): void {
    let i = 0;
    while (i < times.length) {
        const current = times[i];
        const isZeroText = !!current
            && current.endMs <= current.startMs
            && !isPunctuation(chars[i])
            && !isBlank(chars[i]);
        if (!isZeroText) {
            i += 1;
            continue;
        }

        let j = i;
        while (j < times.length) {
            const item = times[j];
            if (
                !item
                || item.endMs > item.startMs
                || isPunctuation(chars[j])
                || isBlank(chars[j])
            ) {
                break;
            }
            j += 1;
        }

        const from = times[i]!.startMs;
        let to = durationMs;
        for (let k = j; k < times.length; k += 1) {
            const item = times[k];
            if (item && item.endMs > item.startMs) {
                to = item.startMs;
                break;
            }
        }
        if (!(to > from)) to = Math.min(durationMs, from + 200);
        if (to > from) fillGap(times, i, j, from, to);

        i = j;
    }
}

/**
 * 把一块文本的字幕时间对齐到每个码点。
 *
 * @param text        这一块的原文（按码点处理）
 * @param subtitles   这一块的字幕（可能是多次 meta 合并后的）
 * @param offsetMs    这一块在整篇音频中的起始偏移（含前面的静音）
 * @param durationMs  这一块音频的时长
 */
export function alignSubtitles(
    text: string,
    subtitles: Subtitle[],
    offsetMs: number,
    durationMs: number,
): CharTime[] {
    const chars = Array.from(text);
    const length = chars.length;
    const times: (CharTime | null)[] = new Array(length).fill(null);
    let cursor = 0;

    for (const subtitle of mergeSubtitles(subtitles)) {
        const unit = Array.from(subtitle.text);
        if (unit.length === 0) continue;

        let begin = -1;

        // 统一按文本顺序、从游标之后搜索。
        //
        // 不用 beginIndex 做主定位：阿里云返回的 begin_index 在 SSML/长文本里
        // 可能整体偏移；同一个字重复出现时（如「铸以为」和「华为城」的「为」），
        // 错误的 index 恰好指向前面那个同字，就会把后文时间贴到前文，造成整段错位。
        // 按 begin_time 排好序后，从游标向后找，缺字幕的字交给后面的 gap 填充。
        for (let i = cursor; i + unit.length <= length; i += 1) {
            if (chars.slice(i, i + unit.length).join("") === subtitle.text) {
                begin = i;
                break;
            }
        }

        if (begin < 0) continue;

        const end = begin + unit.length;
        const start = Math.max(0, subtitle.beginTime);
        const span = Math.max(0, subtitle.endTime - subtitle.beginTime);

        for (let i = begin; i < end; i += 1) {
            const index = i - begin;
            times[i] = {
                startMs: start + Math.floor((span * index) / unit.length),
                endMs: start + Math.floor((span * (index + 1)) / unit.length),
            };
        }

        cursor = Math.max(cursor, end);
    }

    // 补齐没有字幕覆盖的字。
    // 标点/空白维持“跟随后一个字/前一个字”的旧行为；正文缺字则按前后
    // 已知时间均匀铺开，避免 1000+ 个字都挤在同一个 0ms 时间点。
    let i = 0;
    while (i < length) {
        if (times[i]) {
            i += 1;
            continue;
        }

        let j = i;
        while (j < length && !times[j]) j += 1;

        const previous = i > 0 ? times[i - 1] : null;
        const next = j < length ? times[j] : null;
        const segment = chars.slice(i, j);
        const onlyPunctuation = segment.every((char) => isPunctuation(char) || isBlank(char));

        if (onlyPunctuation) {
            const at = previous ? previous.startMs : (next ? next.startMs : 0);
            fillSame(times, i, j, at);
        } else {
            const from = previous ? previous.endMs : 0;
            const to = next ? next.startMs : durationMs;
            if (from < to) fillGap(times, i, j, from, to);
            else fillSame(times, i, j, Math.max(0, from));
        }

        i = j;
    }

    // 有些字幕事件本身是 begin=end 的占位，给正文补一个可播放的小段。
    fillZeroRuns(times, chars, durationMs);

    // 如果整块完全没有字幕，上面会一次性铺满整个 duration；这里仍然兜底。
    if (times.every((time) => time === null)) {
        fillGap(times, 0, length, 0, durationMs);
    }

    // 加偏移、夹到音频范围、保证单调
    let previous = offsetMs;
    const maxAbsolute = offsetMs + durationMs;
    const clamped = times.map((time) => {
        const start = clamp(offsetMs + time!.startMs, previous, maxAbsolute);
        const end = clamp(offsetMs + time!.endMs, start, maxAbsolute);
        previous = start;
        return { startMs: start, endMs: end };
    });
    return spreadEqualStarts(clamped, chars, maxAbsolute);
}

/** 把字格和对齐后的时间合成客户端需要的数据 */
export function toReadingChars(cells: Cell[], times: CharTime[]): ReadingChar[] {
    return cells.map((cell, index) => ({
        slot: cell.slot,
        char: cell.char,
        startMs: times[index]?.startMs ?? 0,
        endMs: times[index]?.endMs ?? 0,
    }));
}

/** 把若干块的逐字时间拼成整篇（块的 offset 由调用方累加） */
export function concatenateTimes(parts: CharTime[][]): CharTime[] {
    return parts.flat();
}

/** 计算第 index 块在整篇中的起始偏移（含块间静音） */
export function chunkOffsetMs(durations: number[], index: number, gapMs = CHUNK_GAP_MS): number {
    let offset = 0;
    for (let i = 0; i < index; i += 1) offset += durations[i] + gapMs;
    return offset;
}

/** 客户端用：找出最后一个 startMs <= ms 的字的下标；没有返回 -1 */
export function findCharIndexAt(chars: ReadingChar[], ms: number): number {
    let low = 0;
    let high = chars.length - 1;
    let answer = -1;
    while (low <= high) {
        const mid = (low + high) >> 1;
        if (chars[mid].startMs <= ms) {
            answer = mid;
            low = mid + 1;
        } else {
            high = mid - 1;
        }
    }
    return answer;
}

/**
 * 清洗送给 TTS 的文本：保留常用汉字、ASCII、中文标点；
 * 扩展区生僻字替换为全角空格，保证码点数量不变（时间戳仍然能按位置对齐）。
 */
export function sanitizeTtsText(text: string): { text: string; replaced: number } {
    let replaced = 0;
    const safe = Array.from(text).map((char) => {
        const code = char.codePointAt(0) ?? 0;

        if (code >= 0x4e00 && code <= 0x9fff) return char;
        if (code >= 0x3400 && code <= 0x4dbf) return char;
        if (code >= 0x20 && code <= 0x7e) return char;
        if (code === 0x3000 || code === 0x00a0) return " ";
        if ("，。！？；：、“”‘’（）《》〈〉【】—…·".includes(char)) return char;

        replaced += 1;
        return "　";
    });
    return { text: safe.join(""), replaced };
}
