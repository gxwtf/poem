/*
 * 朗读音频可用性检查。
 *
 *   GET /api/tts/status?version=senior&title=过秦论
 *   → { available: boolean }
 *
 * 只检查 data/tts 中是否存在与当前正文/拼音匹配的预生成音频，不调用 TTS。
 */

import { hasReadingAudio } from "@/lib/tts/service";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const version = url.searchParams.get("version") ?? "";
    const title = url.searchParams.get("title") ?? "";

    let available = false;
    if (version && title) {
        available = await hasReadingAudio(version, title);
    }

    return Response.json({ available }, {
        headers: { "Cache-Control": "no-store" },
    });
}
