import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { notFound, unauthorized } from "@/lib/api-errors";
import { readSpeech } from "@/lib/tts/speech-cache";

export const dynamic = 'force-dynamic';

/**
 * GET /api/tts/:id?v=版本 —— 读取已合成的语音（音频字节，存 NAS 缓存）。
 * id 必须是 64 位十六进制（缓存文件名），否则 404；缓存不存在（被淘汰或清空）也 404，
 * 前端收到后重新请求 /api/tts/batch 合成即可。需要登录（同源 audio 请求会带会话 Cookie）。
 *
 * 支持 HTTP Range（206 Partial Content）：手机浏览器 / iOS Safari 的 <audio> 常先发
 * `Range: bytes=0-1` 探测并要求支持分段，不支持时可能直接加载失败（表现为退回浏览器语音）。
 */
function parseRange(header: string, total: number): { start: number; end: number } | 'invalid' | null {
    const raw = header.trim();
    if (!raw) return null;
    const match = /^bytes=(\d*)-(\d*)$/.exec(raw);
    if (!match) return 'invalid';
    const [, startStr, endStr] = match;
    if (startStr === '' && endStr === '') return 'invalid';
    if (startStr === '') {
        // 后缀范围：最后 N 个字节
        const suffix = Number(endStr);
        if (!Number.isFinite(suffix) || suffix <= 0) return 'invalid';
        return { start: Math.max(0, total - suffix), end: total - 1 };
    }
    const start = Number(startStr);
    const end = endStr === '' ? total - 1 : Math.min(Number(endStr), total - 1);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= total || start > end) return 'invalid';
    return { start, end };
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return unauthorized("Authentication required");

    const { id } = await params;
    const speech = await readSpeech(id);
    if (!speech) return notFound("Speech not found");

    const total = speech.buffer.length;
    const baseHeaders = {
        'Content-Type': speech.contentType,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=31536000, immutable',
    };

    const rangeHeader = req.headers.get('range');
    if (rangeHeader) {
        const parsed = parseRange(rangeHeader, total);
        if (parsed === 'invalid') {
            return new NextResponse(null, {
                status: 416,
                headers: { ...baseHeaders, 'Content-Range': `bytes */${total}` },
            });
        }
        if (parsed) {
            const chunk = speech.buffer.subarray(parsed.start, parsed.end + 1);
            return new NextResponse(new Uint8Array(chunk), {
                status: 206,
                headers: {
                    ...baseHeaders,
                    'Content-Range': `bytes ${parsed.start}-${parsed.end}/${total}`,
                    'Content-Length': String(chunk.length),
                },
            });
        }
    }

    return new NextResponse(new Uint8Array(speech.buffer), {
        status: 200,
        headers: {
            ...baseHeaders,
            'Content-Length': String(total),
        },
    });
}
