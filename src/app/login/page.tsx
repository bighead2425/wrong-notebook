"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import Link from "next/link";
import { useLanguage } from "@/contexts/LanguageContext";

/**
 * LittleSheep 标识：一只蓬松的小羊（奶白卷毛 + 灰黑脸/耳朵/蹄）。
 * 卷毛用"先整体描边、再整体填色"两次绘制：描边只露出最外圈轮廓，内部线条被填色盖住，
 * 不会出现一圈圈重叠的圆线。纯内联 SVG，不依赖外部图片。
 */
function SheepMark({ className }: { className?: string }) {
    const wool = [
        [26, 26, 8.2], [35, 22.5, 8.6], [44, 25.5, 7.6], [49.5, 33, 7],
        [48, 41, 6.8], [40, 45.5, 7.4], [31, 45, 7.6], [23.5, 39, 7.2], [21.5, 31.5, 7.4],
    ] as const;
    const ink = "#34323c";
    return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
            <defs>
                <radialGradient id="ls-wool" cx="0.34" cy="0.24" r="0.85">
                    <stop offset="0%" stopColor="#fffdf8" />
                    <stop offset="62%" stopColor="#fbf3ea" />
                    <stop offset="100%" stopColor="#eddcd0" />
                </radialGradient>
            </defs>
            {/* 蹄子（在卷毛下面，只露出下半截） */}
            <g fill={ink}>
                <rect x="27.6" y="46" width="4.8" height="10" rx="2.4" />
                <rect x="35.6" y="47" width="4.8" height="9.4" rx="2.4" />
                <rect x="43.6" y="46" width="4.8" height="10" rx="2.4" />
            </g>
            {/* 卷毛轮廓：先描边，再填色盖住内部描边 */}
            <g fill="none" stroke={ink} strokeWidth="2.8" strokeLinejoin="round">
                {wool.map(([cx, cy, r], i) => (
                    <circle key={i} cx={cx} cy={cy} r={r} />
                ))}
            </g>
            <g fill="url(#ls-wool)">
                <circle cx="35" cy="34" r="11" />
                {wool.map(([cx, cy, r], i) => (
                    <circle key={i} cx={cx} cy={cy} r={r} />
                ))}
            </g>
            {/* 耳朵、脑袋、额前卷毛 */}
            <g fill={ink}>
                <ellipse cx="37.2" cy="29.6" rx="4.8" ry="2.6" transform="rotate(-26 37.2 29.6)" />
                <ellipse cx="53.6" cy="29.2" rx="5" ry="2.7" transform="rotate(22 53.6 29.2)" />
                <ellipse cx="45.6" cy="33.6" rx="8.2" ry="9.4" />
            </g>
            <g fill="#fffaf3">
                <circle cx="41.4" cy="24.6" r="3.3" />
                <circle cx="45.8" cy="23" r="3.6" />
                <circle cx="50" cy="24.8" r="3.1" />
            </g>
            {/* 眼睛与腮红 */}
            <g fill="#fffaf3">
                <circle cx="42.9" cy="33.4" r="1.5" />
                <circle cx="48.3" cy="33.4" r="1.5" />
            </g>
            <g fill="#e39ab2" opacity="0.6">
                <ellipse cx="40.8" cy="37" rx="2" ry="1.4" />
                <ellipse cx="50.4" cy="37" rx="2" ry="1.4" />
            </g>
        </svg>
    );
}

export default function LoginPage() {
    const router = useRouter();
    const { t } = useLanguage();
    // 登录标识改用「用户名」（邮箱仍可作为账号识别符，但界面不再提示）
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError("");

        try {
            const result = await signIn("credentials", {
                redirect: false,
                username,
                password,
            });

            if (result?.error) {
                setError(t.auth?.login?.failed || 'Login failed');
            } else {
                router.push("/");
                router.refresh();
            }
        } catch (error) {
            setError(t.auth?.login?.error || 'An error occurred');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="relative flex min-h-screen items-center justify-center overflow-hidden p-4">
            {/* 暖纸底 + 极轻的粉/蓝柔光晕染；不依赖背景图/动画，电子书与旧浏览器也能安稳显示 */}
            <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(176,86,114,0.12),transparent_55%),radial-gradient(ellipse_at_bottom_right,rgba(78,115,163,0.10),transparent_58%)]"
            />
            <Card className="glass-surface relative w-full max-w-md rounded-2xl">
                <CardHeader className="items-center justify-items-center gap-2 pb-0 text-center">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-blush-soft to-lilac-soft shadow-sm ring-1 ring-brand/15">
                        <SheepMark className="h-11 w-11" />
                    </div>
                    <div className="space-y-1">
                        <p className="font-serif text-[15px] font-medium tracking-[0.18em] text-foreground/75">
                            LittleSheep
                        </p>
                        <CardTitle className="font-serif text-2xl font-semibold tracking-tight">
                            {t.auth?.login?.title || 'Login'}
                        </CardTitle>
                    </div>
                </CardHeader>
                <CardContent>
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div className="space-y-2">
                            <label htmlFor="username" className="text-sm font-medium">
                                {t.auth?.username || '用户名'}
                            </label>
                            <Input
                                id="username"
                                name="username"
                                type="text"
                                autoComplete="username"
                                value={username}
                                onChange={(e) => setUsername(e.target.value)}
                                className="h-11 rounded-xl border-border/80 bg-background/60"
                                required
                            />
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="password" className="text-sm font-medium">
                                {t.auth?.password || 'Password'}
                            </label>
                            <Input
                                id="password"
                                name="password"
                                type="password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                className="h-11 rounded-xl border-border/80 bg-background/60"
                                required
                            />
                        </div>
                        {error && (
                            <div className="rounded-lg bg-rose-50 px-3 py-2 text-center text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-200">
                                {error}
                            </div>
                        )}
                        <Button type="submit" className="h-11 w-full rounded-xl bg-brand text-brand-foreground hover:bg-brand/90" disabled={loading}>
                            {loading
                                ? (t.auth?.login?.loggingIn || 'Logging in...')
                                : (t.auth?.login?.action || 'Login')}
                        </Button>
                        <div className="text-center text-sm text-muted-foreground">
                            {t.auth?.login?.noAccount || "Don't have an account? "}
                            <Link href="/register" className="font-medium text-brand underline-offset-4 hover:underline">
                                {t.auth?.login?.registerNow || 'Register now'}
                            </Link>
                        </div>
                    </form>
                </CardContent>
            </Card>
        </div>
    );
}
