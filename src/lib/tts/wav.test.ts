import assert from "node:assert/strict";
import test from "node:test";
import { concatWav, createWav, ensureWav, isWav, parseWav, sliceWav, wavDurationMs } from "./wav";

function makeWav(durationMs: number, value = 1000): Buffer {
    const sampleRate = 16000;
    const samples = Math.floor((durationMs * sampleRate) / 1000);
    const data = Buffer.alloc(samples * 2);
    for (let i = 0; i < samples; i += 1) data.writeInt16LE(value, i * 2);
    return createWav({ sampleRate, channels: 1, bitsPerSample: 16, data });
}

test("createWav/parseWav 往返", () => {
    const buffer = makeWav(100);
    const info = parseWav(buffer);
    assert.equal(info.sampleRate, 16000);
    assert.equal(info.channels, 1);
    assert.equal(info.bitsPerSample, 16);
    assert.equal(Math.round(wavDurationMs(buffer)), 100);
});

test("concatWav 插入静音并保持时长", () => {
    const a = makeWav(100);
    const b = makeWav(100);
    const merged = concatWav([a, b], 100);

    assert.equal(Math.round(merged.durationMs), 300);
    assert.equal(merged.sampleRate, 16000);
    assert.equal(merged.channels, 1);
    assert.equal(merged.bitsPerSample, 16);
});

test("ensureWav 给裸 PCM 补 WAV 头", () => {
    const wav = makeWav(100);
    const pcm = parseWav(wav).data;

    assert.equal(isWav(pcm), false);
    const fixed = ensureWav(pcm);
    assert.equal(isWav(fixed), true);
    assert.equal(Math.round(wavDurationMs(fixed)), 100);
});

test("ensureWav 对已有 WAV 原样返回", () => {
    const wav = makeWav(100);
    assert.equal(ensureWav(wav), wav);
});

test("sliceWav 按毫秒切片", () => {
    const source = makeWav(1000);
    const segment = sliceWav(source, 200, 500);
    assert.equal(Math.round(wavDurationMs(segment)), 300);
});

test("sliceWav 对超出范围做 clamp", () => {
    const source = makeWav(1000);
    const segment = sliceWav(source, -100, 5000);
    assert.equal(Math.round(wavDurationMs(segment)), 1000);
});
