/*
 * POST /api/tts/prepare
 *
 * 请求体：{ version, title, startSlot, endSlot }
 * 返回：PrepareReadingResult（{ ok: true, asset } 或 { ok: false, code, message }）
 * 只读取 data/tts 中预生成的音频数据；未预生成时返回 code=no_audio 与「本篇暂无音频」。
 *
 * 使用固定路由而不是 Server Action：部署后旧页面发起请求仍能命中，
 * 不会因 action id 变化而报 409。
 */

import { prepareReadingRequest, statusForErrorCode } from "@/lib/tts/prepare";
import type { PrepareReadingInput } from "@/lib/tts/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
    const forwarded = request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip") || "local";
    const ip = forwarded.split(",")[0]?.trim() || "local";

    let input: unknown;
    try {
        input = await request.json();
    } catch {
        return Response.json(
            { ok: false, code: "invalid_range", message: "朗读参数不完整，请重新选择范围。" },
            { status: 400 },
        );
    }

    const result = await prepareReadingRequest(input as PrepareReadingInput, ip);
    return Response.json(result, {
        status: result.ok ? 200 : statusForErrorCode(result.code),
        headers: { "Cache-Control": "no-store" },
    });
}
