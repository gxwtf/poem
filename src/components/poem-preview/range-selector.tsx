/*
 * 朗读模式的区间选择。
 *
 * 三种方式，尽量对齐「空白模式」的操作习惯：
 *   1. 全文：一次点击直接开始；
 *   2. 按段/行：两个下拉框选起止，适合长篇文言文；
 *   3. 在正文中点选：先点起点、再点终点，第二次点选后自动开始。
 */

"use client";

import React, { useContext, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { BookOpen, CheckCircle, MousePointerClick, Volume2, X } from "lucide-react";
import { isBlank, isPunctuation } from "@/lib/poem-text";
import { TTS_MAX_CHARS } from "@/lib/tts/types";
import { parseCharSlot } from "./memorize-context";
import { ReadingContext } from "./reading-context";
import type { ParagraphData } from "./paragraph";

type FlatCell = {
    slot: string;
    char: string;
    para: number;
};

function flattenParagraphs(paragraphs: ParagraphData[]): FlatCell[] {
    const cells: FlatCell[] = [];
    paragraphs.forEach((paragraph, paraIndex) => {
        paragraph.paragraph.forEach((sentence, sentenceIndex) => {
            sentence.sentence.forEach((char, charIndex) => {
                cells.push({
                    slot: `p${paraIndex}-s${sentenceIndex}-${charIndex}`,
                    char: char.char,
                    para: paraIndex,
                });
            });
        });
    });
    return cells;
}

function isTextChar(char: string): boolean {
    return !isBlank(char) && !isPunctuation(char);
}

function summarize(paragraph: ParagraphData, maxChars = 22): { excerpt: string; count: number } {
    const text = paragraph.paragraph
        .flatMap((sentence) => sentence.sentence.map((char) => char.char))
        .filter(isTextChar)
        .join("");
    const chars = Array.from(text);
    return {
        excerpt: chars.length > maxChars ? `${chars.slice(0, maxChars).join("")}…` : text,
        count: chars.length,
    };
}

function formatPosition(slot: string | null): string {
    const position = parseCharSlot(slot);
    if (!position) return "";
    return `第 ${position.para + 1} 段 · 第 ${position.sentence + 1} 句 · 第 ${position.char + 1} 字`;
}

function rangeForParagraphs(
    paragraphs: ParagraphData[],
    startPara: number,
    endPara: number,
): { start: string; end: string; count: number; startChar: string; endChar: string } | null {
    if (paragraphs.length === 0) return null;

    const start = Math.max(0, Math.min(startPara, endPara));
    const end = Math.min(paragraphs.length - 1, Math.max(startPara, endPara));
    const cells = flattenParagraphs(paragraphs);

    const firstIndex = cells.findIndex(
        (cell) => cell.para >= start && cell.para <= end && isTextChar(cell.char),
    );
    let lastIndex = -1;
    for (let index = cells.length - 1; index >= 0; index -= 1) {
        const cell = cells[index];
        if (cell.para >= start && cell.para <= end && isTextChar(cell.char)) {
            lastIndex = index;
            break;
        }
    }

    if (firstIndex < 0 || lastIndex < firstIndex) return null;

    return {
        start: cells[firstIndex].slot,
        end: cells[lastIndex].slot,
        count: lastIndex - firstIndex + 1,
        startChar: cells[firstIndex].char,
        endChar: cells[lastIndex].char,
    };
}

function useMounted(): boolean {
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);
    return mounted;
}

