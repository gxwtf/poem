/*
此文件定义了一个 Context 和一个 Context Provider，用于设置阅读模式/背诵模式。
其中，memorize 的值为 NaN，表示当前处于阅读模式；值为实数时，表示处于背诵模式。

memorize 的取值约定：
- NaN：阅读模式
- (0, 1]：随机隐藏单字模式，值表示原文中每个字被隐藏的概率
- -1（MEMORIZE_FIRST_CHAR）：首字提示模式（只显示每小句首字）
- [-3, -2]：随机隐藏整句模式，隐藏概率 = -(memorize + 2) ∈ [0, 1]
- -4（MEMORIZE_NO_HINT）：空白背诵模式（不显示任何占位，只有空白，点击或敲首字母逐个显示）
- -5（MEMORIZE_READ）：朗读模式（播放 TTS 音频，按音频时间逐字显示）

更多信息可以参考：https://yuanbao.tencent.com/bot/app/share/chat/9Nrl3oZXWLuh

Author: wchengk09
*/

"use client";

import React, { createContext, useCallback, useMemo, useState } from "react";

export type MemorizeType = number;

/** 首字提示模式的标记值 */
export const MEMORIZE_FIRST_CHAR = -1;

/** 随机隐藏整句模式的基准值：难度为 0 时取该值，难度为 1 时取 -3 */
export const MEMORIZE_SENTENCE_BASE = -2;

/** 随机隐藏整句模式的下限值：难度为 1 时取该值 */
export const MEMORIZE_SENTENCE_MIN = MEMORIZE_SENTENCE_BASE - 1;

/**
 * 空白背诵模式的标记值。
 * 该模式连下划线占位都不给，整篇只剩空白（标点照常显示），
 * 每点击一次或敲对下一个字的拼音首字母，才显示一个字。
 */
export const MEMORIZE_NO_HINT = -4;

/**
 * 朗读模式的标记值。
 * 进入后先选区间，播放整篇/区间音频时按逐字时间揭开文字。
 */
export const MEMORIZE_READ = -5;

/** 把任意数值收敛到 [0, 1]，NaN 视为 0 */
export function clamp01(value: number): number {
    if (isNaN(value)) return 0;
    return Math.min(1, Math.max(0, value));
}

/** 是否处于背诵模式（阅读模式为 NaN） */
export function isMemorizeMode(memorize: MemorizeType): boolean {
    return !isNaN(memorize);
}

/** 是否是随机隐藏单字模式 */
export function isCharHideMode(memorize: MemorizeType): boolean {
    return !isNaN(memorize) && memorize > 0;
}

/** 是否是首字提示模式 */
export function isFirstCharMode(memorize: MemorizeType): boolean {
    return memorize === MEMORIZE_FIRST_CHAR;
}

/** 是否是随机隐藏整句模式（取值范围 [-3, -2]；-4 已是空白背诵模式） */
export function isSentenceHideMode(memorize: MemorizeType): boolean {
    return !isNaN(memorize) && memorize <= MEMORIZE_SENTENCE_BASE && memorize >= MEMORIZE_SENTENCE_MIN;
}

/** 是否是空白背诵模式（不显示任何占位） */
export function isNoHintMode(memorize: MemorizeType): boolean {
    return memorize === MEMORIZE_NO_HINT;
}

/** 是否是朗读模式 */
export function isReadMode(memorize: MemorizeType): boolean {
    return memorize === MEMORIZE_READ;
}

/** 由隐藏概率（0~1）得到随机隐藏整句模式的 memorize 取值 */
export function sentenceHideValue(difficulty: number): MemorizeType {
    return MEMORIZE_SENTENCE_BASE - clamp01(difficulty);
}

/** 由 memorize 取值反解随机隐藏整句模式的隐藏概率 */
export function sentenceHideDifficulty(memorize: MemorizeType): number {
    return clamp01(MEMORIZE_SENTENCE_BASE - memorize);
}

/**
 * 背诵模式下是否允许「点/划过字格直接看答案」。
 * 站内字母键盘打开时置 false：此时整篇只认按键与「提示」，避免手指误触把答案点开。
 */
export const MemorizePointerEnabledContext = createContext<boolean>(true);

/** 段落区间（闭区间，下标从 0 开始） */
export type MemorizeRange = { start: number; end: number };

export const MemorizeContext = createContext<{
    memorize: MemorizeType;
    setMemorize: (memorize: MemorizeType) => void;
    /** 区间选择状态（预留给朗读等区间功能，默认不启用） */
    rangeMode: boolean;
    setRangeMode: (enabled: boolean) => void;
    range: MemorizeRange;
    setRange: (start: number, end: number) => void;
    charRange: MemorizeRange | null;
    setCharRange: (start: number | null, end: number | null) => void;
}>({
    memorize: NaN,
    setMemorize: (memorize: MemorizeType) => { if(memorize){} },
    rangeMode: false,
    setRangeMode: () => { },
    range: { start: 0, end: 0 },
    setRange: () => { },
    charRange: null,
    setCharRange: () => { },
});

