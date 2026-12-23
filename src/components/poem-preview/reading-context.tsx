/*
 * 朗读模式的状态：区间、范围对话框、正文点选、播放中的当前字与播放状态。
 *
 * 这个 Context 只负责「读什么、选到哪、当前读到哪个字」；
 * 真正的音频请求与播放由 ReadingPlayer 负责。
 */

"use client";

import React, {
    createContext,
    useCallback,
    useContext,
    useMemo,
    useState,
} from "react";
import {
    MEMORIZE_READ,
    MemorizeContext,
    compareCharSlot,
    parseCharSlot,
} from "./memorize-context";

/** 朗读区间，闭区间，端点都是字格 slot */
export type ReadingRange = {
    start: string;
    end: string;
};

/** 正在点选起点/终点 */
export type ReadingPick = "start" | "end" | null;

export type ReadingDraft = {
    start: string | null;
    end: string | null;
};

export type ReadingContextValue = {
    range: ReadingRange | null;
    dialogOpen: boolean;
    picking: ReadingPick;
    draft: ReadingDraft;
    activeSlot: string | null;
    playing: boolean;
    /** 每次重新选范围/重播 +1，播放器据此重置 */
    epoch: number;
    beginDialog: () => void;
    cancelDialog: () => void;
    confirmRange: (range: ReadingRange) => void;
    beginPicking: () => void;
    pickChar: (slot: string) => void;
    cancelPicking: () => void;
    clear: () => void;
    restart: () => void;
    setActiveSlot: (slot: string | null) => void;
    setPlaying: (playing: boolean) => void;
};

const defaultValue: ReadingContextValue = {
    range: null,
    dialogOpen: false,
    picking: null,
    draft: { start: null, end: null },
    activeSlot: null,
    playing: false,
    epoch: 0,
    beginDialog: () => { },
    cancelDialog: () => { },
    confirmRange: () => { },
    beginPicking: () => { },
    pickChar: () => { },
    cancelPicking: () => { },
    clear: () => { },
    restart: () => { },
    setActiveSlot: () => { },
    setPlaying: () => { },
};

export const ReadingContext = createContext<ReadingContextValue>(defaultValue);

export function ReadingContextProvider({ children }: { children: React.ReactNode }) {
    const { setMemorize } = useContext(MemorizeContext);

    const [range, setRange] = useState<ReadingRange | null>(null);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [picking, setPicking] = useState<ReadingPick>(null);
    const [draft, setDraft] = useState<ReadingDraft>({ start: null, end: null });
    const [activeSlot, setActiveSlot] = useState<string | null>(null);
    const [playing, setPlaying] = useState(false);
    const [epoch, setEpoch] = useState(0);

    const beginDialog = useCallback(() => {
        setDialogOpen(true);
        setPicking(null);
        setDraft({ start: null, end: null });
    }, []);

    const cancelDialog = useCallback(() => {
        setDialogOpen(false);
        setPicking(null);
        setDraft({ start: null, end: null });
        if (!range) setMemorize(NaN);
    }, [range, setMemorize]);

    const confirmRange = useCallback((next: ReadingRange) => {
        setRange(next);
        setDialogOpen(false);
        setPicking(null);
        setDraft({ start: next.start, end: next.end });
        setEpoch((value) => value + 1);
        setMemorize(MEMORIZE_READ);
    }, [setMemorize]);

    const beginPicking = useCallback(() => {
        setDialogOpen(false);
        setPicking("start");
        setDraft({ start: null, end: null });
    }, []);

    const pickChar = useCallback((slot: string) => {
        if (picking === "start") {
            setDraft({ start: slot, end: null });
            setPicking("end");
            return;
        }
        if (picking !== "end" || !draft.start) return;

        const startPosition = parseCharSlot(draft.start);
        const endPosition = parseCharSlot(slot);
        let start = draft.start;
        let end = slot;

        if (startPosition && endPosition && compareCharSlot(endPosition, startPosition) < 0) {
            start = slot;
            end = draft.start;
        }

        setDraft({ start, end });
        setRange({ start, end });
        setPicking(null);
        setDialogOpen(false);
        setEpoch((value) => value + 1);
        setMemorize(MEMORIZE_READ);
    }, [draft.start, picking, setMemorize]);

    const cancelPicking = useCallback(() => {
        setPicking(null);
        setDraft({ start: null, end: null });
        if (!range) setMemorize(NaN);
    }, [range, setMemorize]);

    const clear = useCallback(() => {
        setRange(null);
        setDialogOpen(false);
        setPicking(null);
        setDraft({ start: null, end: null });
        setActiveSlot(null);
        setPlaying(false);
        setMemorize(NaN);
    }, [setMemorize]);

    const restart = useCallback(() => {
        setEpoch((value) => value + 1);
        setActiveSlot(null);
    }, []);

    const value = useMemo<ReadingContextValue>(() => ({
        range,
        dialogOpen,
        picking,
        draft,
        activeSlot,
        playing,
        epoch,
        beginDialog,
        cancelDialog,
        confirmRange,
        beginPicking,
        pickChar,
        cancelPicking,
        clear,
        restart,
        setActiveSlot,
        setPlaying,
    }), [
        range,
        dialogOpen,
        picking,
        draft,
        activeSlot,
        playing,
        epoch,
        beginDialog,
        cancelDialog,
        confirmRange,
        beginPicking,
        pickChar,
        cancelPicking,
        clear,
        restart,
    ]);

    return (
        <ReadingContext.Provider value={value}>
            {children}
        </ReadingContext.Provider>
    );
}
