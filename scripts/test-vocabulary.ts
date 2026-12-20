import assert from "node:assert/strict"
import { loadEnvConfig } from "@next/env"
import { asCitation } from "@/lib/vocabulary/model"
import {
    buildTermSortKey,
    cleanDisplayText,
    normalizeDefinition,
    normalizeForQuote,
    normalizeTerm,
} from "@/lib/vocabulary/normalize"

assert.equal(normalizeTerm("  学 而 "), "学而")
assert.equal(normalizeTerm("ABC"), normalizeTerm("abc"))
assert.equal(normalizeTerm("说"), normalizeTerm("说"))
assert.notEqual(normalizeTerm("说"), normalizeTerm("悦"), "不同字词不能被规范键合并")

assert.equal(normalizeDefinition("古代指书信。"), normalizeDefinition(" 古代指书信 "))
assert.equal(normalizeDefinition("古代指书信。"), normalizeDefinition("古代指书信"))
assert.equal(normalizeDefinition("Ａ，Ｂ"), normalizeDefinition("a,b"))
assert.notEqual(normalizeDefinition("不，是。"), normalizeDefinition("不是。"), "不能删除内部否定或标点")
assert.notEqual(normalizeDefinition("舒服"), normalizeDefinition("不舒服"), "不能删除否定词")
assert.equal(normalizeDefinition("书信"), normalizeDefinition("书　信"))

assert.equal(normalizeForQuote("子曰：“学而时习之，不亦说乎？”"), "子曰学而时习之不亦说乎")
assert.equal(normalizeForQuote("《论语·学而》"), "论语学而")
assert.notEqual(normalizeForQuote("说"), normalizeForQuote("悦"))

const pinyinA = buildTermSortKey("山")
const pinyinB = buildTermSortKey("水")
assert.ok(pinyinA.localeCompare(pinyinB) < 0, "拼音排序键应给出稳定顺序")
assert.equal(buildTermSortKey("银行"), buildTermSortKey("银行"))
assert.notEqual(buildTermSortKey("银行"), buildTermSortKey("很行"))

assert.equal(cleanDisplayText("　原文。 "), "原文。")
assert.equal(
    asCitation({
        quoteId: "q1",
        tier: "CLASSROOM",
        work: "劝学",
        locator: "第1段",
        text: "原文",
    })?.work,
    "劝学"
)
assert.equal(asCitation({ quoteId: "q1", tier: "MODEL", work: "x", locator: "y", text: "z" }), null)

// 单元测试不读取真实 AI 配置，也不发网络请求。
loadEnvConfig(process.cwd())
process.env.AI_BASE_URL = ""
process.env.AI_API_KEY = ""

console.log("文言字词规范化和引文校验测试通过。")
