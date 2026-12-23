// 古诗文预览组件

"use client"

import { useState, useContext, useEffect, useMemo, useRef, useCallback } from "react"
import { Button } from "@/components/ui/button"
import { Paragraph, ParagraphData } from "./paragraph";
import { Memorize } from "./memorize";
import { StartChoiceDialog, StartPickBar } from "./memorize-start";
import {
    isMemorizeMode,
    isNoHintMode,
    isReadMode,
    MemorizeContext,
    MemorizePointerEnabledContext,
    MemorizeStartContext,
} from "./memorize-context";
import { ReadingContext, ReadingContextProvider } from "./reading-context";
import { ReadingRangeDialog, ReadingPickBar } from "./range-selector";
import { ReadingPlayer } from "./text-to-speech";
import { RevealContextProvider } from "./reveal-context";
import { MemorizeControls } from "./memorize-input";
import { DictationHot } from "./dictation-hot";
import { StarButton } from "../star";
import { Book, BookOpen, Music, Music3, FileText, FileCheck, Scissors, Waypoints } from "lucide-react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { MouseDownStatContextProvider } from "../mouse-stat-context";
import { buildPoemPlainText } from "@/lib/copy-text";

function parsePoemPath(pathname: string): { version: string; title: string } | null {
    try {
        const url = decodeURIComponent(pathname);
        const marker = "/poem/";
        const markerIndex = url.indexOf(marker);
        if (markerIndex < 0) return null;
        const rest = url.slice(markerIndex + marker.length);
        const slash = rest.indexOf("/");
        if (slash <= 0 || slash >= rest.length - 1) return null;
        return {
            version: rest.slice(0, slash),
            title: rest.slice(slash + 1),
        };
    } catch {
        return null;
    }
}

