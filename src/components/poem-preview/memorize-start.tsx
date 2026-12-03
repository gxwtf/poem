/*
 * 空白模式的起点选择
 *
 * 进入空白模式时先弹一个「从哪儿开始」对话框，给出三条直观的路：
 *   1. 从头开始（整篇都空着）；
 *   2. 从某一{段/行}开始（列表里直接点）；
 *   3. 在正文里点一个字（精确到字）。
 * 选「在正文里点一个字」后对话框关闭，只在屏幕底部留一条通栏提示条，
 * 不虚化正文、不自动滚动，点哪个字就从哪个字开始。
 */

"use client";

import { useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { MousePointerClick, Play } from "lucide-react";
import { isBlank, isPunctuation } from "@/lib/poem-text";
import { MemorizeStartContext, parseCharSlot } from "./memorize-context";
import type { ParagraphData } from "./paragraph";

/** 把起点位置格式化成「第 2 段 · 第 1 句 · 第 3 字」 */
export function formatStartPosition(slot: string | null): string | null {
    const pos = parseCharSlot(slot);
    if (!pos) return null;
    return `第 ${pos.para + 1} 段 · 第 ${pos.sentence + 1} 句 · 第 ${pos.char + 1} 字`;
}

/** 段落摘要：去掉标点与空白后的前几个字，用来让用户认出是哪一段 */
function summarize(para: ParagraphData, maxChars = 24) {
    const chars = para.paragraph.flatMap((sentence) => sentence.sentence.map((c) => c.char));
    const text = chars.filter((char) => !isBlank(char) && !isPunctuation(char)).join("");
    const all = Array.from(text);
    return {
        excerpt: all.length > maxChars ? `${all.slice(0, maxChars).join("")}…` : all.join(""),
        count: all.length,
    };
}

/** 只在客户端挂载后渲染 portal，避免 SSR 期间访问 document */
function useMounted() {
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);
    return mounted;
}

/**
 * 「从哪儿开始」对话框：固定居中，打开即可见，不需要滚动。
 * 不再盖毛玻璃，只用一层浅色背景把注意力拉回对话框。
 */
