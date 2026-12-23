/*
 * 最小 WAV 工具：只处理朗读模式需要的 PCM WAV。
 *
 * 阿里云和 mock 都返回 16kHz/16bit/单声道 WAV；这里不引入第三方音频库，
 * 避免在 Next 服务端构建里增加原生依赖。
 */

import { CHUNK_GAP_MS } from "./types";

export type WavInfo = {
    audioFormat: number;
    sampleRate: number;
    channels: number;
    bitsPerSample: number;
    data: Buffer;
};

export type WavMeta = {
    sampleRate: number;
    channels: number;
    bitsPerSample: number;
};

function readChunkId(buffer: Buffer, offset: number): string {
    return buffer.toString("ascii", offset, offset + 4);
}

/** 解析 RIFF/WAVE，返回 fmt 与 data 信息 */
export function parseWav(buffer: Buffer): WavInfo {
    if (buffer.length < 44 || readChunkId(buffer, 0) !== "RIFF" || readChunkId(buffer, 8) !== "WAVE") {
        throw new Error("不是合法的 WAV 文件");
    }

    let offset = 12;
    let audioFormat = 0;
    let sampleRate = 0;
    let channels = 0;
    let bitsPerSample = 0;
    let data: Buffer | null = null;

    while (offset + 8 <= buffer.length) {
        const id = readChunkId(buffer, offset);
        const size = buffer.readUInt32LE(offset + 4);
        const bodyStart = offset + 8;
        const bodyEnd = Math.min(buffer.length, bodyStart + size);

        if (id === "fmt " && size >= 16) {
            audioFormat = buffer.readUInt16LE(bodyStart);
            channels = buffer.readUInt16LE(bodyStart + 2);
            sampleRate = buffer.readUInt32LE(bodyStart + 4);
            bitsPerSample = buffer.readUInt16LE(bodyStart + 14);

            // WAVE_FORMAT_EXTENSIBLE：真正的格式在 SubFormat 的前两个字节
            if (audioFormat === 0xfffe && size >= 40) {
                audioFormat = buffer.readUInt16LE(bodyStart + 24);
            }
        } else if (id === "data") {
            data = buffer.subarray(bodyStart, bodyEnd);
        }

        // chunk 以 2 字节对齐
        offset = bodyStart + size + (size % 2);
    }

    if (!data || !sampleRate || !channels || !bitsPerSample) {
        throw new Error("WAV 缺少 fmt/data 块");
    }
    if (audioFormat !== 1) {
        throw new Error(`不支持的 WAV 编码（audioFormat=${audioFormat}），只接受 PCM`);
    }

    return { audioFormat, sampleRate, channels, bitsPerSample, data };
}

export function wavMeta(buffer: Buffer): WavMeta {
    const info = parseWav(buffer);
    return {
        sampleRate: info.sampleRate,
        channels: info.channels,
        bitsPerSample: info.bitsPerSample,
    };
}

export function msToBytes(ms: number, sampleRate: number, channels: number, bitsPerSample: number): number {
    return Math.floor((ms * sampleRate * channels * bitsPerSample) / 8 / 1000);
}

export function wavDurationMs(buffer: Buffer): number {
    const info = parseWav(buffer);
    const bytesPerSecond = info.sampleRate * info.channels * (info.bitsPerSample / 8);
    return (info.data.length / bytesPerSecond) * 1000;
}

/** 是否已经带 RIFF/WAVE 头 */
export function isWav(buffer: Buffer): boolean {
    return (
        buffer.length >= 12
        && readChunkId(buffer, 0) === "RIFF"
        && readChunkId(buffer, 8) === "WAVE"
    );
}

/**
 * 把「裸 PCM」补成标准 WAV；已经是 WAV 则原样返回。
 *
 * 阿里云 NLS 的短文本合成在 `format: "wav"` 下，部分 SDK/网关版本返回的是
 * 没有 44 字节头的裸 PCM（16kHz/16bit/单声道）。直接交给 parseWav 会报
 * 「不是合法的 WAV 文件」，所以合成层统一过一遍这里。
 */
export function ensureWav(
    buffer: Buffer,
    meta: WavMeta = { sampleRate: 16000, channels: 1, bitsPerSample: 16 },
): Buffer {
    return isWav(buffer) ? buffer : createWav({ ...meta, data: buffer });
}

