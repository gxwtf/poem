import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import test from "node:test";
import { generateArticleAsset, inspectArticleAsset } from "./generate";
import { mockStats, synthesizeMock } from "./mock";
import { getArticleDataPaths, readStoredAsset } from "./store";
import { TtsError } from "./types";

const dataDir = path.join(process.cwd(), ".tmp-tts-generate-data");
const synthesize = async (text: string) => synthesizeMock(text);
process.env.TTS_DATA_DIR = dataDir;
delete process.env.ALIYUN_ACCESS_KEY_ID;
delete process.env.ALIYUN_ACCESS_KEY_SECRET;
delete process.env.NLS_APP_KEY;

test.beforeEach(async () => {
    await fs.rm(dataDir, { recursive: true, force: true });
    mockStats.calls = 0;
});

test.afterEach(async () => {
    await fs.rm(dataDir, { recursive: true, force: true });
});

test("批量生成写入数据目录；已有最新数据默认跳过，force 才重新生成", async () => {
    const first = await generateArticleAsset({
        version: "junior",
        title: "春望",
        voice: "siyue",
        synthesize,
    });
    assert.equal(first.generated, true);
    assert.equal(mockStats.calls, 1);
    assert.match(first.asset.audioHash, /^[a-f0-9]{64}$/);

    const inspected = await inspectArticleAsset({ version: "junior", title: "春望", voice: "siyue" });
    assert.equal(inspected.state, "ready");

    const second = await generateArticleAsset({
        version: "junior",
        title: "春望",
        voice: "siyue",
        synthesize,
    });
    assert.equal(second.generated, false);
    assert.equal(second.asset.key, first.asset.key);
    assert.equal(mockStats.calls, 1);

    const forced = await generateArticleAsset({
        version: "junior",
        title: "春望",
        voice: "siyue",
        synthesize,
        force: true,
    });
    assert.equal(forced.generated, true);
    assert.equal(mockStats.calls, 2);
});

test("force 重新生成产生不同音频内容时 key 与 audioHash 一起变化", async () => {
    let calls = 0;
    const changingSynthesize = async (text: string) => {
        const result = synthesizeMock(text);
        calls += 1;
        if (calls > 1) {
            // 改一个 PCM 采样字节，格式与时长不变、内容 hash 变化
            result.wav[result.wav.length - 10] ^= 0xff;
        }
        return result;
    };

    const first = await generateArticleAsset({
        version: "junior",
        title: "春望",
        voice: "siyue",
        synthesize: changingSynthesize,
    });
    const second = await generateArticleAsset({
        version: "junior",
        title: "春望",
        voice: "siyue",
        synthesize: changingSynthesize,
        force: true,
    });

    assert.equal(second.generated, true);
    assert.notEqual(second.asset.audioHash, first.asset.audioHash);
    assert.notEqual(second.asset.key, first.asset.key);
    const stored = await readStoredAsset("junior", "春望");
    assert.equal(stored?.key, second.asset.key);
});

test("缺少数据时 inspect 返回 missing 且不调用 TTS", async () => {
    const info = await inspectArticleAsset({ version: "junior", title: "春望", voice: "siyue" });
    assert.equal(info.state, "missing");
    assert.equal(info.asset, null);
    assert.equal(mockStats.calls, 0);
});

test("已有 WAV 损坏时不跳过，会重新生成", async () => {
    await generateArticleAsset({
        version: "junior",
        title: "春望",
        voice: "siyue",
        synthesize,
    });
    const { wavPath } = getArticleDataPaths("junior", "春望");
    await fs.writeFile(wavPath, Buffer.alloc(44, 0x41));

    const inspected = await inspectArticleAsset({ version: "junior", title: "春望", voice: "siyue" });
    assert.equal(inspected.state, "stale");

    const regenerated = await generateArticleAsset({
        version: "junior",
        title: "春望",
        voice: "siyue",
        synthesize,
    });
    assert.equal(regenerated.generated, true);
    assert.equal(mockStats.calls, 2);
    const after = await inspectArticleAsset({ version: "junior", title: "春望", voice: "siyue" });
    assert.equal(after.state, "ready");
});

test("音色变化后旧数据视为 stale 并会重新生成", async () => {
    await generateArticleAsset({
        version: "junior",
        title: "春望",
        voice: "siyue",
        synthesize,
    });
    const info = await inspectArticleAsset({ version: "junior", title: "春望", voice: "aixia" });
    assert.equal(info.state, "stale");

    const regenerated = await generateArticleAsset({
        version: "junior",
        title: "春望",
        voice: "aixia",
        synthesize,
    });
    assert.equal(regenerated.generated, true);
    assert.equal(regenerated.asset.voice, "aixia");

    const after = await inspectArticleAsset({ version: "junior", title: "春望", voice: "aixia" });
    assert.equal(after.state, "ready");
});

test("合成时间数据缺失/偏短/非法时拒绝写入", async () => {
    const shortTimes = async (text: string) => {
        const result = synthesizeMock(text);
        return { ...result, times: result.times.slice(0, -1) };
    };
    await assert.rejects(
        generateArticleAsset({
            version: "junior",
            title: "春望",
            voice: "siyue",
            synthesize: shortTimes,
        }),
        (error: unknown) => error instanceof TtsError && error.code === "tts_failed",
    );

    const badTime = async (text: string) => {
        const result = synthesizeMock(text);
        const times = result.times.map((item) => ({ ...item }));
        times[1].startMs = times[0].startMs - 1;
        return { ...result, times };
    };
    await assert.rejects(
        generateArticleAsset({
            version: "junior",
            title: "春望",
            voice: "siyue",
            synthesize: badTime,
        }),
        (error: unknown) => error instanceof TtsError && error.code === "tts_failed",
    );

    const nanTime = async (text: string) => {
        const result = synthesizeMock(text);
        const times = result.times.map((item) => ({ ...item }));
        times[0].endMs = Number.NaN;
        return { ...result, times };
    };
    await assert.rejects(
        generateArticleAsset({
            version: "junior",
            title: "春望",
            voice: "siyue",
            synthesize: nanTime,
        }),
        (error: unknown) => error instanceof TtsError && error.code === "tts_failed",
    );

    assert.equal(await readStoredAsset("junior", "春望"), null);
});
