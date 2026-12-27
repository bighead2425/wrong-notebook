import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { notFound, unauthorized } from "@/lib/api-errors";
import { readSpeech } from "@/lib/tts/speech-cache";

export const dynamic = 'force-dynamic';

/**
 * GET /api/tts/:id?v=版本 —— 读取已合成的语音（音频字节）。
 * id 必须是 64 位十六进制（缓存文件名），否则 404；缓存不存在（被淘汰或清空）也 404，
 * 前端收到后重新请求 /api/tts/batch 合成即可。需要登录（同源 audio 请求会带会话 Cookie）。
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return unauthorized("Authentication required");

    const { id } = await params;
    const speech = await readSpeech(id);
    if (!speech) return notFound("Speech not found");

    return new NextResponse(new Uint8Array(speech.buffer), {
        status: 200,
        headers: {
            'Content-Type': speech.contentType,
            'Content-Length': String(speech.buffer.length),
            'Cache-Control': 'private, max-age=31536000, immutable',
        },
    });
}
