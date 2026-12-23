/*
 * 朗读播放器：
 *   - 进入某篇的某个区间时，向 /api/tts/prepare 查询「本地预生成数据 + 区间切片」；
 *     不调用 TTS；本篇没有预生成音频时提示「本篇暂无音频」；
 *   - 用 <audio> 播放切片，rAF 读 currentTime，二分查找当前字；
 *   - 通过 RevealContext.replaceRevealed 整体替换已揭示集合，支持回拖隐藏；
 *   - 播放条固定底部，提供进度、倍速、循环、重播、换范围、退出。
 */

"use client";

import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
    Gauge,
    Loader2,
    Minus,
    Pause,
    Play,
    Plus,
    Repeat,
    RotateCcw,
    ScanLine,
    Volume2,
    X,
} from "lucide-react";
import { toast } from "sonner";
import { isPunctuation } from "@/lib/poem-text";
import { findCharIndexAt } from "@/lib/tts/text";
import type { PrepareReadingAsset, PrepareReadingResult } from "@/lib/tts/types";
import { isReadMode, MemorizeContext, parseCharSlot } from "./memorize-context";
import { ReadingContext } from "./reading-context";
import { RevealContext } from "./reveal-context";

// 界面倍速的 1× 对应原音频的 0.8 倍速（即上一版的 1.2×，最初音频语速的 4/5）
const RATE_SCALE = 0.8;
const RATE_MIN = 0.5;
const RATE_MAX = 3;
const RATE_STEP = 0.1;
const RATE_DEFAULT = 1;
const RATE_STORAGE_KEY = "poem-reading-rate";

/** 界面语速倍数统一钳制到 0.5~3，并保留一位小数 */
function normalizeRate(value: number): number {
    const clamped = Math.min(RATE_MAX, Math.max(RATE_MIN, value));
    return Math.round(clamped * 10) / 10;
}

function formatRate(value: number): string {
    return String(normalizeRate(value));
}

function isPrepareReadingResult(value: unknown): value is PrepareReadingResult {
    if (!value || typeof value !== "object") return false;
    const result = value as { ok?: unknown; message?: unknown; asset?: unknown };
    if (result.ok === false) return typeof result.message === "string";
    if (result.ok !== true || !result.asset || typeof result.asset !== "object") return false;
    const asset = result.asset as { audioUrl?: unknown; durationMs?: unknown };
    return typeof asset.audioUrl === "string" && asset.audioUrl.startsWith("/api/tts/audio/");
}

