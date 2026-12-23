import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import test from "node:test";
import { prepareReadingRequest } from "./prepare";
import { seedStoredArticle } from "./test-fixtures";

const dataDir = path.join(process.cwd(), ".tmp-tts-prepare-data");
process.env.TTS_DATA_DIR = dataDir;
delete process.env.ALIYUN_ACCESS_KEY_ID;
delete process.env.ALIYUN_ACCESS_KEY_SECRET;
delete process.env.NLS_APP_KEY;

test.beforeEach(async () => {
    await fs.rm(dataDir, { recursive: true, force: true });
});

test.afterEach(async () => {
    await fs.rm(dataDir, { recursive: true, force: true });
});

test("合法请求返回本地音频地址与区间时长", async () => {
    await seedStoredArticle("junior", "春望");
    process.env.TTS_RATE_LIMIT_PER_HOUR = "0";

    const result = await prepareReadingRequest(
        {
            version: "junior",
            title: "春望",
            startSlot: "p0-s0-0",
            endSlot: "p0-s0-4",
        },
        "127.0.0.1",
    );

    assert.equal(result.ok, true);
    assert.ok(result.ok);
    const encodedTitle = encodeURIComponent("春望");
    assert.match(
        result.asset.audioUrl,
        new RegExp(`^/api/tts/audio/junior/${encodedTitle}\\?v=[a-f0-9]{32}&startMs=\\d+&endMs=\\d+$`),
    );
    assert.ok(result.asset.durationMs > 0);
    assert.ok(result.asset.chars.length > 0);
});

test("未预生成音频时返回 no_audio 与提示文案", async () => {
    process.env.TTS_RATE_LIMIT_PER_HOUR = "0";
    const result = await prepareReadingRequest(
        {
            version: "junior",
            title: "春望",
            startSlot: "p0-s0-0",
            endSlot: "p0-s0-4",
        },
        "127.0.0.4",
    );

    assert.equal(result.ok, false);
    assert.ok(!result.ok);
    assert.equal(result.code, "no_audio");
    assert.equal(result.message, "本篇暂无音频");
});

test("缺字段返回 invalid_range 而不是抛错", async () => {
    process.env.TTS_RATE_LIMIT_PER_HOUR = "0";
    const result = await prepareReadingRequest({} as never, "127.0.0.2");
    assert.equal(result.ok, false);
    assert.ok(!result.ok);
    assert.equal(result.code, "invalid_range");
});

test("超过每小时限流返回 rate_limited", async () => {
    await seedStoredArticle("junior", "春望");
    process.env.TTS_RATE_LIMIT_PER_HOUR = "1";
    const input = {
        version: "junior",
        title: "春望",
        startSlot: "p0-s0-0",
        endSlot: "p0-s0-4",
    };

    const first = await prepareReadingRequest(input, "127.0.0.9");
    assert.equal(first.ok, true);
    const second = await prepareReadingRequest(input, "127.0.0.9");
    assert.equal(second.ok, false);
    assert.ok(!second.ok);
    assert.equal(second.code, "rate_limited");

    process.env.TTS_RATE_LIMIT_PER_HOUR = "0";
});
