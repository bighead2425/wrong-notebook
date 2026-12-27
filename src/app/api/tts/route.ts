import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { unauthorized } from "@/lib/api-errors";
import { getSpeechInfo } from "@/lib/tts/speech-cache";

export const dynamic = 'force-dynamic';

/**
 * GET /api/tts —— 前端问「现在用浏览器本地朗读还是云端语音」（不返回任何密钥）。
 * 只有设置里选了云端语音、且填了语音专用 API Key 时才返回 cloud。
 */
export async function GET() {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return unauthorized("Authentication required");
    return NextResponse.json(getSpeechInfo());
}