/** 字格在全文中的位置：第几段、第几句、句内第几个字（均从 0 开始） */
export type CharSlotPosition = {
    para: number;
    sentence: number;
    char: number;
};

/** 解析字格编号 `p{段}-s{句}-{字}`；格式不符时返回 null */
export function parseCharSlot(slot: string | null | undefined): CharSlotPosition | null {
    if (!slot) return null;
    const match = /^p(\d+)-s(\d+)-(\d+)$/.exec(slot);
    if (!match) return null;
    return {
        para: Number(match[1]),
        sentence: Number(match[2]),
        char: Number(match[3]),
    };
}

/** 按阅读顺序比较两个字格位置 */
export function compareCharSlot(a: CharSlotPosition, b: CharSlotPosition): number {
    return a.para - b.para || a.sentence - b.sentence || a.char - b.char;
}

/** slot 是否在起点之前；没有起点或编号无法解析时不跳过任何字 */
export function isSlotBeforeStart(
    slot: string | null | undefined,
    startSlot: string | null,
): boolean {
    const current = parseCharSlot(slot);
    const start = parseCharSlot(startSlot);
    if (!current || !start) return false;
    return compareCharSlot(current, start) < 0;
}

/** slot 是否在朗读区间内（闭区间）；编号无法解析时返回 false */
export function isSlotInRange(
    slot: string | null | undefined,
    startSlot: string | null,
    endSlot: string | null,
): boolean {
    const current = parseCharSlot(slot);
    const start = parseCharSlot(startSlot);
    const end = parseCharSlot(endSlot);
    if (!current || !start || !end) return false;
    return compareCharSlot(current, start) >= 0 && compareCharSlot(current, end) <= 0;
}

/** slot 是否在朗读区间之后（闭区间） */
export function isSlotAfterEnd(
    slot: string | null | undefined,
    endSlot: string | null,
): boolean {
    const current = parseCharSlot(slot);
    const end = parseCharSlot(endSlot);
    if (!current || !end) return false;
    return compareCharSlot(current, end) > 0;
}

/**
 * 空白模式的背诵起点（具体到字）。
 * 起点之前的字直接显示原文、不参与逐个揭字；起点及之后的字照常隐藏。
 * 进入空白模式时先弹「从哪儿开始」对话框；选「在正文里点一个字」后才进入点选模式。
 */
export const MemorizeStartContext = createContext<{
    /** 第一个要背的字格编号；null 表示还没选 */
    startSlot: string | null;
    /** 起点字，用于界面展示 */
    startChar: string;
    /** 「从哪儿开始」对话框是否打开 */
    startDialogOpen: boolean;
    /** 是否正在让用户点选起始字 */
    picking: boolean;
    /** 打开「从哪儿开始」对话框 */
    beginStartDialog: () => void;
    /** 从对话框进入「在正文里点一个字」模式 */
    beginPicking: () => void;
    /** 关闭对话框：首次进入时退出空白模式；已有起点时回到当前起点继续 */
    cancelStartDialog: () => void;
    /** 关闭点选条：首次进入时退出空白模式；已有起点时回到当前起点继续 */
    cancelPicking: () => void;
    /** 选中某个字格作为起点 */
    pickStart: (slot: string, char: string) => void;
    /** 快捷从头开始（选全文第一个正文字） */
    pickFirst: () => void;
    /** 从指定段落的第一个正文字开始 */
    pickParagraph: (paragraph: number) => void;
}>({
    startSlot: null,
    startChar: "",
    startDialogOpen: false,
    picking: false,
    beginStartDialog: () => { },
    beginPicking: () => { },
    cancelStartDialog: () => { },
    cancelPicking: () => { },
    pickStart: () => { },
    pickFirst: () => { },
    pickParagraph: () => { },
});

// 用法：const { memorize, setMemorize } = useContext(MemorizeContext);
// 前提是你必须在父组件中使用了下文的 MemorizeContextProvider

export function MemorizeContextProvider(props: { children: React.ReactNode }) {
    const [memorize, setMemorize] = useState<MemorizeType>(NaN);
    const [rangeMode, setRangeMode] = useState(false);
    const [range, setRangeState] = useState<MemorizeRange>({ start: 0, end: 0 });
    const [charRange, setCharRangeState] = useState<MemorizeRange | null>(null);

    const setRange = useCallback((start: number, end: number) => {
        setRangeState({ start, end });
    }, []);
    const setCharRange = useCallback((start: number | null, end: number | null) => {
        setCharRangeState(start === null || end === null ? null : { start, end });
    }, []);

    const value = useMemo(
        () => ({
            memorize,
            setMemorize,
            rangeMode,
            setRangeMode,
            range,
            setRange,
            charRange,
            setCharRange,
        }),
        [memorize, rangeMode, range, charRange, setRange, setCharRange],
    );

    return (
        <MemorizeContext.Provider value={value}>
            {props.children}
        </MemorizeContext.Provider>
    );
}