export function ReadingRangeDialog({
    paragraphs,
    mode,
}: {
    paragraphs: ParagraphData[];
    mode: "poem" | "paragraph";
}) {
    const { dialogOpen, cancelDialog, confirmRange, beginPicking } = useContext(ReadingContext);
    const [startPara, setStartPara] = useState("1");
    const [endPara, setEndPara] = useState(String(paragraphs.length));
    const [error, setError] = useState("");
    const mounted = useMounted();
    const unit = mode === "poem" ? "行" : "段";

    useEffect(() => {
        if (!dialogOpen) return;
        setStartPara("1");
        setEndPara(String(paragraphs.length));
        setError("");
    }, [dialogOpen, paragraphs.length]);

    useEffect(() => {
        setError("");
    }, [startPara, endPara]);

    const fullRange = useMemo(
        () => rangeForParagraphs(paragraphs, 0, paragraphs.length - 1),
        [paragraphs],
    );

    const paragraphRange = useMemo(
        () => rangeForParagraphs(paragraphs, Number(startPara) - 1, Number(endPara) - 1),
        [paragraphs, startPara, endPara],
    );
    const orderInvalid = Number(startPara) > Number(endPara);

    if (!mounted || !dialogOpen) return null;

    function handleFull() {
        if (!fullRange) {
            setError("这篇诗文没有可朗读的正文。");
            return;
        }
        confirmRange({ start: fullRange.start, end: fullRange.end });
    }

    function handleParagraph() {
        const start = Number(startPara);
        const end = Number(endPara);
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
            setError(`起始${unit}不能大于结束${unit}。`);
            return;
        }
        if (!paragraphRange) {
            setError("所选范围内没有可朗读的正文。");
            return;
        }
        if (paragraphRange.count > TTS_MAX_CHARS) {
            setError(`所选范围超过 ${TTS_MAX_CHARS} 字，请缩短。`);
            return;
        }
        setError("");
        confirmRange({ start: paragraphRange.start, end: paragraphRange.end });
    }

    return createPortal(
        <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
            data-reading-range-dialog="1"
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="reading-range-title"
                className="bg-background max-h-[86vh] w-full max-w-lg overflow-y-auto overflow-x-hidden rounded-lg border shadow-xl"
            >
                <div className="px-5 pt-5">
                    <div className="flex items-center gap-2">
                        <span className="bg-brand h-4 w-0.5 rounded-full" />
                        <h2 id="reading-range-title" className="text-base font-semibold">
                            选择朗读范围
                        </h2>
                    </div>
                    <p className="text-muted-foreground mt-1.5 text-xs">
                        选中的正文会先隐藏，播放音频时逐字揭开。换段落无需等待。
                    </p>
                </div>

                <div className="px-5 pt-4">
                    <button
                        type="button"
                        onClick={handleFull}
                        className="border-brand/40 text-brand hover:bg-brand/10 flex w-full items-center gap-2.5 rounded-md border px-3 py-3 text-left transition-colors"
                    >
                        <BookOpen className="h-4 w-4 shrink-0" />
                        <span className="text-sm font-medium">全文朗读</span>
                        <span className="text-muted-foreground ml-auto text-xs">
                            {fullRange ? `${fullRange.count} 字` : "无正文"}
                        </span>
                    </button>
                </div>

                {paragraphs.length > 1 && (
                    <div className="mt-5">
                        <div className="text-muted-foreground px-5 text-xs">按{unit}选择</div>
                        <div className="mt-2 space-y-3 px-5">
                            <div className="grid grid-cols-2 gap-3">
                                <div className="min-w-0 space-y-1">
                                    <Label htmlFor="reading-start-para" className="text-xs">
                                        起始{unit}
                                    </Label>
                                    <Select value={startPara} onValueChange={setStartPara}>
                                        <SelectTrigger id="reading-start-para" className="h-9 w-full min-w-0">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent className="z-[70]">
                                            {paragraphs.map((paragraph, index) => {
                                                const info = summarize(paragraph);
                                                return (
                                                    <SelectItem
                                                        key={index}
                                                        value={String(index + 1)}
                                                        title={info.excerpt}
                                                    >
                                                        第{index + 1} {unit}
                                                    </SelectItem>
                                                );
                                            })}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="min-w-0 space-y-1">
                                    <Label htmlFor="reading-end-para" className="text-xs">
                                        结束{unit}
                                    </Label>
                                    <Select value={endPara} onValueChange={setEndPara}>
                                        <SelectTrigger id="reading-end-para" className="h-9 w-full min-w-0">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent className="z-[70]">
                                            {paragraphs.map((paragraph, index) => {
                                                const info = summarize(paragraph);
                                                return (
                                                    <SelectItem
                                                        key={index}
                                                        value={String(index + 1)}
                                                        title={info.excerpt}
                                                    >
                                                        第{index + 1} {unit}
                                                    </SelectItem>
                                                );
                                            })}
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>

                            <div className="bg-muted/50 flex items-center gap-2 rounded-md px-3 py-2 text-xs">
                                <span className="text-muted-foreground min-w-0 flex-1 truncate">
                                    {orderInvalid
                                        ? `起始${unit}不能大于结束${unit}`
                                        : paragraphRange
                                            ? `${formatPosition(paragraphRange.start)} → ${formatPosition(paragraphRange.end)}`
                                            : "所选范围没有可朗读的正文"}
                                </span>
                                {paragraphRange && !orderInvalid && (
                                    <span className="text-muted-foreground shrink-0">
                                        {paragraphRange.count} 字
                                    </span>
                                )}
                            </div>

                            <Button
                                className="bg-brand text-brand-foreground hover:bg-brand/90 h-9 w-full"
                                onClick={handleParagraph}
                                disabled={!paragraphRange || orderInvalid}
                            >
                                <CheckCircle className="h-4 w-4" />
                                朗读这一段
                            </Button>
                        </div>
                    </div>
                )}

                <div className="px-5 pt-5">
                    <button
                        type="button"
                        onClick={beginPicking}
                        className="hover:bg-accent flex w-full items-center gap-2 rounded-md border px-3 py-3 text-left transition-colors"
                    >
                        <MousePointerClick className="text-muted-foreground h-4 w-4 shrink-0" />
                        <span className="text-sm">在正文中点起点和终点</span>
                        <span className="text-muted-foreground ml-auto text-xs">精确到字</span>
                    </button>
                </div>

                {error && (
                    <p className="text-destructive px-5 pt-3 text-xs">{error}</p>
                )}

                <div className="mt-5 flex items-center justify-between gap-2 border-t px-5 py-3">
                    <span className="text-muted-foreground flex items-center gap-1 text-xs">
                        <Volume2 className="h-3.5 w-3.5" />
                        阿里云字级时间戳
                    </span>
                    <Button variant="ghost" size="sm" onClick={cancelDialog}>
                        取消
                    </Button>
                </div>
            </div>
        </div>,
        document.body,
    );
}

