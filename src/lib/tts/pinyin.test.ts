import assert from "node:assert/strict";
import test from "node:test";
import { buildPinyinHints, buildSsml, pinyinHintFor, toNumberedPinyin } from "./pinyin";
import type { Cell } from "./types";

function cell(char: string, pinyin?: string): Cell {
    return { slot: "p0-s0-0", char, pinyin, para: 0, sentence: 0, index: 0 };
}

test("toNumberedPinyin 把带调拼音转成数字声调", () => {
    assert.equal(toNumberedPinyin("mò"), "mo4");
    assert.equal(toNumberedPinyin("qín"), "qin2");
    assert.equal(toNumberedPinyin("nǚ"), "nv3");
    assert.equal(toNumberedPinyin("nüè"), "nve4");
    assert.equal(toNumberedPinyin("lüè"), "lve4");
    assert.equal(toNumberedPinyin("nü"), "nv5");
    assert.equal(toNumberedPinyin("ma"), "ma5");
    assert.equal(toNumberedPinyin("guòQián"), null);
    assert.equal(toNumberedPinyin("intercross"), null);
});

test("pinyinHintFor 识别多音字/通假字", () => {
    assert.equal(pinyinHintFor("没", "mò"), "mo4");
    assert.equal(pinyinHintFor("从", "zòng"), "zong4");
    assert.equal(pinyinHintFor("景", "yǐng"), "ying3");
    assert.equal(pinyinHintFor("有", "yòu"), "you4");
    assert.equal(pinyinHintFor("据", "jù"), null);
    assert.equal(pinyinHintFor("秦", "qín"), null);
    assert.equal(pinyinHintFor("，", "　"), null);
});

test("buildPinyinHints 与字格等长且只提示歧义字", () => {
    const hints = buildPinyinHints([
        cell("孝", "xiào"),
        cell("公", "gōng"),
        cell("既", "jì"),
        cell("没", "mò"),
    ]);
    assert.equal(hints.length, 4);
    assert.equal(hints[3], "mo4");
    assert.equal(hints.filter(Boolean).length, 1);
});

test("buildSsml 用 phoneme 标签携带拼音并转义 XML", () => {
    const ssml = buildSsml("没&", ["mo4", null]);
    assert.ok(ssml.startsWith("<speak>"));
    assert.ok(ssml.includes('<phoneme alphabet="py" ph="mo4">没</phoneme>'));
    assert.ok(ssml.includes("&amp;"));
    assert.ok(ssml.endsWith("</speak>"));
});

test("buildSsml 没有提示时保持纯文本", () => {
    assert.equal(buildSsml("秦孝公", [null, null, null]), "秦孝公");
});
