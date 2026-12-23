// 古诗文汉字组件

"use client"

import { useState, useContext, useEffect } from "react";
import {
    isCharHideMode,
    isFirstCharMode,
    isMemorizeMode,
    isNoHintMode,
    isReadMode,
    isSentenceHideMode,
    isSlotAfterEnd,
    isSlotBeforeStart,
    isSlotInRange,
    MemorizeContext,
    MemorizePointerEnabledContext,
    MemorizeStartContext,
} from "./memorize-context";
import { ReadingContext } from "./reading-context";
import { RevealContext } from "./reveal-context";
import { isBlank, isPunctuation } from "@/lib/poem-text";
import { punctKind } from "@/lib/punctuation";
import { pinyinInitial } from "@/lib/pinyin";
import { MouseDownStatContext } from "../mouse-stat-context";

export type CharData = {
    char: string
    pinyin?: string
    note?: { title: string; content: string }[]
    frequency?: number
}

enum CharMode{
    Read = 0,
    Memorize = 1,
    ShowAnswer = 2,
    FirstChar = 3  // 首字提示模式：该字是首字，显示
}

export function Char({
    data,
    showPinyin,
    highlight,
    isFirstChar,  // 是否是首字
    unitHidden = false,  // 是否处于「被隐藏的整句」中（仅随机隐藏整句模式使用）
    squeeze = false,  // 是否紧跟在另一个标点之后（标点挤压）
    slot,  // 该字在全文中的稳定编号，供「输入首字母显示隐藏字」与背诵起点定位
}: {
    data: CharData
    showPinyin: boolean
    highlight: boolean
    isFirstChar?: boolean
    unitHidden?: boolean
    squeeze?: boolean
    slot?: string
}) {
    const { memorize } = useContext(MemorizeContext);
    const { revealed } = useContext(RevealContext);
    const { startSlot, picking } = useContext(MemorizeStartContext);
    const reading = useContext(ReadingContext);
    // 站内字母键盘打开时关掉「点/划字格看答案」，只认按键
    const pointerEnabled = useContext(MemorizePointerEnabledContext);
    const [ memorizeMode, setMemorizeMode ] = useState(CharMode.Read);
    const mouseDownStat = useContext(MouseDownStatContext);

    // 标点单独给宽度（点号 1 字位、半角括号 0.5 字位…），见 app/poem-preview.css
    const kind = punctKind(data.char);
    const punctAttr = kind !== "none" && kind !== "space" ? kind : undefined;

    // 朗读模式：区间内隐藏、区间外显示，标点常显
    const readMode = isReadMode(memorize);
    const readRange = readMode ? reading.range : null;
    const readPicking = readMode && (reading.picking !== null || reading.dialogOpen);
    const inReadRange = readMode && isSlotInRange(slot, readRange?.start ?? null, readRange?.end ?? null);
    const readBefore = readMode && !!readRange && !inReadRange && isSlotBeforeStart(slot, readRange.start);
    const readAfter = readMode && !!readRange && !inReadRange && isSlotAfterEnd(slot, readRange.end);
    const isActive = readMode && !!slot && reading.activeSlot === slot;
    const isDraftStart = readMode && reading.picking !== null && reading.draft.start === slot;
    const isDraftEnd = readMode && reading.picking !== null && reading.draft.end === slot;

    useEffect(() => {
        // 朗读模式：正文字先隐藏，标点照常显示
        if (readMode) {
            setMemorizeMode(isPunctuation(data.char) || isBlank(data.char) ? CharMode.Read : CharMode.Memorize);
        }
        // 空白背诵模式：正文连同标点一起隐藏，整篇只剩空白（空白字符本就看不见，不必藏）
        else if (isNoHintMode(memorize)) {
            setMemorizeMode(isBlank(data.char) ? CharMode.Read : CharMode.Memorize);
        }
        // 其它背诵模式下：标点是断句依据，空白只是排版占位，都不参与隐藏
        else if (isPunctuation(data.char) || isBlank(data.char)) setMemorizeMode(CharMode.Read);
        else if (isFirstCharMode(memorize)) {
            // 首字提示模式：是首字就显示，否则隐藏
            setMemorizeMode(isFirstChar ? CharMode.FirstChar : CharMode.Memorize);
        }
        else if (isSentenceHideMode(memorize)) {
            // 随机隐藏整句模式：整句是否隐藏由父组件（Sentence）统一掷骰决定
            setMemorizeMode(unitHidden ? CharMode.Memorize : CharMode.Read);
        }
        else if (isCharHideMode(memorize)) setMemorizeMode(Math.random() < memorize ? CharMode.Memorize : CharMode.Read);
        else setMemorizeMode(CharMode.Read);
    }, [memorize, data.char, isFirstChar, unitHidden, readMode]);

    // 键盘输入首字母命中的字：与鼠标划过一样按「已看过答案」呈现（见 memorize-input.tsx）
    const shownByKey = !!slot && revealed.has(slot);
    let mode = shownByKey && memorizeMode === CharMode.Memorize ? CharMode.ShowAnswer : memorizeMode;

    // 空白背诵模式：字格只占位、不画下划线，也不显示拼音（拼音会把答案的声母直接送出去）。
    // 起点之前的字直接显示原文（弱化颜色），既方便看上下文，也不参与逐个揭字。
    // 选起点（picking）时整篇暂时显示原文，方便用户点选。
    const blank = isNoHintMode(memorize);
    const blankLike = blank || readMode;
    const beforeStart = blank && !picking && isSlotBeforeStart(slot, startSlot);
    const isStartChar = blank && !picking && !!slot && slot === startSlot;

    if (blank) {
        if (picking) mode = isBlank(data.char) ? CharMode.Read : CharMode.ShowAnswer;
        else if (isBlank(data.char)) mode = CharMode.Read;
        else if (beforeStart || shownByKey) mode = CharMode.ShowAnswer;
        else mode = CharMode.Memorize;
    }

    if (readMode) {
        if (readPicking) {
            mode = isBlank(data.char) ? CharMode.Read : CharMode.ShowAnswer;
        } else if (isPunctuation(data.char) || isBlank(data.char)) {
            mode = CharMode.Read;
        } else if (!readRange || readBefore || readAfter || shownByKey) {
            mode = CharMode.ShowAnswer;
        } else {
            mode = CharMode.Memorize;
        }
    }

    const readingAttrs = {
        "data-reading-active": isActive ? "1" : undefined,
        "data-reading-start": isDraftStart ? "1" : undefined,
        "data-reading-end": isDraftEnd ? "1" : undefined,
    };

    if (mode !== CharMode.Memorize){
        return (
            <div
                data-char={data.char}
                data-char-slot={slot}
                data-punct={punctAttr}
                data-squeeze={squeeze ? "1" : undefined}
                data-skipped={beforeStart || readBefore || readAfter ? "1" : undefined}
                data-picking={picking || readPicking ? "1" : undefined}
                data-start-char={isStartChar ? "1" : undefined}
                title={isStartChar ? "背诵起点" : undefined}
                {...readingAttrs}
                className={`
                    inline-block justify-center
                    ${mode === CharMode.Read || mode === CharMode.FirstChar ? "text-primary" : beforeStart || readBefore || readAfter ? "text-muted-foreground" : "text-[var(--theme-color)]"}
                    ${highlight ? "bg-yellow-100" : ""}
                    ${picking || readPicking ? "cursor-pointer rounded-sm transition-colors hover:bg-primary/15" : ""}
                    ${isStartChar || isDraftStart || isDraftEnd ? "ring-2 ring-primary/60 rounded-sm bg-primary/10" : ""}
                    ${isActive ? "bg-brand-muted rounded-sm" : ""}
                    relative
                    ${isMemorizeMode(memorize) ? "select-none" : ""}
                `}
            >
                <span className="char-cell inline-flex flex-col items-center cursor-pointer">
                    {showPinyin && !blankLike && (
                        <span className="char-pinyin text-gray-500 leading-none">{data.pinyin || ""}</span>
                    )}
                    {/* 注释（无论单字还是多字）统一由 Sentence 用 WordNotePopover 包裹，
                        这里只负责画字本身 */}
                    {data.char}
                </span>
            </div>
        );
    }

    function handleMouseOver() {
        // 空白模式/朗读模式整篇是空白，划过就揭开会让「逐个背」失去意义，只认点击与键盘
        if (pointerEnabled && !blankLike && mouseDownStat && mode === CharMode.Memorize)
            setMemorizeMode(CharMode.ShowAnswer);
    }

    function handleMouseDown() {
        // 空白模式/朗读模式由 MemorizeControls / 播放器统一处理，这里不再单独揭开被点的那格
        if (pointerEnabled && !blankLike && mode === CharMode.Memorize)
            setMemorizeMode(CharMode.ShowAnswer);
    }

    return (
        <div
            data-char={data.char}
            data-punct={punctAttr}
            data-squeeze={squeeze ? "1" : undefined}
            // 供「输入首字母显示隐藏字」定位：这是第几个字、该敲哪颗键、以及它正被隐藏
            data-char-slot={slot}
            data-initial={pinyinInitial(data.pinyin) || undefined}
            data-hidden="1"
            data-start-char={isStartChar ? "1" : undefined}
            title={isStartChar ? "背诵起点" : undefined}
            {...readingAttrs}
            className={`inline-block justify-center text-primary ${highlight ? "bg-yellow-100" : ""} ${isStartChar ? "ring-2 ring-primary/60 rounded-sm bg-primary/10" : ""} relative select-none`}
            onMouseOver={handleMouseOver}
            onMouseDown={handleMouseDown}
        >
            <span className="char-cell inline-flex flex-col items-center cursor-pointer">
                {showPinyin && !blankLike && (
                    <span className="char-pinyin text-gray-500 leading-none">{data.pinyin || ""}</span>
                )}
                {/* 空白/朗读模式只留一个不可见的占位字符，撑住行高与字格宽度 */}
                <span>
                    {blankLike ? "\u00A0" : "__"}
                </span>
            </span>
        </div>
    )
}