/**
 * 正文点选条：先点起点、再点终点；第二次点选后由 ReadingContext 自动确认。
 */
export function ReadingPickBar() {
    const { picking, draft, beginPicking, cancelPicking, pickChar } = useContext(ReadingContext);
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
            if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > 8) return;

            const target = event.target instanceof HTMLElement
                ? event.target.closest<HTMLElement>("[data-char-slot]")
                : null;
            if (!target || target.hasAttribute("data-punct")) return;

            const slot = target.dataset.charSlot;
            if (!slot) return;

            event.preventDefault();
            event.stopPropagation();
            pickChar(slot);
        }

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key !== "Escape") return;
            event.preventDefault();
            cancelPicking();
        }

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
    }, [picking, pickChar, cancelPicking]);

    if (!mounted || !picking) return null;

    return createPortal(
        <div
            role="region"
            aria-label="选择朗读区间"
            className="bg-background fixed inset-x-0 bottom-0 z-[60] border-t px-4 py-2.5 shadow-lg"
            data-reading-pick-bar="1"
        >
            <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-3 gap-y-2">
                <span className="text-sm font-medium">
                    {picking === "start" ? "点选朗读起点" : "点选朗读终点"}
                </span>
                <span className="text-muted-foreground hidden text-xs sm:inline">
                    {picking === "start" ? "点第一个要读的字" : "点最后一个要读的字"}
                </span>
                {draft.start && (
                    <span className="text-muted-foreground min-w-0 truncate text-xs">
                        起点：{formatPosition(draft.start)}
                    </span>
                )}
                {draft.end && (
                    <span className="text-muted-foreground min-w-0 truncate text-xs">
                        终点：{formatPosition(draft.end)}
                    </span>
                )}
                <div className="ml-auto flex items-center gap-2">
                    <Button variant="ghost" size="sm" onClick={beginPicking}>
                        重新选择
                    </Button>
                    <Button variant="outline" size="sm" onClick={cancelPicking}>
                        <X className="h-3.5 w-3.5" />
                        取消
                    </Button>
                </div>
            </div>
        </div>,
        document.body,
    );
}
