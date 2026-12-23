/*
 * 朗读音频路由（只读 data/tts 中预生成的本地数据，不调用 TTS）。
 *
 *   GET /api/tts/audio/{version}/{title}?v={key}                  整篇 WAV
 *   GET /api/tts/audio/{version}/{title}?v={key}&startMs=&endMs=   从整篇 WAV 切出的区间 WAV
 *
 * v 为清单 key（包含 WAV 内容 hash）：必须与当前清单一致，否则 404；
 * 重新生成音频后 key 变化，URL 与 ETag 一起变化，浏览器/代理不会命中旧缓存。
 * 支持 Range / ETag / 长缓存。
 */

import { readStoredAsset, readStoredAudio, validateStoredAudio } from "@/lib/tts/store";
import { sliceWav } from "@/lib/tts/wav";

export const dynamic = "force-dynamic";

type RouteContext = {
    params: Promise<{ version: string; title: string }>;
};

function decodeSegment(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

function parseByteRange(range: string, size: number): { start: number; end: number } | null {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!match) return null;

    const hasStart = match[1] !== "";
    const hasEnd = match[2] !== "";

    if (!hasStart && !hasEnd) return null;

    if (!hasStart) {
        const suffix = Number(match[2]);
        if (!Number.isFinite(suffix) || suffix <= 0) return null;
        return { start: Math.max(0, size - suffix), end: size - 1 };
    }

    const start = Number(match[1]);
    if (!Number.isFinite(start) || start < 0 || start >= size) return null;

    if (!hasEnd) {
        return { start, end: size - 1 };
    }

    const end = Number(match[2]);
    if (!Number.isFinite(end) || end < start) return null;
    return { start, end: Math.min(end, size - 1) };
}

function buildHeaders(etag: string): Headers {
    const headers = new Headers();
    headers.set("Content-Type", "audio/wav");
    headers.set("Accept-Ranges", "bytes");
    headers.set("Cache-Control", "public, max-age=31536000, immutable");
    headers.set("ETag", etag);
    return headers;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
    return handle(request, context, false);
}

export async function HEAD(request: Request, context: RouteContext): Promise<Response> {
    return handle(request, context, true);
}

async function handle(request: Request, context: RouteContext, headOnly: boolean): Promise<Response> {
    const params = await context.params;
    const version = decodeSegment(params.version);
    const title = decodeSegment(params.title);
    if (version !== "junior" && version !== "senior") {
        return new Response("Not Found", { status: 404 });
    }

    const manifest = await readStoredAsset(version, title);
    const source = await readStoredAudio(version, title);
    if (!manifest || !source || !validateStoredAudio(source, manifest)) {
        return new Response("Not Found", { status: 404 });
    }

    const url = new URL(request.url);
    if (url.searchParams.get("v") !== manifest.key) {
        return new Response("Not Found", { status: 404 });
    }
    const rawStart = url.searchParams.get("startMs");
    const rawEnd = url.searchParams.get("endMs");

    let buffer = source;
    let etag = `"${manifest.key}"`;

    if (rawStart !== null || rawEnd !== null) {
        if (rawStart === null || rawEnd === null) {
            return new Response("Bad Request", { status: 400 });
        }

        const startMs = Number(rawStart);
        const endMs = Number(rawEnd);
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs < 0 || endMs <= startMs) {
            return new Response("Bad Request", { status: 400 });
        }

        try {
            buffer = sliceWav(source, startMs, endMs);
        } catch (error) {
            console.error("[tts] slice failed", error);
            return new Response("Bad Request", { status: 400 });
        }
        etag = `"${manifest.key}-${Math.floor(startMs)}-${Math.ceil(endMs)}"`;
    }

    const headers = buildHeaders(etag);
    const ifNoneMatch = request.headers.get("if-none-match");
    if (ifNoneMatch && ifNoneMatch === etag) {
        return new Response(null, { status: 304, headers });
    }

    const range = request.headers.get("range");
    if (range) {
        const parsed = parseByteRange(range, buffer.length);
        if (!parsed) {
            headers.set("Content-Range", `bytes */${buffer.length}`);
            return new Response(null, { status: 416, headers });
        }

        const body = buffer.subarray(parsed.start, parsed.end + 1);
        headers.set("Content-Range", `bytes ${parsed.start}-${parsed.end}/${buffer.length}`);
        headers.set("Content-Length", String(body.length));
        return new Response(headOnly ? null : new Uint8Array(body), { status: 206, headers });
    }

    headers.set("Content-Length", String(buffer.length));
    return new Response(headOnly ? null : new Uint8Array(buffer), { status: 200, headers });
}