/** 用 PCM data 重新生成标准 44 字节头的 WAV */
export function createWav(info: WavMeta & { data: Buffer }): Buffer {
    const { sampleRate, channels, bitsPerSample, data } = info;
    const blockAlign = channels * (bitsPerSample / 8);
    const byteRate = sampleRate * blockAlign;
    const header = Buffer.alloc(44);

    header.write("RIFF", 0, "ascii");
    header.writeUInt32LE(36 + data.length, 4);
    header.write("WAVE", 8, "ascii");
    header.write("fmt ", 12, "ascii");
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20); // PCM
    header.writeUInt16LE(channels, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(byteRate, 28);
    header.writeUInt16LE(blockAlign, 32);
    header.writeUInt16LE(bitsPerSample, 34);
    header.write("data", 36, "ascii");
    header.writeUInt32LE(data.length, 40);

    return Buffer.concat([header, data]);
}

/**
 * 拼接多段 WAV，块之间插入 gapMs 静音。
 * 所有块的采样率/声道/位深必须一致。
 */
export function concatWav(
    buffers: Buffer[],
    gapMs = CHUNK_GAP_MS,
): { buffer: Buffer; durationMs: number; sampleRate: number; channels: number; bitsPerSample: number } {
    if (buffers.length === 0) throw new Error("没有可拼接的音频");

    const parsed = buffers.map(parseWav);
    const first = parsed[0];
    for (const item of parsed) {
        if (
            item.sampleRate !== first.sampleRate
            || item.channels !== first.channels
            || item.bitsPerSample !== first.bitsPerSample
        ) {
            throw new Error("待拼接的 WAV 格式不一致");
        }
    }

    const silenceBytes = msToBytes(gapMs, first.sampleRate, first.channels, first.bitsPerSample);
    const silence = Buffer.alloc(silenceBytes);
    const parts: Buffer[] = [];

    parsed.forEach((item, index) => {
        if (index > 0 && silenceBytes > 0) parts.push(silence);
        parts.push(item.data);
    });

    const data = Buffer.concat(parts);
    const buffer = createWav({
        sampleRate: first.sampleRate,
        channels: first.channels,
        bitsPerSample: first.bitsPerSample,
        data,
    });

    return {
        buffer,
        durationMs: wavDurationMs(buffer),
        sampleRate: first.sampleRate,
        channels: first.channels,
        bitsPerSample: first.bitsPerSample,
    };
}

/**
 * 按毫秒切出 [startMs, endMs) 的片段，返回独立 WAV。
 * 两端加 8ms 淡入淡出，减少任意位置剪切造成的爆音。
 */
export function sliceWav(source: Buffer, startMs: number, endMs: number): Buffer {
    const info = parseWav(source);
    const bytesPerMs = (info.sampleRate * info.channels * info.bitsPerSample) / 8 / 1000;
    const totalMs = info.data.length / bytesPerMs;

    const start = Math.max(0, Math.min(startMs, totalMs));
    const end = Math.max(start, Math.min(endMs, totalMs));

    let startByte = Math.floor(start * bytesPerMs);
    let endByte = Math.ceil(end * bytesPerMs);

    // 对齐到采样帧，避免半采样
    const frameBytes = Math.max(1, info.channels * Math.floor(info.bitsPerSample / 8));
    startByte = Math.floor(startByte / frameBytes) * frameBytes;
    endByte = Math.ceil(endByte / frameBytes) * frameBytes;
    endByte = Math.min(endByte, info.data.length);

    if (endByte <= startByte) {
        return createWav({
            sampleRate: info.sampleRate,
            channels: info.channels,
            bitsPerSample: info.bitsPerSample,
            data: Buffer.alloc(0),
        });
    }

    const data = Buffer.from(info.data.subarray(startByte, endByte));

    // 16bit PCM 才做淡入淡出
    if (info.bitsPerSample === 16) {
        const frameCount = Math.floor(data.length / frameBytes);
        const fadeFrames = Math.min(frameCount, Math.floor((8 * info.sampleRate) / 1000));
        for (let i = 0; i < fadeFrames; i += 1) {
            const gain = i / fadeFrames;
            for (let channel = 0; channel < info.channels; channel += 1) {
                const offset = (i * info.channels + channel) * 2;
                const value = data.readInt16LE(offset);
                data.writeInt16LE(Math.round(value * gain), offset);
            }
        }
        for (let i = 0; i < fadeFrames; i += 1) {
            const gain = i / fadeFrames;
            const frame = frameCount - 1 - i;
            for (let channel = 0; channel < info.channels; channel += 1) {
                const offset = (frame * info.channels + channel) * 2;
                const value = data.readInt16LE(offset);
                data.writeInt16LE(Math.round(value * gain), offset);
            }
        }
    }

    return createWav({
        sampleRate: info.sampleRate,
        channels: info.channels,
        bitsPerSample: info.bitsPerSample,
        data,
    });
}
