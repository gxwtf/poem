import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import test from "node:test";
import { getArticleDataPaths } from "./store";
import { getReadingSegment, hasReadingAudio } from "./service";
import { seedStoredArticle } from "./test-fixtures";
import { TtsError } from "./types";

const dataDir = path.join(process.cwd(), ".tmp-tts-service-data");
process.env.TTS_DATA_DIR = dataDir;
delete process.env.ALIYUN_ACCESS_KEY_ID;
delete process.env.ALIYUN_ACCESS_KEY_SECRET;
delete process.env.NLS_APP_KEY;
delete process.env.TTS_PROVIDER;

test.beforeEach(async () => {
    await fs.rm(dataDir, { recursive: true, force: true });
});

test.afterEach(async () => {
    await fs.rm(dataDir, { recursive: true, force: true });
});

test("有预生成数据时直接返回区间音频地址，不需要任何 API Key", async () => {
    const asset = await seedStoredArticle("junior", "春望");
    assert.equal(await hasReadingAudio("junior", "春望"), true);

    const cells = asset.chars;
    const full = await getReadingSegment({
        version: "junior",
        title: "春望",
        startSlot: cells[0].slot,
        endSlot: cells[cells.length - 1].slot,
    });
    assert.equal(full.key, asset.key);
    assert.ok(full.chars.length > 0);
    assert.ok(full.durationMs > 0);
    assert.ok(full.offsetMs >= 0);
    const encodedTitle = encodeURIComponent("春望");
    assert.match(
        full.audioUrl,
        new RegExp(`^/api/tts/audio/junior/${encodedTitle}\\?v=${asset.key}&startMs=\\d+&endMs=\\d+$`),
    );

    const partial = await getReadingSegment({
        version: "junior",
        title: "春望",
        startSlot: cells[0].slot,
        endSlot: cells[4].slot,
    });
    assert.ok(partial.chars.length > 0);
    assert.ok(partial.durationMs <= full.durationMs);
});

test("未预生成音频时提示本篇暂无音频", async () => {
    assert.equal(await hasReadingAudio("junior", "春望"), false);

    await assert.rejects(
        getReadingSegment({
            version: "junior",
            title: "春望",
            startSlot: "p0-s0-0",
            endSlot: "p0-s0-4",
        }),
        (error: unknown) => error instanceof TtsError
            && error.code === "no_audio"
            && error.message === "本篇暂无音频",
    );
});

test("清单与当前正文 hash 不一致时视为没有音频", async () => {
    await seedStoredArticle("junior", "春望");
    const { jsonPath } = getArticleDataPaths("junior", "春望");
    const manifest = JSON.parse(await fs.readFile(jsonPath, "utf8")) as { textHash: string };
    manifest.textHash = "0".repeat(64);
    await fs.writeFile(jsonPath, JSON.stringify(manifest), "utf8");

    assert.equal(await hasReadingAudio("junior", "春望"), false);
    await assert.rejects(
        getReadingSegment({
            version: "junior",
            title: "春望",
            startSlot: "p0-s0-0",
            endSlot: "p0-s0-4",
        }),
        (error: unknown) => error instanceof TtsError && error.code === "no_audio",
    );
});

test("只调整句/段切分导致 slot 不一致时视为没有音频", async () => {
    await seedStoredArticle("junior", "春望");
    const { jsonPath } = getArticleDataPaths("junior", "春望");
    const manifest = JSON.parse(await fs.readFile(jsonPath, "utf8")) as {
        chars: { slot: string }[];
    };
    manifest.chars[0].slot = "p9-s9-0";
    await fs.writeFile(jsonPath, JSON.stringify(manifest), "utf8");

    assert.equal(await hasReadingAudio("junior", "春望"), false);
});

test("WAV 截断或头部损坏时视为没有音频", async () => {
    await seedStoredArticle("junior", "春望");
    const { wavPath } = getArticleDataPaths("junior", "春望");
    const original = await fs.readFile(wavPath);

    // 截断：保留合法 RIFF 头但数据不足，时长与清单不一致
    await fs.writeFile(wavPath, original.subarray(0, 1000));
    assert.equal(await hasReadingAudio("junior", "春望"), false);

    // 44 字节非法头
    await fs.writeFile(wavPath, Buffer.alloc(44, 0x41));
    assert.equal(await hasReadingAudio("junior", "春望"), false);

    // 内容被改写：audioHash 不匹配
    const tampered = Buffer.from(original);
    tampered[tampered.length - 10] ^= 0xff;
    await fs.writeFile(wavPath, tampered);
    assert.equal(await hasReadingAudio("junior", "春望"), false);

    // 恢复后重新可用
    await fs.writeFile(wavPath, original);
    assert.equal(await hasReadingAudio("junior", "春望"), true);
});

test("区间反序时自动交换并吸附标点", async () => {
    const asset = await seedStoredArticle("junior", "春望");
    const cells = asset.chars;
    const segment = await getReadingSegment({
        version: "junior",
        title: "春望",
        startSlot: cells[cells.length - 1].slot,
        endSlot: cells[0].slot,
    });

    assert.ok(segment.chars.length > 0);
    assert.equal(segment.chars[0].slot, cells[0].slot);
});