export function StartChoiceDialog({
    paragraphs,
    unit = "段",
}: {
    paragraphs: ParagraphData[];
    /** 诗词模式用「行」，文言文模式用「段」 */
    unit?: "段" | "行";
}) {
    const {
        startDialogOpen,
        startSlot,
        startChar,
        pickFirst,
        pickParagraph,
        beginPicking,
        cancelStartDialog,
    } = useContext(MemorizeStartContext);
    const mounted = useMounted();

    useEffect(() => {
        if (!startDialogOpen) return;
        function handleKeyDown(event: KeyboardEvent) {
            if (event.key !== "Escape") return;
            event.preventDefault();
            cancelStartDialog();
        }
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [startDialogOpen, cancelStartDialog]);

    if (!mounted || !startDialogOpen) return null;

    const position = formatStartPosition(startSlot);
    const shownChar = startChar.trim();
    const multiParagraph = paragraphs.length > 1;

    return createPortal(
        <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
            data-start-choice-overlay="1"
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="start-choice-title"
                className="bg-background max-h-[82vh] w-full max-w-md overflow-y-auto rounded-lg border shadow-xl"
                data-start-choice-dialog="1"
            >
                <div className="px-5 pt-5">
                    <div className="flex items-center gap-2">
                        <span className="bg-brand h-4 w-0.5 rounded-full" />
                        <h2 id="start-choice-title" className="text-base font-semibold">
                            选择起始位置
                        </h2>
                    </div>
                    <p className="text-muted-foreground mt-1.5 text-xs">
                        起点之前的原文会直接显示。
                    </p>
                </div>

                <div className="px-5 pt-4">
                    <Button
                        variant="outline"
                        onClick={pickFirst}
                        className="border-brand/40 text-brand hover:bg-brand/10 hover:text-brand h-auto w-full justify-start gap-2.5 px-3 py-2.5"
                    >
                        <Play className="h-3.5 w-3.5" />
                        <span className="text-sm">从头开始</span>
                        <span className="ml-auto text-xs opacity-70">第一个字</span>
                    </Button>
                </div>

                {multiParagraph && (
                    <div className="mt-5">
                        <div className="text-muted-foreground px-5 text-xs">
                            从指定{unit}开始
                        </div>
                        <div className="mt-2 max-h-72 divide-y overflow-y-auto border-y">
                            {paragraphs.map((para, index) => {
                                const { excerpt, count } = summarize(para);
                                return (
                                    <button
                                        key={index}
                                        type="button"
                                        onClick={() => pickParagraph(index)}
                                        className="hover:bg-accent flex w-full items-baseline gap-3 px-5 py-2.5 text-left transition-colors"
                                    >
                                        <span className="text-muted-foreground w-14 shrink-0 whitespace-nowrap text-xs">
                                            第 {index + 1} {unit}
                                        </span>
                                        <span className="min-w-0 flex-1 truncate text-sm">
                                            {excerpt || "（空）"}
                                        </span>
                                        <span className="text-muted-foreground shrink-0 text-xs">
                                            {count} 字
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}

                <div className="px-5 pt-4">
                    <button
                        type="button"
                        onClick={beginPicking}
                        className="hover:bg-accent flex w-full items-center gap-2 rounded-md border px-3 py-2.5 text-left transition-colors"
                    >
                        <MousePointerClick className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
                        <span className="text-sm">在正文中点一个字</span>
                        <span className="text-muted-foreground ml-auto text-xs">精确到字</span>
                    </button>
                </div>

                <div className="mt-5 flex items-center gap-2 border-t px-5 py-3">
                    {position && (
                        <span className="text-muted-foreground min-w-0 truncate text-xs">
                            上次：{position}
                            {shownChar && `「${shownChar}」`}
                        </span>
                    )}
                    <Button variant="ghost" size="sm" onClick={cancelStartDialog} className="ml-auto">
                        取消
                    </Button>
                </div>
            </div>
        </div>,
        document.body,
    );
}

/**
 * 点选模式下的底部通栏提示条：固定可见、不模糊正文、不自动滚动。
 */
export function StartPickBar() {
    const { picking, pickFirst, pickStart, cancelPicking } = useContext(MemorizeStartContext);
    const mounted = useMounted();

    useEffect(() => {
        if (!picking) return;

        let down: { x: number; y: number; id: number } | null = null;

        function handlePointerDown(event: PointerEvent) {
            if (event.button !== 0) return;
            down = { x: event.clientX, y: event.clientY, id: event.pointerId };
        }

        function handlePointerUp(event: PointerEvent) {
            const from = down;
            down = null;
            if (!from || from.id !== event.pointerId) return;
            // 滑动（滚动、划词）不算点击，避免选错字
            if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > 8) return;

            const target = event.target instanceof HTMLElement
                ? event.target.closest<HTMLElement>("[data-char-slot]")
                : null;
            const slot = target?.dataset.charSlot;
            if (!target || !slot) return;

            event.preventDefault();
            event.stopPropagation();

            // 选中后浏览器还会补一个 click；挡住它，避免触发字格上的注释弹窗。
            // 同时留一个超时兜底，防止某些浏览器不补 click 时监听器一直挂着。
            let timer: number | undefined;
            const suppressClick = (clickEvent: MouseEvent) => {
                clickEvent.preventDefault();
                clickEvent.stopPropagation();
                cleanup();
            };
            function cleanup() {
                if (timer !== undefined) window.clearTimeout(timer);
                document.removeEventListener("click", suppressClick, true);
            }
            timer = window.setTimeout(cleanup, 100);
            document.addEventListener("click", suppressClick, true);

            pickStart(slot, target.dataset.char ?? "");
        }

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key !== "Escape") return;
            event.preventDefault();
            cancelPicking();
        }

        // 刚打开点选条的那一次点击不能算作「选字」：延迟一帧再挂监听，
        // 否则点「在正文里点一个字」时，松开鼠标的位置会立刻选中背后的某个字。
        const timer = window.setTimeout(() => {
            document.addEventListener("pointerdown", handlePointerDown, true);
            document.addEventListener("pointerup", handlePointerUp, true);
            document.addEventListener("keydown", handleKeyDown);
        }, 120);

        return () => {
            window.clearTimeout(timer);
            document.removeEventListener("pointerdown", handlePointerDown, true);
            document.removeEventListener("pointerup", handlePointerUp, true);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [picking, pickStart, cancelPicking]);

    if (!mounted || !picking) return null;

    return createPortal(
        <div
            role="region"
            aria-label="选择起始字"
            className="bg-background fixed inset-x-0 bottom-0 z-[60] border-t px-4 py-2.5"
            data-start-pick-bar="1"
        >
            <div className="mx-auto flex max-w-5xl items-center gap-3">
                <span className="text-sm">点正文中的字作为起点</span>
                <span className="text-muted-foreground hidden text-xs sm:inline">
                    点第一个字即全文
                </span>
                <div className="ml-auto flex items-center gap-2">
                    <Button variant="ghost" size="sm" onClick={cancelPicking}>
                        取消
                    </Button>
                    <Button variant="outline" size="sm" onClick={pickFirst}>
                        从头开始
                    </Button>
                </div>
            </div>
        </div>,
        document.body,
    );
}