function formatTime(ms: number): string {
    const seconds = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function ReadingPlayer({
    version,
    title,
    contentRef,
}: {
    version: string;
    title: string;
    contentRef: React.RefObject<HTMLDivElement | null>;
}) {
    const { memorize } = useContext(MemorizeContext);
    const reading = useContext(ReadingContext);
    const { replaceRevealed } = useContext(RevealContext);

    const readMode = isReadMode(memorize);
    const range = reading.range;

    const [status, setStatus] = useState<"idle" | "loading" | "buffering" | "ready" | "error" | "unavailable">("idle");
    const [asset, setAsset] = useState<PrepareReadingAsset | null>(null);
    const [error, setError] = useState("");
    const [retry, setRetry] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [currentMs, setCurrentMs] = useState(0);
    const [rate, setRate] = useState(RATE_DEFAULT);
    const [rateInput, setRateInput] = useState(formatRate(RATE_DEFAULT));
    const [loop, setLoop] = useState(false);
    const [seeking, setSeeking] = useState(false);

    const audioRef = useRef<HTMLAudioElement | null>(null);
    const assetRef = useRef<PrepareReadingAsset | null>(null);
    const lastIndexRef = useRef(-1);
    const lastTimeRef = useRef(0);
    const requestSeqRef = useRef(0);
    const scrollAtRef = useRef(0);

    const scrollToSlot = useCallback((slot: string) => {
        const root = contentRef.current;
        if (!root) return;

        const now = performance.now();
        if (now - scrollAtRef.current < 600) return;

        const element = root.querySelector<HTMLElement>(`[data-char-slot="${slot}"]`);
        if (!element) return;

        const rect = element.getBoundingClientRect();
        const top = 90;
        const bottom = window.innerHeight - 160;
        if (rect.top >= top && rect.bottom <= bottom) return;

        scrollAtRef.current = now;
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        element.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
    }, [contentRef]);

    const syncTo = useCallback((relativeMs: number) => {
        const current = assetRef.current;
        if (!current) return;

        const absoluteMs = current.offsetMs + relativeMs;
        const index = findCharIndexAt(current.chars, absoluteMs);
        if (index === lastIndexRef.current) return;
        lastIndexRef.current = index;

        const slots = index >= 0
            ? current.chars.slice(0, index + 1).map((char) => char.slot)
            : [];
        replaceRevealed(slots);

        let active: string | null = null;
        for (let i = index; i >= 0; i -= 1) {
            if (!isPunctuation(current.chars[i].char)) {
                active = current.chars[i].slot;
                break;
            }
        }
        reading.setActiveSlot(active);
        if (active) scrollToSlot(active);
    }, [replaceRevealed, reading.setActiveSlot, scrollToSlot]);

    // 读取本地朗读数据并切片：不调用 TTS，换区间很快
    useEffect(() => {
        if (!readMode || !range || !version || !title) return;

        const sequence = requestSeqRef.current + 1;
        requestSeqRef.current = sequence;

        setStatus("loading");
        setError("");
        setAsset(null);
        assetRef.current = null;
        lastIndexRef.current = -1;
        lastTimeRef.current = 0;
        setCurrentMs(0);
        setPlaying(false);
        replaceRevealed([]);
        reading.setActiveSlot(null);
        reading.setPlaying(false);

        let cancelled = false;
        const controller = new AbortController();
        (async () => {
            try {
                const response = await fetch("/api/tts/prepare", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        version,
                        title,
                        startSlot: range.start,
                        endSlot: range.end,
                    }),
                    cache: "no-store",
                    signal: controller.signal,
                });

                if (cancelled || sequence !== requestSeqRef.current) return;

                let payload: unknown = null;
                try {
                    payload = await response.json();
                } catch {
                    payload = null;
                }

                if (!isPrepareReadingResult(payload)) {
                    console.error("[reading] invalid prepare response", response.status, payload);
                    setStatus("error");
                    setError("朗读音频加载失败，请稍后重试。");
                    return;
                }

                if (!payload.ok) {
                    setStatus(payload.code === "no_audio" ? "unavailable" : "error");
                    setError(payload.message);
                    return;
                }

                setAsset(payload.asset);
                assetRef.current = payload.asset;
                setStatus("buffering");
            } catch (generationError) {
                if (cancelled || sequence !== requestSeqRef.current) return;
                if (generationError instanceof DOMException && generationError.name === "AbortError") return;
                console.error("[reading] prepareReading failed", generationError);
                setStatus("error");
                setError("朗读音频加载失败，请检查网络后重试。");
            }
        })();

        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [
        readMode,
        range,
        version,
        title,
        reading.epoch,
        retry,
        replaceRevealed,
        reading.setActiveSlot,
        reading.setPlaying,
    ]);

    // 倍速持久化（界面倍速；实际播放速率为 界面倍速 × RATE_SCALE）
    useEffect(() => {
        const saved = window.localStorage.getItem(RATE_STORAGE_KEY);
        const value = saved ? Number(saved) : NaN;
        if (Number.isFinite(value)) {
            const next = normalizeRate(value);
            setRate(next);
            setRateInput(formatRate(next));
        }
    }, []);

    const applyRate = useCallback((value: number) => {
        const next = normalizeRate(value);
        setRate(next);
        setRateInput(formatRate(next));
    }, []);

    const changeRate = useCallback((delta: number) => {
        const parsed = rateInput.trim() === "" ? NaN : Number(rateInput);
        const base = Number.isFinite(parsed) ? normalizeRate(parsed) : rate;
        applyRate(base + delta);
    }, [applyRate, rate, rateInput]);

    const commitRateInput = useCallback(() => {
        const parsed = rateInput.trim() === "" ? NaN : Number(rateInput);
        if (Number.isFinite(parsed)) {
            applyRate(parsed);
        } else {
            setRateInput(formatRate(rate));
        }
    }, [applyRate, rate, rateInput]);

    useEffect(() => {
        const audio = audioRef.current;
        if (audio) audio.playbackRate = rate * RATE_SCALE;
        window.localStorage.setItem(RATE_STORAGE_KEY, String(rate));
    }, [rate, asset]);

    useEffect(() => {
        const audio = audioRef.current;
        if (audio) audio.loop = loop;
    }, [loop, asset]);

    // 播放中逐帧同步揭字；时间显示按约 10fps 更新，避免每帧重渲染
    useEffect(() => {
        if (!playing) return;

        let raf = 0;
        const tick = () => {
            const audio = audioRef.current;
            if (audio) {
                const relative = audio.currentTime * 1000;
                syncTo(relative);
                if (Math.abs(relative - lastTimeRef.current) > 80) {
                    lastTimeRef.current = relative;
                    setCurrentMs(relative);
                }
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [playing, syncTo]);

    const handleReady = useCallback(() => {
        setStatus("ready");
        const audio = audioRef.current;
        if (audio) {
            audio.playbackRate = rate * RATE_SCALE;
            audio.loop = loop;
            syncTo(audio.currentTime * 1000);
        } else {
            syncTo(0);
        }
    }, [rate, loop, syncTo]);

    const handleTimeUpdate = useCallback(() => {
        if (seeking) return;
        const audio = audioRef.current;
        if (!audio) return;
        const relative = audio.currentTime * 1000;
        syncTo(relative);
        setCurrentMs(relative);
    }, [seeking, syncTo]);

    const togglePlay = useCallback(() => {
        const audio = audioRef.current;
        if (!audio) return;

        if (audio.paused) {
            audio.play().catch(() => {
                toast.error("浏览器阻止了播放，请再点一次播放。");
            });
        } else {
            audio.pause();
        }
    }, []);

    const handleSeek = useCallback((values: number[]) => {
        const audio = audioRef.current;
        if (!audio) return;
        const value = Math.max(0, Math.min(values[0] ?? 0, assetRef.current?.durationMs ?? 0));
        audio.currentTime = value / 1000;
        setCurrentMs(value);
        syncTo(value);
    }, [syncTo]);

    const seekBy = useCallback((deltaMs: number) => {
        const audio = audioRef.current;
        const current = assetRef.current;
        if (!audio || !current) return;
        const next = Math.max(0, Math.min(current.durationMs, audio.currentTime * 1000 + deltaMs));
        audio.currentTime = next / 1000;
        setCurrentMs(next);
        syncTo(next);
    }, [syncTo]);

    const handleRestart = useCallback(() => {
        const audio = audioRef.current;
        if (!audio) return;
        audio.currentTime = 0;
        lastIndexRef.current = -1;
        setCurrentMs(0);
        replaceRevealed([]);
        reading.setActiveSlot(null);
        audio.play().catch(() => {
            toast.error("浏览器阻止了播放，请再点一次播放。");
        });
    }, [replaceRevealed, reading.setActiveSlot]);

    const handleExit = useCallback(() => {
        const audio = audioRef.current;
        if (audio) audio.pause();
        reading.clear();
    }, [reading.clear]);

    const handleChangeRange = useCallback(() => {
        const audio = audioRef.current;
        if (audio) audio.pause();
        reading.beginDialog();
    }, [reading.beginDialog]);

    const handleEnded = useCallback(() => {
        setPlaying(false);
        reading.setPlaying(false);
        const current = assetRef.current;
        if (!current) return;
        replaceRevealed(current.chars.map((char) => char.slot));
        const lastText = [...current.chars].reverse().find((char) => !isPunctuation(char.char));
        reading.setActiveSlot(lastText?.slot ?? null);
        setCurrentMs(current.durationMs);
    }, [replaceRevealed, reading.setActiveSlot, reading.setPlaying]);

    // 键盘操作：空格播放/暂停，左右 5 秒，Esc 退出。
    // 焦点在按钮/滑块/下拉等交互控件上时，不能把按键抢走；弹层打开时也不响应。
    useEffect(() => {
        if (!readMode || reading.dialogOpen || reading.picking) return;

        function handleKeyDown(event: KeyboardEvent) {
            const target = event.target;

            // 输入框里的 Esc 留给输入框自己处理（清空/关闭）；其他弹层让 Radix/对话框处理。
            if (
                target instanceof HTMLElement
                && (target.tagName === "INPUT"
                    || target.tagName === "TEXTAREA"
                    || target.tagName === "SELECT"
                    || target.isContentEditable)
            ) {
                return;
            }

            const popupOpen = document.querySelector(
                '[role="listbox"], [role="dialog"], [data-radix-popper-content-wrapper]',
            );
            if (popupOpen) return;

            if (event.key === "Escape") {
                event.preventDefault();
                handleExit();
                return;
            }

            if (
                target instanceof HTMLElement
                && target.closest(
                    'button, a, summary, [role="button"], [role="slider"], [role="combobox"], '
                    + '[role="menuitem"], [role="option"], [role="tab"], [role="checkbox"], [role="switch"]',
                )
            ) {
                return;
            }

            if (event.code === "Space") {
                event.preventDefault();
                togglePlay();
            } else if (event.key === "ArrowLeft") {
                event.preventDefault();
                seekBy(-5000);
            } else if (event.key === "ArrowRight") {
                event.preventDefault();
                seekBy(5000);
            }
        }

        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [
        readMode,
        reading.dialogOpen,
        reading.picking,
        togglePlay,
        seekBy,
        handleExit,
    ]);

    if (!readMode || !range) return null;

    const durationMs = asset?.durationMs ?? 0;
    const activePosition = parseCharSlot(reading.activeSlot);
    const positionLabel = activePosition
        ? `第 ${activePosition.para + 1} 段 · 第 ${activePosition.sentence + 1} 句`
        : "准备中";
    const progressMax = Math.max(1, durationMs);

    return (
        <>
            {asset && (
                <audio
                    ref={audioRef}
                    src={asset.audioUrl}
                    preload="auto"
                    className="hidden"
                    onCanPlay={handleReady}
                    onLoadedMetadata={handleReady}
                    onTimeUpdate={handleTimeUpdate}
                    onPlay={() => {
                        setPlaying(true);
                        reading.setPlaying(true);
                    }}
                    onPause={() => {
                        setPlaying(false);
                        reading.setPlaying(false);
                    }}
                    onEnded={handleEnded}
                    onError={() => {
                        setStatus("error");
                        setError("音频加载失败，请重试。");
                    }}
                />
            )}

            <div
                role="region"
                aria-label="朗读控制"
                className="bg-background/95 fixed inset-x-0 bottom-0 z-50 border-t shadow-[0_-8px_30px_rgba(0,0,0,0.08)] backdrop-blur"
                style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
            >
                <div className="mx-auto max-w-5xl px-3 py-2.5 sm:px-5">
                    {status === "loading" && (
                        <div className="flex items-center gap-3">
                            <Loader2 className="text-brand h-4 w-4 animate-spin" />
                            <div className="min-w-0 flex-1">
                                <div className="text-sm font-medium">正在加载朗读音频…</div>
                            </div>
                            <Button variant="ghost" size="sm" onClick={handleExit}>
                                <X className="h-4 w-4" />
                                取消
                            </Button>
                        </div>
                    )}

                    {status === "buffering" && (
                        <div className="flex items-center gap-3">
                            <Loader2 className="text-brand h-4 w-4 animate-spin" />
                            <span className="text-sm">音频加载中…</span>
                        </div>
                    )}

                    {status === "error" && (
                        <div className="flex items-center gap-3">
                            <div className="min-w-0 flex-1">
                                <div className="text-destructive text-sm font-medium">朗读音频加载失败</div>
                                <div className="text-muted-foreground truncate text-xs">{error}</div>
                            </div>
                            <Button variant="outline" size="sm" onClick={() => setRetry((value) => value + 1)}>
                                重试
                            </Button>
                            <Button variant="ghost" size="sm" onClick={handleChangeRange}>
                                换范围
                            </Button>
                            <Button variant="ghost" size="icon-sm" onClick={handleExit} aria-label="退出朗读">
                                <X className="h-4 w-4" />
                            </Button>
                        </div>
                    )}

                    {status === "unavailable" && (
                        <div className="flex items-center gap-3">
                            <div className="min-w-0 flex-1">
                                <div className="text-sm font-medium">本篇暂无音频</div>
                                <div className="text-muted-foreground truncate text-xs">{error}</div>
                            </div>
                            <Button variant="ghost" size="sm" onClick={handleExit}>
                                <X className="h-4 w-4" />
                                退出
                            </Button>
                        </div>
                    )}

                    {status === "ready" && asset && (
                        <div className="flex flex-col gap-2">
                            <div className="flex items-center gap-3">
                                <Button
                                    type="button"
                                    size="icon"
                                    aria-label={playing ? "暂停朗读" : "开始朗读"}
                                    className="bg-brand text-brand-foreground hover:bg-brand/90 h-11 w-11 shrink-0 rounded-full"
                                    onClick={togglePlay}
                                >
                                    {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
                                </Button>

                                <span className="text-muted-foreground w-20 shrink-0 text-xs tabular-nums">
                                    {formatTime(currentMs)} / {formatTime(durationMs)}
                                </span>

                                <Slider
                                    aria-label="朗读进度"
                                    className="min-w-0 flex-1"
                                    value={[Math.min(currentMs, durationMs)]}
                                    max={progressMax}
                                    step={100}
                                    onValueChange={(values) => {
                                        setSeeking(true);
                                        handleSeek(values);
                                    }}
                                    onValueCommit={(values) => {
                                        handleSeek(values);
                                        setSeeking(false);
                                    }}
                                />
                            </div>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                                <span className="text-muted-foreground min-w-0 truncate text-xs">
                                    {playing ? "正在朗读" : "已暂停"}：{positionLabel}
                                </span>

                                <div className="ml-auto flex items-center gap-1.5">
                                    <div className="flex items-center gap-1" role="group" aria-label="播放速度">
                                        <Gauge className="text-muted-foreground h-3.5 w-3.5" aria-hidden="true" />
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon-sm"
                                            aria-label="减速 0.1 倍"
                                            onClick={() => changeRate(-RATE_STEP)}
                                            disabled={rate <= RATE_MIN}
                                        >
                                            <Minus className="h-3.5 w-3.5" />
                                        </Button>
                                        <div className="relative">
                                            <input
                                                type="text"
                                                inputMode="decimal"
                                                autoComplete="off"
                                                aria-label="播放速度倍数"
                                                value={rateInput}
                                                onFocus={(event) => event.currentTarget.select()}
                                                onChange={(event) => setRateInput(event.target.value)}
                                                onBlur={commitRateInput}
                                                onKeyDown={(event) => {
                                                    if (event.key === "Enter") {
                                                        event.preventDefault();
                                                        event.currentTarget.blur();
                                                    } else if (event.key === "Escape") {
                                                        setRateInput(formatRate(rate));
                                                        event.currentTarget.blur();
                                                    }
                                                }}
                                                className="border-input bg-background focus-visible:ring-ring h-8 w-14 rounded-md border pr-5 pl-1.5 text-center text-xs tabular-nums outline-none focus-visible:ring-2"
                                            />
                                            <span className="text-muted-foreground pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2 text-xs">
                                                ×
                                            </span>
                                        </div>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon-sm"
                                            aria-label="加速 0.1 倍"
                                            onClick={() => changeRate(RATE_STEP)}
                                            disabled={rate >= RATE_MAX}
                                        >
                                            <Plus className="h-3.5 w-3.5" />
                                        </Button>
                                    </div>

                                    <Button
                                        variant={loop ? "secondary" : "ghost"}
                                        size="icon-sm"
                                        aria-label="循环播放"
                                        aria-pressed={loop}
                                        onClick={() => setLoop((value) => !value)}
                                    >
                                        <Repeat className={`h-4 w-4 ${loop ? "text-brand" : ""}`} />
                                    </Button>

                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label="重新播放"
                                        onClick={handleRestart}
                                    >
                                        <RotateCcw className="h-4 w-4" />
                                    </Button>

                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label="换范围"
                                        onClick={handleChangeRange}
                                    >
                                        <ScanLine className="h-4 w-4" />
                                    </Button>

                                    <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        aria-label="退出朗读"
                                        onClick={handleExit}
                                    >
                                        <X className="h-4 w-4" />
                                    </Button>
                                </div>
                            </div>
                        </div>
                    )}

                    {status === "idle" && (
                        <div className="text-muted-foreground flex items-center gap-2 text-xs">
                            <Volume2 className="h-3.5 w-3.5" />
                            正在准备朗读…
                        </div>
                    )}
                </div>
            </div>
        </>
    );
}
