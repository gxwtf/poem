// 古诗文背诵组件

"use client";

import { useContext, useEffect, useRef, useState } from "react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { CircleQuestionMark, Brain, Lightbulb, EyeOff, Rows3, RotateCcw, Square, Volume2 } from "lucide-react";
import { toast } from "sonner";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
    clamp01,
    isCharHideMode,
    isFirstCharMode,
    isNoHintMode,
    isReadMode,
    isSentenceHideMode,
    MEMORIZE_FIRST_CHAR,
    MEMORIZE_NO_HINT,
    MEMORIZE_READ,
    MemorizeContext,
    MemorizeStartContext,
    sentenceHideDifficulty,
    sentenceHideValue,
} from "./memorize-context";
import { ReadingContext } from "./reading-context";

/**
 * 进入背诵模式前同步清除正文的高亮属性。
 * 必须在 setMemorize 之前、React 渲染前完成，否则旧 rAF 闭包会重新应用高亮导致崩溃
 */
function suspendHighlight() {
    (window as unknown as Record<string, unknown>).__poemMemorizeMode = true;
    document.querySelectorAll("[data-char][data-highlight-id]").forEach((el) => {
        if (el instanceof HTMLElement) {
            delete el.dataset.highlightId
            delete el.dataset.charOffset
        }
    })
}

/** 背诵方式按钮：图标 + 名称 + 一行说明 */
function ModeButton({
    icon,
    title,
    hint,
    onClick,
    disabled = false,
}: {
    icon: React.ReactNode
    title: string
    hint: string
    onClick: () => void
    disabled?: boolean
}) {
    return (
        <Button
            variant="outline"
            onClick={onClick}
            disabled={disabled}
            className="h-auto w-full justify-start gap-3 px-3 py-2 text-left whitespace-normal"
        >
            {icon}
            <span className="flex flex-col items-start gap-0.5">
                <span className="text-sm">{title}</span>
                <span className="text-muted-foreground text-xs font-normal">{hint}</span>
            </span>
        </Button>
    );
}

