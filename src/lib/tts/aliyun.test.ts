import assert from "node:assert/strict";
import test from "node:test";
import { getAliyunVoice, getNlsToken, hasAliyunConfig } from "./aliyun";

test("未配置 AccessKey 时 hasAliyunConfig 为 false", () => {
    const oldId = process.env.ALIYUN_ACCESS_KEY_ID;
    const oldSecret = process.env.ALIYUN_ACCESS_KEY_SECRET;
    const oldAppKey = process.env.NLS_APP_KEY;

    delete process.env.ALIYUN_ACCESS_KEY_ID;
    delete process.env.ALIYUN_ACCESS_KEY_SECRET;
    delete process.env.NLS_APP_KEY;

    assert.equal(hasAliyunConfig(), false);

    process.env.ALIYUN_ACCESS_KEY_ID = oldId;
    process.env.ALIYUN_ACCESS_KEY_SECRET = oldSecret;
    process.env.NLS_APP_KEY = oldAppKey;
});

test("未配置 AccessKey 时 getNlsToken 抛出 unconfigured", async () => {
    const oldId = process.env.ALIYUN_ACCESS_KEY_ID;
    const oldSecret = process.env.ALIYUN_ACCESS_KEY_SECRET;
    delete process.env.ALIYUN_ACCESS_KEY_ID;
    delete process.env.ALIYUN_ACCESS_KEY_SECRET;

    await assert.rejects(
        getNlsToken(true),
        (error: unknown) => (error as { code?: string }).code === "unconfigured",
    );

    process.env.ALIYUN_ACCESS_KEY_ID = oldId;
    process.env.ALIYUN_ACCESS_KEY_SECRET = oldSecret;
});

test("默认音色可被环境变量覆盖", () => {
    const oldVoice = process.env.NLS_TTS_VOICE;
    delete process.env.NLS_TTS_VOICE;
    assert.equal(getAliyunVoice(), "siyue");
    process.env.NLS_TTS_VOICE = "aixia";
    assert.equal(getAliyunVoice(), "aixia");
    process.env.NLS_TTS_VOICE = oldVoice;
});
