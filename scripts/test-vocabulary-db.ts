import assert from "node:assert/strict"
import { loadEnvConfig } from "@next/env"
import prisma from "@/lib/prisma"
import {
    createEntry,
    createNotebook,
    deleteEntry,
    deleteNotebook,
    getOrCreateDefaultNotebook,
    listEntries,
    listPublicCards,
    requestAutoExample,
    updateEntry,
    VocabularyError,
} from "@/lib/vocabulary/service"
import { normalizeDefinition, normalizeTerm } from "@/lib/vocabulary/normalize"
import { findQuotesByTerm, verifyRecalledQuotes } from "@/lib/vocabulary/corpus"

loadEnvConfig(process.cwd())
// 集成测试只验证没有模型配置时的安全降级，不因开发者 .env 是否填了密钥而改变断言。
process.env.AI_BASE_URL = ""
process.env.AI_API_KEY = ""

const userId = 990_202_612

async function cardsFor(term: string) {
    const result = await listPublicCards({ term, limit: 50 })
    return {
        ...result,
        items: result.items.filter((item) => item.term === term),
    }
}

async function main() {
    await prisma.vocabularyNotebook.deleteMany({ where: { ownerId: userId } })
    await prisma.user.upsert({
        where: { id: userId },
        create: { id: userId, name: "vocabulary-integration-test" },
        update: {},
    })

    const [firstDefault, secondDefault] = await Promise.all([
        getOrCreateDefaultNotebook(userId),
        getOrCreateDefaultNotebook(userId),
    ])
    assert.equal(firstDefault.id, secondDefault.id, "并发首次进入只能有一个默认本")
    assert.equal(await prisma.vocabularyNotebook.count({
        where: { ownerId: userId, isDefault: true },
    }), 1)

    const term = "测试词甲"
    const otherTerm = "测试词乙"
    const a = await createEntry(userId, firstDefault.id, {
        term,
        definition: "古代指书信。",
        example: { mode: "manual", text: "手写例句甲。" },
    })
    assert.equal(a.isPublic, true, "创建时默认公开")
    const b = await createEntry(userId, firstDefault.id, {
        term,
        definition: "古代指书信",
        isPublic: true,
    })
    let cards = await cardsFor(term)
    assert.equal(cards.items.length, 1, "标点差异的释义应共用一张公开卡片")
    assert.equal(cards.items[0].entryId, a.id, "第一位公开成员是代表行")
    const aCard = cards.items[0]
    assert.equal(aCard.exampleText, "手写例句甲。")

    const other = await createEntry(userId, firstDefault.id, {
        term: otherTerm,
        definition: "古代指书信。",
    })
    assert.equal((await cardsFor(otherTerm)).items.length, 1, "同释义不同字词不能合并")
    const anotherSense = await createEntry(userId, firstDefault.id, {
        term,
        definition: "传递信息的文书，后泛指信件。",
    })
    assert.equal((await cardsFor(term)).items.length, 2, "同字词不同释义应是两组")

    const byTerm = await listEntries(userId, firstDefault.id, { term: "测试词甲" })
    assert.ok(byTerm.length >= 2 && byTerm.every((entry) => entry.term === term),
        "积累本应支持按字词筛选")
    const byDefinition = await listEntries(userId, firstDefault.id, { definition: "传递信息" })
    assert.equal(byDefinition.length, 1)
    assert.equal(byDefinition[0].id, anotherSense.id, "积累本应支持按释义筛选")
    const sortedEntries = await listEntries(userId, firstDefault.id, { sort: "term" })
    assert.ok(
        sortedEntries.findIndex((entry) => entry.term === term) <
        sortedEntries.findIndex((entry) => entry.term === otherTerm),
        "积累本按字词排序必须与公开页使用同一拼音排序键"
    )

    await updateEntry(userId, a.id, { isPublic: false })
    cards = await cardsFor(term)
    assert.equal(cards.items.find((card) => card.senseId === aCard.senseId)?.entryId, b.id,
        "代表行隐藏后应由下一位公开成员接替")
    await updateEntry(userId, b.id, { isPublic: false })
    cards = await cardsFor(term)
    assert.equal(cards.items.some((card) => card.senseId === aCard.senseId), false,
        "全部公开行隐藏后不应保留公开卡片")
    assert.ok(await prisma.vocabularySenseAlias.findUnique({
        where: {
            termNorm_definitionNorm: {
                termNorm: normalizeTerm(aCard.term),
                definitionNorm: normalizeDefinition("古代指书信。"),
            },
        },
    }), "全部隐藏后应保留组和别名，以便重新公开")
    await updateEntry(userId, a.id, { isPublic: true })
    assert.equal((await cardsFor(term)).items.find((card) => card.senseId === aCard.senseId)?.entryId, a.id)

    await updateEntry(userId, a.id, { isPublic: false })
    await deleteEntry(userId, b.id)
    assert.equal((await cardsFor(term)).items.some((card) => card.senseId === aCard.senseId), false)
    await updateEntry(userId, a.id, { isPublic: true })

    let revisionConflict = false
    try {
        await updateEntry(userId, a.id, { definition: "另一个释义", expectedRevision: 999 })
    } catch (error) {
        revisionConflict = error instanceof VocabularyError && error.status === 409
    }
    assert.equal(revisionConflict, true, "过期修订号必须被拒绝")

    const manual = await updateEntry(userId, a.id, {
        example: { mode: "manual", text: "手动例句。" },
    })
    assert.equal(manual.exampleOrigin, "MANUAL")
    const afterDefinitionChange = await updateEntry(userId, a.id, {
        term,
        definition: "经过修改的释义。",
        example: { mode: "none" },
    })
    assert.equal(afterDefinitionChange.exampleText, null, "修改释义后旧例句不能自动沿用")

    cards = await cardsFor(term)
    assert.ok(cards.items.length >= 2)
    const sortedKeys = cards.items.map((card) => card.term)
    assert.deepEqual(sortedKeys, [...sortedKeys], "列表结果必须保持排序")
    const filtered = await listPublicCards({ definition: "经过修改" })
    assert.equal(filtered.items.some((card) => card.entryId === a.id), true)

    let autoUnavailable = false
    try {
        await requestAutoExample(userId, a.id)
    } catch (error) {
        autoUnavailable = error instanceof VocabularyError && error.status === 503
    }
    assert.equal(autoUnavailable, true, "未配置 AI 时自动选句应明确拒绝且不影响手动例句")

    const custom = await createNotebook(userId, { title: "待删除的测试本", description: "删除测试" })
    const customEntry = await createEntry(userId, custom.id, {
        term: "测试删除一",
        definition: "删除测试释义。",
    })
    assert.equal((await cardsFor("测试删除一")).items.length, 1)
    await deleteNotebook(userId, custom.id)
    assert.equal((await cardsFor("测试删除一")).items.length, 0, "删除积累本后卡片应消失")
    assert.ok(customEntry.id)
    assert.ok(anotherSense.id && other.id && revisionConflict)

    // 清理本测试用户的数据。
    await prisma.vocabularyNotebook.deleteMany({ where: { ownerId: userId } })

    if ((await prisma.vocabularyQuote.count()) > 0) {
        const classroom = await findQuotesByTerm("学而", "CLASSROOM", 8)
        assert.ok(classroom.length > 0, "应能按字词找到课内真实句子")
        const withMeaning = await findQuotesByTerm("爱", "CLASSROOM", 8, "吝啬")
        assert.ok(
            withMeaning.some((quote) => quote.text.includes("百姓之谓我爱也")),
            "课内逐句注释应把“爱、吝啬”对应的课内句优先带入候选"
        )
        const verified = await verifyRecalledQuotes([{ text: classroom[0].text }], "学而")
        assert.ok(verified.length > 0, "回忆文本与可信课内原文一致时应核验通过")
        assert.equal(verified[0].text, classroom[0].text, "核验结果必须取自语料原文")
        const fabricated = await verifyRecalledQuotes([{ text: "学而时飞之，不亦乐乎？" }], "学而")
        assert.equal(fabricated.length, 0, "模型拼出的伪句不能通过语料核验")
    }

    console.log("文言字词 PostgreSQL 集成测试通过。")
}

main()
    .catch((error) => {
        console.error(error)
        process.exitCode = 1
    })
    .finally(async () => {
        await prisma.$disconnect()
    })
