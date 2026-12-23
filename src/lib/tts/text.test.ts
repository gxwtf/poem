import assert from "node:assert/strict";
import test from "node:test";
import {
    alignSubtitles,
    buildArticleText,
    findCharIndexAt,
    flattenPreview,
    resolveRange,
    sanitizeTtsText,
    splitText,
    type Subtitle,
} from "./text";
import type { PoemPreviewJson } from "./types";

const fixture: PoemPreviewJson = {
    preview: [
        {
            paragraph: [
                {
                    sentence: [
                        { char: "床" },
                        { char: "前" },
                        { char: "明" },
                        { char: "月" },
                        { char: "光" },
                        { char: "，" },
                    ],
                },
                {
                    sentence: [
                        { char: "疑" },
                        { char: "是" },
                        { char: "地" },
                        { char: "上" },
                        { char: "霜" },
                        { char: "。" },
                    ],
                },
            ],
        },
    ],
};

test("flattenPreview 按阅读顺序生成 slot", () => {
    const cells = flattenPreview(fixture);
    assert.equal(cells.length, 12);
    assert.equal(cells[0].slot, "p0-s0-0");
    assert.equal(cells[0].char, "床");
    assert.equal(cells[6].slot, "p0-s1-0");
    assert.equal(cells[6].char, "疑");
    assert.equal(buildArticleText(cells), "床前明月光，疑是地上霜。");
});

test("resolveRange 支持反序并吸附标点", () => {
    const cells = flattenPreview(fixture);
    const range = resolveRange(cells, "p0-s1-5", "p0-s0-0");

    assert.equal(range.startIndex, 0);
    assert.equal(range.endIndex, 10);
    assert.equal(range.cells[0].char, "床");
    assert.equal(range.cells[range.cells.length - 1].char, "霜");
});

test("resolveRange 纯标点区间报 invalid_range", () => {
    const cells = flattenPreview(fixture);
    assert.throws(
        () => resolveRange(cells, "p0-s0-5", "p0-s0-5"),
        /没有可朗读的正文/,
    );
});

test("splitText 每块不超过 300 码点且不切开代理对", () => {
    const text = "𠮷".repeat(5) + "甲".repeat(700);
    const chunks = splitText(text, 300);

    assert.ok(chunks.length >= 3);
    for (const chunk of chunks) {
        const length = Array.from(chunk.text).length;
        assert.ok(length <= 300, `chunk length ${length}`);
        assert.equal(chunk.text.includes("\uFFFD"), false);
    }
    assert.equal(chunks.map((chunk) => chunk.text).join(""), text);
});

test("alignSubtitles 把字幕对齐到字并补齐标点", () => {
    const text = "床前明月光，";
    const times = alignSubtitles(
        text,
        [
            { text: "床", beginTime: 0, endTime: 200, beginIndex: 0, endIndex: 1 },
            { text: "前", beginTime: 200, endTime: 400, beginIndex: 1, endIndex: 2 },
            { text: "明月", beginTime: 400, endTime: 800, beginIndex: 2, endIndex: 4 },
            { text: "光", beginTime: 800, endTime: 1000, beginIndex: 4, endIndex: 5 },
        ],
        100,
        1200,
    );

    assert.equal(times.length, 6);
    assert.equal(times[0].startMs, 100);
    assert.equal(times[2].startMs, 500);
    assert.equal(times[3].startMs, 700);
    // 末尾标点跟随后一个字的时间
    assert.equal(times[5].startMs, times[4].startMs);
});

test("alignSubtitles 的索引不可信时按 text 搜索", () => {
    const times = alignSubtitles(
        "你好世界",
        [
            { text: "你好", beginTime: 0, endTime: 400, beginIndex: 99, endIndex: 100 },
            { text: "世界", beginTime: 400, endTime: 800, beginIndex: 99, endIndex: 100 },
        ],
        0,
        800,
    );

    assert.equal(times.length, 4);
    assert.equal(times[0].startMs, 0);
    assert.equal(times[1].startMs, 200);
    assert.equal(times[2].startMs, 400);
    assert.equal(times[3].startMs, 600);
});