/** 重新开始：确认后清空已揭开的字，回到本次背诵的起点 */
function RestartButton({ onRestart }: { onRestart: () => void }) {
    return (
        <AlertDialog>
            <AlertDialogTrigger asChild>
                <Button variant="outline" className="text-primary flex items-center gap-2">
                    <RotateCcw className="w-4 h-4" />
                    <span>重新开始</span>
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="sm:max-w-md">
                <AlertDialogHeader>
                    <AlertDialogTitle>重新开始背诵？</AlertDialogTitle>
                    <AlertDialogDescription>
                        已揭开的字会全部清空，并回到本次背诵的起点。
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>取消</AlertDialogCancel>
                    <AlertDialogAction
                        onClick={onRestart}
                        className="bg-brand text-brand-foreground hover:bg-brand/90"
                    >
                        重新开始
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

export function Memorize({
    onRestart,
    version,
    title,
}: {
    onRestart: () => void;
    version: string;
    title: string;
}) {
    const { memorize, setMemorize } = useContext(MemorizeContext);
    const { beginStartDialog } = useContext(MemorizeStartContext);
    const reading = useContext(ReadingContext);
    const [checkingReadAudio, setCheckingReadAudio] = useState(false);
    // 音频可用性检查的请求序号：切换其他背诵方式/卸载时 +1，过期的响应不能再进入朗读模式
    const readCheckSeqRef = useRef(0);
    const checkingReadAudioRef = useRef(false);
    // 隐藏难度（0~1）：两种随机隐藏模式共用，非法输入回退到 0.5
    const [difficultyText, setDifficultyText] = useState("0.5");
    const parsedDifficulty = parseFloat(difficultyText);
    const difficulty = isNaN(parsedDifficulty) ? 0.5 : clamp01(parsedDifficulty);

    useEffect(() => () => {
        readCheckSeqRef.current += 1;
        checkingReadAudioRef.current = false;
    }, []);

    function cancelReadCheck() {
        readCheckSeqRef.current += 1;
        checkingReadAudioRef.current = false;
        setCheckingReadAudio(false);
    }

    function enterMode(mode: number) {
        cancelReadCheck();
        suspendHighlight();
        setMemorize(mode);
        // 空白模式先让用户选「从头开始 / 指定段落 / 在正文里点一个字」
        if (isNoHintMode(mode)) beginStartDialog();
    }

    async function enterReadMode() {
        if (checkingReadAudioRef.current) return;
        checkingReadAudioRef.current = true;
        setCheckingReadAudio(true);
        const seq = readCheckSeqRef.current + 1;
        readCheckSeqRef.current = seq;
        try {
            const params = new URLSearchParams({ version, title });
            const response = await fetch(`/api/tts/status?${params.toString()}`, { cache: "no-store" });
            const payload: unknown = await response.json().catch(() => null);
            // 等待期间用户点了其他背诵方式或组件已卸载：放弃这次检查结果
            if (seq !== readCheckSeqRef.current) return;
            const available = Boolean(
                payload
                && typeof payload === "object"
                && (payload as { available?: unknown }).available === true,
            );
            if (!response.ok || !available) {
                toast.error("本篇暂无音频");
                return;
            }
            if (seq !== readCheckSeqRef.current) return;
            checkingReadAudioRef.current = false;
            setCheckingReadAudio(false);
            suspendHighlight();
            setMemorize(MEMORIZE_READ);
            reading.beginDialog();
        } catch (error) {
            if (seq !== readCheckSeqRef.current) return;
            console.error("[reading] 检查朗读音频失败", error);
            toast.error("朗读音频加载失败，请稍后重试");
        } finally {
            if (seq === readCheckSeqRef.current) {
                checkingReadAudioRef.current = false;
                setCheckingReadAudio(false);
            }
        }
    }

    function quitMemorizeMode() {
        reading.clear();
        delete (window as unknown as Record<string, unknown>).__poemMemorizeMode;
        setMemorize(NaN);
    }

    if (isNaN(memorize)){
        return (
            <>
                <Popover>
                    <PopoverTrigger asChild>
                        <Button variant="outline" className="text-primary flex items-center gap-2">
                            <Brain className="w-4 h-4" />
                            <span className="hidden sm:inline">背诵</span>
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-72">
                        <h4 className="flex items-center gap-2 font-medium">
                            <Brain className="w-4 h-4" />
                            背诵古诗文
                        </h4>
                        <p className="text-muted-foreground mt-1 text-xs">
                            选择一种方式开始背诵，按住鼠标左键划过空白处或输入下一个字的拼音首字母可查看答案。
                        </p>
                        <div className="mt-3 flex items-center justify-between gap-3">
                            <Label htmlFor="difficulty" className="flex items-center gap-1 text-sm">
                                <Popover>
                                    <PopoverTrigger className="flex items-center gap-1">
                                        隐藏难度<CircleQuestionMark className="w-4 h-4" />
                                    </PopoverTrigger>
                                    <PopoverContent>
                                        <p>
                                            隐藏难度是一个 (0,1] 之间的实数：随机隐藏单字时，表示每个字被隐藏的概率；
                                            随机隐藏整句时，表示每一句被隐藏的概率。该值越大，难度越高。
                                        </p>
                                    </PopoverContent>
                                </Popover>
                            </Label>
                            <Input
                                type="number"
                                id="difficulty"
                                min="0"
                                max="1"
                                step="0.1"
                                className="h-8 w-20 text-center"
                                value={difficultyText}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                                    setDifficultyText(e.currentTarget.value)
                                }}
                                // 失焦时收敛非法/越界输入，避免「显示 1.5 实际按 1 隐藏」的困惑
                                onBlur={() => setDifficultyText(String(difficulty))}
                            />
                        </div>
                        <div className="mt-3 flex flex-col gap-2">
                            <ModeButton
                                icon={<EyeOff className="w-4 h-4" />}
                                title="随机隐藏单字"
                                hint="每个字按难度随机隐藏"
                                onClick={() => enterMode(difficulty)}
                            />
                            <ModeButton
                                icon={<Rows3 className="w-4 h-4" />}
                                title="随机隐藏整句"
                                hint="按标点断句，整句随机隐藏"
                                onClick={() => enterMode(sentenceHideValue(difficulty))}
                            />
                            <ModeButton
                                icon={<Lightbulb className="w-4 h-4" />}
                                title="首字提示"
                                hint="只显示每句的首字"
                                onClick={() => enterMode(MEMORIZE_FIRST_CHAR)}
                            />
                            <ModeButton
                                icon={<Square className="w-4 h-4" />}
                                title="空白模式"
                                hint="背一个字看一个字，可从头或指定位置开始"
                                onClick={() => enterMode(MEMORIZE_NO_HINT)}
                            />
                            <ModeButton
                                icon={<Volume2 className="w-4 h-4" />}
                                title="朗读模式"
                                hint="听音频，文字逐字揭开，可调进度与倍速"
                                onClick={() => { void enterReadMode(); }}
                                disabled={checkingReadAudio}
                            />
                        </div>
                        <p className="text-muted-foreground mt-2 text-xs">
                            朗读模式先选一段区间，播放本地预生成的音频；换段落无需等待。
                        </p>
                    </PopoverContent>
                </Popover>
            </>
        );
    }

    // 各背诵模式都显示结束按钮，并在按钮上标注当前方式与难度
    const readMode = isReadMode(memorize);
    const modeName = readMode
        ? "朗读模式"
        : isNoHintMode(memorize)
        ? "空白模式"
        : isFirstCharMode(memorize)
        ? "首字提示"
        : isSentenceHideMode(memorize)
            ? `整句隐藏 ${Math.round(sentenceHideDifficulty(memorize) * 100)}%`
            : isCharHideMode(memorize)
                ? `单字隐藏 ${Math.round(memorize * 100)}%`
                : "";

    return (
        <div className="flex flex-wrap items-center justify-center gap-2">
            {!readMode && <RestartButton onRestart={onRestart} />}
            <Button variant="destructive" onClick={quitMemorizeMode} className="flex items-center gap-2">
                <Brain className="w-4 h-4" />
                <span className="hidden sm:inline">{readMode ? "结束朗读" : "结束背诵"}</span>
                {modeName && <span className="text-xs opacity-80 hidden sm:inline">{modeName}</span>}
            </Button>
        </div>
    )
}
