"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import Link from "next/link";
import { useLanguage } from "@/contexts/LanguageContext";

export default function LoginPage() {
    const router = useRouter();
    const { t, language } = useLanguage();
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
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand text-lg font-semibold text-brand-foreground shadow-sm">
                        {language === "zh" ? "花" : "P"}
                    </div>
                    <div className="space-y-1">
                        <p className="text-[11px] font-medium tracking-[0.24em] text-muted-foreground">
                            {language === "zh" ? "花生错题本" : "Peanut's Notebook"}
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
