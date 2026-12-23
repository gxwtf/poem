/*
 * 本地/自动化测试用的 mock TTS。
 *
 * 生成一段 16kHz/16bit/单声道 WAV：每个字 260ms，其中开头 200ms 静音、
 * 60ms 低音量 660Hz 短音，用来肉眼/耳朵确认「字与音频同步」。
 * 时间戳与音频严格一致，不需要任何外部 Key。
 */

import { TtsError } from "./types";
import type { CharTime } from "./text";
import { createWav, msToBytes } from "./wav";

const SAMPLE_RATE = 16000;
const CHANNELS = 1;
const BITS = 16;
const LEAD_MS = 200;
const PER_CHAR_MS = 260;
const CHAR_SOUND_MS = 200;
const BEEP_MS = 60;
const TAIL_MS = 300;
const FREQUENCY = 660;
const AMPLITUDE = 0.06;

export const mockStats = {
    calls: 0,
};

function writeBeep(data: Buffer, startMs: number, durationMs: number): void {
    const startSample = Math.floor((startMs * SAMPLE_RATE) / 1000);
    const sampleCount = Math.floor((durationMs * SAMPLE_RATE) / 1000);
    const fadeSamples = Math.max(1, Math.floor((5 * SAMPLE_RATE) / 1000));

    for (let i = 0; i < sampleCount; i += 1) {
        const index = startSample + i;
        if (index * 2 + 1 >= data.length) break;

        let gain = 1;
        if (i < fadeSamples) gain = i / fadeSamples;
        else if (i > sampleCount - fadeSamples) gain = (sampleCount - i) / fadeSamples;

        const value = Math.sin((2 * Math.PI * FREQUENCY * i) / SAMPLE_RATE) * AMPLITUDE * gain;
        data.writeInt16LE(Math.round(value * 32767), index * 2);
    }
}

export function synthesizeMock(text: string): {
    wav: Buffer;
    durationMs: number;
    sampleRate: number;
    channels: number;
    bitsPerSample: number;
    times: CharTime[];
} {
    mockStats.calls += 1;

    const chars = Array.from(text);
    if (chars.length === 0) {
        throw new TtsError("invalid_range", "没有可朗读的文本。");
    }

    const durationMs = LEAD_MS + chars.length * PER_CHAR_MS + TAIL_MS;
    const data = Buffer.alloc(msToBytes(durationMs, SAMPLE_RATE, CHANNELS, BITS));

    const times: CharTime[] = [];
    chars.forEach((_, index) => {
        const startMs = LEAD_MS + index * PER_CHAR_MS;
        writeBeep(data, startMs, BEEP_MS);
        times.push({
            startMs,
            endMs: startMs + CHAR_SOUND_MS,
        });
    });

    return {
        wav: createWav({
            sampleRate: SAMPLE_RATE,
            channels: CHANNELS,
            bitsPerSample: BITS,
            data,
        }),
        durationMs,
        sampleRate: SAMPLE_RATE,
        channels: CHANNELS,
        bitsPerSample: BITS,
        times,
    };
}