test("alignSubtitles 合并累积字幕并补末尾缺字", () => {
    const text = "一二三四五六七八九十";
    const subtitles: Subtitle[] = [
        { text: "一", beginTime: 0, endTime: 200, beginIndex: 0, endIndex: 1 },
        { text: "二", beginTime: 200, endTime: 400, beginIndex: 1, endIndex: 2 },
        { text: "一", beginTime: 0, endTime: 200, beginIndex: 0, endIndex: 1 },
        { text: "三", beginTime: 400, endTime: 700, beginIndex: 2, endIndex: 3 },
        { text: "三", beginTime: 400, endTime: 800, beginIndex: 2, endIndex: 3 },
    ];

    const times = alignSubtitles(text, subtitles, 0, 2000);

    assert.equal(times.length, 10);
    // 后到的同下标字幕带更完整的 end_time，应保留 800
    assert.equal(times[2].endMs, 800);
    // 末尾没有字幕的字也要有非零时间，不能全部挤在一个点
    assert.equal(times.filter((item) => item.endMs <= item.startMs).length, 0);
    for (let i = 1; i < times.length; i += 1) {
        assert.ok(times[i].startMs >= times[i - 1].startMs);
    }
    assert.ok(times[times.length - 1].endMs <= 2000);
});

test("alignSubtitles 不把后文重复字误配到前文", () => {
    const text = "铸以为金人十二，以弱天下之民。然后践华为城。";
    const laterWei = text.lastIndexOf("为");
    const subtitles: Subtitle[] = [
        { text: "铸", beginTime: 0, endTime: 100 },
        { text: "以", beginTime: 100, endTime: 200 },
        // 前文「铸以为」的「为」在阿里云字幕里缺失
        { text: "金", beginTime: 300, endTime: 400 },
        { text: "人", beginTime: 400, endTime: 500 },
        { text: "十", beginTime: 500, endTime: 600 },
        { text: "二", beginTime: 600, endTime: 700 },
        { text: "以", beginTime: 700, endTime: 800 },
        { text: "弱", beginTime: 800, endTime: 900 },
        { text: "天", beginTime: 900, endTime: 1000 },
        { text: "下", beginTime: 1000, endTime: 1100 },
        { text: "之", beginTime: 1100, endTime: 1200 },
        { text: "民", beginTime: 1200, endTime: 1300 },
        { text: "然", beginTime: 1300, endTime: 1400 },
        { text: "后", beginTime: 1400, endTime: 1500 },
        { text: "践", beginTime: 1500, endTime: 1600 },
        { text: "华", beginTime: 1600, endTime: 1700 },
        // 这是后文「华为城」的「为」，beginIndex 却指向前文第一个「为」
        { text: "为", beginTime: 1700, endTime: 1800, beginIndex: 2, endIndex: 3 },
        { text: "城", beginTime: 1800, endTime: 1900 },
    ];

    const times = alignSubtitles(text, subtitles, 0, 2200);

    // 前文缺字幕的「为」应由相邻的「以→金」补出来
    assert.ok(times[2].startMs >= 200 && times[2].endMs <= 300);
    // 后文的「为」必须保留自己的时间
    assert.equal(times[laterWei].startMs, 1700);
    assert.equal(times[laterWei].endMs, 1800);
});

test("sanitizeTtsText 替换生僻字但保持码点数量", () => {
    const input = "床前𠮷月光";
    const output = sanitizeTtsText(input);
    assert.equal(Array.from(output.text).length, Array.from(input).length);
    assert.equal(output.replaced, 1);
    assert.equal(output.text.includes("𠮷"), false);
});

test("findCharIndexAt 二分查找", () => {
    const chars = [
        { slot: "a", char: "a", startMs: 0, endMs: 100 },
        { slot: "b", char: "b", startMs: 100, endMs: 200 },
        { slot: "c", char: "c", startMs: 200, endMs: 300 },
    ];
    assert.equal(findCharIndexAt(chars, -1), -1);
    assert.equal(findCharIndexAt(chars, 0), 0);
    assert.equal(findCharIndexAt(chars, 150), 1);
    assert.equal(findCharIndexAt(chars, 999), 2);
});