function ControlButtons({
    showTranslation,
    setShowTranslation,
    showPinyin,
    setShowPinyin,
    showNotes,
    setShowNotes,
    onRestart,
}: {
    showTranslation: boolean
    setShowTranslation: React.Dispatch<React.SetStateAction<boolean>>
    showPinyin: boolean
    setShowPinyin: React.Dispatch<React.SetStateAction<boolean>>
    showNotes: boolean
    setShowNotes: React.Dispatch<React.SetStateAction<boolean>>
    onRestart: () => void
}) {
    const { memorize } = useContext(MemorizeContext);
    const readMode = isReadMode(memorize);
    const url = decodeURI(usePathname());

    const poemParams = url.substring(url.indexOf('poem') + 5);
    const version = poemParams.substring(0, poemParams.indexOf('/'));
    const title = poemParams.substring(poemParams.indexOf('/') + 1);

    return (
        <div className="flex justify-center gap-4 my-4 flex-wrap">
            {!readMode && (
                <Button variant="outline" className="text-primary flex items-center gap-2" onClick={() => setShowTranslation(v => !v)}>
                    {showTranslation ? <BookOpen className="w-4 h-4" /> : <Book className="w-4 h-4" />}
                    <span className="hidden sm:inline">{showTranslation ? "隐藏翻译" : "显示翻译"}</span>
                </Button>
            )}
            {!readMode && (
                <Button variant="outline" className="text-primary flex items-center gap-2" onClick={() => setShowPinyin(v => !v)}>
                    {showPinyin ? <Music3 className="w-4 h-4" /> : <Music className="w-4 h-4" />}
                    <span className="hidden sm:inline">{showPinyin ? "隐藏拼音" : "显示拼音"}</span>
                </Button>
            )}
            {!isMemorizeMode(memorize) ? (
                <Button variant="outline" className="text-primary flex items-center gap-2" onClick={() => {
                    // 在 React 重新渲染前同步清除高亮属性，否则干扰 reconciliation 导致崩溃
                    (window as unknown as Record<string, unknown>).__poemHighlightSuspended = true
                    document.querySelectorAll("[data-char][data-highlight-id]").forEach((el) => {
                        if (el instanceof HTMLElement) {
                            delete el.dataset.highlightId
                            delete el.dataset.charOffset
                        }
                    })
                    setShowNotes(v => !v)
                }}>
                    {showNotes ? <FileCheck className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                    <span className="hidden sm:inline">{showNotes ? "隐藏注释" : "显示注释"}</span>
                </Button>
            ) : null}
            {!isMemorizeMode(memorize) ? (
                <Button asChild variant="outline" className="text-primary flex items-center gap-2">
                    <Link href={`/breaksentence/${version}/${title}`}>
                        <Scissors className="w-4 h-4" />
                        <span className="hidden sm:inline">断句</span>
                    </Link>
                </Button>
            ) : null}
            {!isMemorizeMode(memorize) ? (
                <Button asChild variant="outline" className="text-primary flex items-center gap-2">
                    <Link href={`/strands/${version}/${title}`}>
                        <Waypoints className="w-4 h-4" />
                        <span className="hidden sm:inline">连词</span>
                    </Link>
                </Button>
            ) : null}
            <Memorize onRestart={onRestart} version={version} title={title}></Memorize>
            {!isMemorizeMode(memorize) ? (
                <StarButton version={version} title={title}></StarButton>
            ) : null}
        </div>
    )
}

export interface PreviewData {
    mode: "poem" | "paragraph";
    preview: ParagraphData[];
}

export interface PoemPreviewProps {
    data: PreviewData;
}

/**
 * 外层只负责提供朗读 Context；内层保持原来的预览/背诵逻辑。
 */
export function PoemPreview({ data }: PoemPreviewProps) {
    return (
        <ReadingContextProvider>
            <PoemPreviewContent data={data} />
        </ReadingContextProvider>
    );
}

function PoemPreviewContent({ data }: PoemPreviewProps) {
    const {
        mode,
        preview,
    } = data;
    const [showPinyin, setShowPinyin] = useState(false)
    const [showTranslation, setShowTranslation] = useState(false)
    const [showNotes, setShowNotes] = useState(true)  // 默认显示注释
    const { memorize, setMemorize } = useContext(MemorizeContext);
    const reading = useContext(ReadingContext);
    const readMode = isReadMode(memorize);
    const contentRef = useRef<HTMLDivElement>(null);
    // 站内字母键盘（手机用）：打开时正文停用「点/划字格看答案」，只认按键与「提示」
    const [keyboardOpen, setKeyboardOpen] = useState(false);
    // 空白模式的起始字（字格编号，精确到字）。换一篇会重新挂载；
    // 退出再进空白模式时保留上次起点，但会重新弹出选择遮罩让用户确认。
    const [startSlot, setStartSlot] = useState<string | null>(null);
    const [startChar, setStartChar] = useState("");
    // 每次选起点都 +1：即使重复选同一个字，也能把已揭开的答案清空、重新开始
    const [startEpoch, setStartEpoch] = useState(0);
    // 「从哪儿开始」对话框是否打开
    const [startDialogOpen, setStartDialogOpen] = useState(false);
    // 是否正在让用户点选起始字
    const [picking, setPicking] = useState(false);
    // 每次「重新开始」+1：重挂载正文与揭字状态，随机模式会重新掷骰
    const [restartEpoch, setRestartEpoch] = useState(0);

    const pathname = usePathname();
    const parsedPath = parsePoemPath(pathname);
    const version = parsedPath?.version ?? "";
    const title = parsedPath?.title ?? "";

    const pickStart = useCallback((slot: string, char: string) => {
        setStartSlot(slot);
        setStartChar(char);
        setStartEpoch((epoch) => epoch + 1);
        setStartDialogOpen(false);
        setPicking(false);
    }, []);

    /** 快捷「从头开始」：找正文第一个非标点字格 */
    const pickFirst = useCallback(() => {
        const root = contentRef.current;
        if (!root) return;
        const cells = Array.from(root.querySelectorAll<HTMLElement>("[data-char-slot]"));
        const first = cells.find(
            (el) => !el.hasAttribute("data-punct") && (el.dataset.char ?? "").trim() !== "",
        ) ?? cells[0];
        const slot = first?.dataset.charSlot;
        if (!slot) return;
        pickStart(slot, first?.dataset.char ?? "");
    }, [pickStart]);

    /** 从指定段落的第一个正文字开始 */
    const pickParagraph = useCallback((paragraph: number) => {
        const root = contentRef.current;
        if (!root) return;
        const section = root.querySelector<HTMLElement>(`[data-para-index="${paragraph}"]`);
        if (!section) return;
        const cells = Array.from(section.querySelectorAll<HTMLElement>("[data-char-slot]"));
        const first = cells.find(
            (el) => !el.hasAttribute("data-punct") && (el.dataset.char ?? "").trim() !== "",
        ) ?? cells[0];
        const slot = first?.dataset.charSlot;
        if (!slot) return;
        pickStart(slot, first?.dataset.char ?? "");
    }, [pickStart]);

    const beginStartDialog = useCallback(() => {
        setKeyboardOpen(false);
        setPicking(false);
        setStartDialogOpen(true);
    }, []);

    const beginPicking = useCallback(() => {
        setKeyboardOpen(false);
        setStartDialogOpen(false);
        setPicking(true);
    }, []);

    const cancelStartDialog = useCallback(() => {
        setStartDialogOpen(false);
        // 首次进入还没选起点：取消就回到阅读模式；已有起点则保留当前背诵进度
        if (!startSlot) {
            delete (window as unknown as Record<string, unknown>).__poemMemorizeMode;
            setMemorize(NaN);
        }
    }, [startSlot, setMemorize]);

    const cancelPicking = useCallback(() => {
        setPicking(false);
        if (!startSlot) {
            delete (window as unknown as Record<string, unknown>).__poemMemorizeMode;
            setMemorize(NaN);
        }
    }, [startSlot, setMemorize]);

    /**
     * 重新开始：清空已揭开的字，回到本次背诵的起点。
     * 通过重挂载正文让随机模式重新掷骰，也重置 Char/Sentence 的局部状态。
     */
    const restart = useCallback(() => {
        setPicking(false);
        setStartDialogOpen(false);
        setRestartEpoch((epoch) => epoch + 1);

        // 等重挂载后的 DOM 出来，再把起点滚回视野
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                const root = contentRef.current;
                if (!root) return;
                const target =
                    (isNoHintMode(memorize)
                        ? root.querySelector<HTMLElement>('[data-start-char="1"]')
                        : null) ??
                    root.querySelector<HTMLElement>("[data-char-slot]");
                if (!target) return;
                const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                target.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
            });
        });
    }, [memorize]);

    const startValue = useMemo(
        () => ({
            startSlot,
            startChar,
            startDialogOpen,
            picking,
            beginStartDialog,
            beginPicking,
            cancelStartDialog,
            cancelPicking,
            pickStart,
            pickFirst,
            pickParagraph,
        }),
        [
            startSlot,
            startChar,
            startDialogOpen,
            picking,
            beginStartDialog,
            beginPicking,
            cancelStartDialog,
            cancelPicking,
            pickStart,
            pickFirst,
            pickParagraph,
        ],
    );

    // 复制正文时按字格重建纯文本：避免浏览器在字与字之间插换行、把拼音抄进剪贴板。
    // 用原生 copy 事件（而不是 React 的 onCopy）：浏览器触发复制时事件目标可能不在
    // 正文容器上，只有挂在 document 上才不会漏掉。
    useEffect(() => {
        const handleCopy = (e: ClipboardEvent) => {
            if (isMemorizeMode(memorize)) return;  // 背诵模式正文本就不可选
            const root = contentRef.current;
            const selection = window.getSelection();
            if (!root || !selection || selection.isCollapsed) return;
            // 选区跨出正文容器时交给浏览器默认处理
            if (!root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return;
            const text = buildPoemPlainText(root, selection);
            if (!text || !e.clipboardData) return;
            e.clipboardData.setData("text/plain", text);
            e.preventDefault();
        };
        document.addEventListener("copy", handleCopy);
        return () => document.removeEventListener("copy", handleCopy);
    }, [memorize]);

    // 退出背诵时收起站内键盘，避免面板悬在阅读模式上
    useEffect(() => {
        if (!isMemorizeMode(memorize)) setKeyboardOpen(false);
        if (!isNoHintMode(memorize)) {
            setPicking(false);
            setStartDialogOpen(false);
        }
    }, [memorize]);

    useEffect(() => {
        if (!isMemorizeMode(memorize)) setShowNotes(true);
        else {
            // 背诵模式切换时也需要清除高亮属性
            (window as unknown as Record<string, unknown>).__poemHighlightSuspended = true
            document.querySelectorAll("[data-char][data-highlight-id]").forEach((el) => {
                if (el instanceof HTMLElement) {
                    delete el.dataset.highlightId
                    delete el.dataset.charOffset
                }
            })
            setShowNotes(false);
        }
    }, [memorize]);

    // 朗读模式不展示翻译/拼音/注释，避免提前看到答案
    useEffect(() => {
        if (readMode) {
            setShowTranslation(false);
            setShowPinyin(false);
            setKeyboardOpen(false);
            setPicking(false);
            setStartDialogOpen(false);
        }
    }, [readMode]);

    return (
        <MemorizeStartContext.Provider value={startValue}>
            <div
                className={`max-w-full mx-auto poem-container ${readMode && reading.range ? "pb-28" : ""}`}
                ref={contentRef}
            >
                <ControlButtons
                    showTranslation={showTranslation}
                    setShowTranslation={setShowTranslation}
                    showPinyin={showPinyin}
                    setShowPinyin={setShowPinyin}
                    showNotes={showNotes}
                    setShowNotes={setShowNotes}
                    onRestart={restart}
                />
                <MouseDownStatContextProvider>
                    {/* 背诵模式下在电脑上敲隐藏字的拼音首字母即可显示该字 */}
                    <RevealContextProvider
                        key={`${memorize}-${startSlot ?? "none"}-${startEpoch}-${restartEpoch}`}
                        memorize={memorize}
                        startSlot={startSlot}
                        startEpoch={startEpoch}
                    >
                        <MemorizePointerEnabledContext.Provider value={!keyboardOpen && !readMode}>
                        <MemorizeControls
                            rootRef={contentRef}
                            keyboardOpen={keyboardOpen}
                            onOpenKeyboard={() => setKeyboardOpen(true)}
                            onCloseKeyboard={() => setKeyboardOpen(false)}
                        />
                        <div key={restartEpoch} className={mode === "poem" ? "text-center" : "text-left"}>
                            {preview.map((paragraph, pIdx) => (
                                <div key={pIdx} className={mode === "paragraph" ? "my-4" : ""}>
                                    <Paragraph
                                        para={paragraph}
                                        showPinyin={showPinyin}
                                        showTranslation={showTranslation}
                                        mode={mode}
                                        showNotes={showNotes}
                                        slotBase={`p${pIdx}-`}
                                        paraIndex={pIdx}
                                    />
                                </div>
                            ))}
                        </div>

                        <ReadingPlayer
                            version={version}
                            title={title}
                            contentRef={contentRef}
                        />
                        </MemorizePointerEnabledContext.Provider>
                    </RevealContextProvider>
                </MouseDownStatContextProvider>
                <DictationHot />
            </div>
            <StartChoiceDialog
                paragraphs={preview}
                unit={mode === "poem" ? "行" : "段"}
            />
            <StartPickBar />
            <ReadingRangeDialog paragraphs={preview} mode={mode} />
            <ReadingPickBar />
        </MemorizeStartContext.Provider>
    )
}
