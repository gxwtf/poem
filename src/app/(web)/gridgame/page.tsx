"use client"

import React, { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { SiteHeader } from '@/components/site-header';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import { GameTopBar } from '@/components/games/game-shell';
import { GameScopeControl } from '@/components/games/game-scope-control';
import { useBookScope } from '@/components/games/use-book-scope';
import { loadGameSettings, buildSharedGameBookScope } from '@/lib/game-settings';
import { useVersion } from '@/components/version-provider';
import useSession from '@/lib/use-session';
import { booksForVersion } from '@/lib/perfect-dictation';
import { formatDuration } from '@/lib/games';

interface CorrectAnswer {
    line: string;
    name: string;
    author: string;
}

interface GameData {
    gridData: string[][];
    correctAnswer: CorrectAnswer;
}

const GamePage: React.FC = () => {
    const { version } = useVersion();
    const { session, isLoading: sessionLoading } = useSession();
    const accountVersion = session.version === 'junior' ? 'junior' : 'senior';
    const bookScope = useBookScope();
    const sharedBooks = bookScope.books ?? [];
    const [n, setN] = useState<number>(3);
    const [m, setM] = useState<number>(3);
    const [answerBooks, setAnswerBooks] = useState<string[]>([]);
    const [gridData, setGridData] = useState<string[][]>([]);
    const [correctAnswer, setCorrectAnswer] = useState<CorrectAnswer | null>(null);
    const [selectedPoem, setSelectedPoem] = useState<string>('');
    const [showCorrectAnswer, setShowCorrectAnswer] = useState<boolean>(false);
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const [startedAt, setStartedAt] = useState<number>(0);
    const [now, setNow] = useState<number>(0);
    const [finalMs, setFinalMs] = useState<number | null>(null);

    const [selectedButtons, setSelectedButtons] = useState<Set<string>>(new Set());

    const autoStarted = useRef(false);

    // 获取游戏数据；答案册次来自与完胜默写、首页推荐共用的自选册次
    const startGame = async (settings?: { rows: number; cols: number; books: string[] }) => {
        const rows = settings?.rows ?? n;
        const cols = settings?.cols ?? m;
        const books = settings?.books ?? answerBooks;
        setIsLoading(true);
        setShowCorrectAnswer(false);
        setFinalMs(null);
        setStartedAt(0);
        setNow(0);
        setSelectedPoem('');
        setSelectedButtons(new Set());
        setGridData([]);
        setCorrectAnswer(null);

        try {
            const response = await fetch(
                `/api/gridgame?n=${rows}&m=${cols}&books=${encodeURIComponent(books.join(','))}`,
            );
            const data: GameData = await response.json();
            setGridData(data.gridData);
            setCorrectAnswer(data.correctAnswer);
            const started = Date.now();
            setStartedAt(started);
            setNow(started);
        } catch (error) {
            console.error('Error starting game:', error);
            toast.error('获取题目失败，请重试');
        } finally {
            setIsLoading(false);
        }
    };

    // 进入页面直接按游戏中心的配置（行列 + 共享册次）开局
    useEffect(() => {
        if (autoStarted.current) return;
        if (sessionLoading || bookScope.isLoading) return;
        autoStarted.current = true;
        const saved = loadGameSettings().gridgame;
        const scope = buildSharedGameBookScope(accountVersion, session.grade, sharedBooks);
        const books = scope.effectiveBooks ?? booksForVersion(version);
        setN(saved.rows);
        setM(saved.cols);
        setAnswerBooks(books);
        void startGame({ rows: saved.rows, cols: saved.cols, books });
    }, [version, session.grade, session.version, sessionLoading, sharedBooks, bookScope.isLoading]);

    useEffect(() => {
        if (isLoading || showCorrectAnswer || startedAt === 0) return;
        setNow(Date.now());
        const timer = window.setInterval(() => setNow(Date.now()), 500);
        return () => window.clearInterval(timer);
    }, [isLoading, showCorrectAnswer, startedAt]);

    // 选择诗句的字
    const selectPoem = (char: string, row: number, col: number) => {
        const buttonId = `${row}-${col}`;
        if (selectedButtons.has(buttonId) || showCorrectAnswer) return;

        setSelectedPoem(prev => prev + char);
        setSelectedButtons(prev => new Set(prev).add(buttonId));
    };

    // 提交答案
    const submitAnswer = () => {
        if (!correctAnswer) return;
        const correct = selectedPoem === correctAnswer.line;
        setFinalMs(startedAt > 0 ? Math.max(0, Date.now() - startedAt) : 0);
        setShowCorrectAnswer(true);

        if (correct) {
            toast.success('回答正确！');
        } else {
            toast.error('回答错误！');
        }
    };

    // 看答案（本题结束）
    const giveUp = () => {
        setFinalMs(startedAt > 0 ? Math.max(0, Date.now() - startedAt) : 0);
        setShowCorrectAnswer(true);
        toast.info('您放弃了本题');
    };

    // 删除已选字的最后一个字
    const deleteLastChar = () => {
        if (selectedPoem.length === 0) return;

        setSelectedPoem(prev => prev.slice(0, -1));
        const buttonIds = Array.from(selectedButtons);
        const lastButtonId = buttonIds[buttonIds.length - 1];
        setSelectedButtons(prev => {
            const newSet = new Set(prev);
            newSet.delete(lastButtonId);
            return newSet;
        });
    };

    // 清空所有已选字
    const clearSelection = () => {
        setSelectedPoem('');
        setSelectedButtons(new Set());
    };

    const elapsed =
        showCorrectAnswer && finalMs !== null
            ? finalMs
            : startedAt > 0
              ? Math.max(0, now - startedAt)
              : 0;

    return (
        <>
            <SiteHeader data={[{ name: '游戏中心', href: '/games' }]} now="诗词九宫格" />
            <div className="p-2 sm:p-4 md:p-6">
                <div className="mx-auto w-full max-w-3xl space-y-4">
                    <GameTopBar
                        timers={startedAt > 0 || showCorrectAnswer ? [{ ms: elapsed }] : []}
                        onAbandon={
                            !isLoading && !showCorrectAnswer
                                ? () => void startGame()
                                : undefined
                        }
                    />
                    <GameScopeControl />

                    {isLoading ? (
                        <div className="flex flex-col items-center">
                            <div className="mb-8 grid grid-cols-1 gap-2">
                                {Array.from({ length: n }).map((_, i) => (
                                    <div key={i} className="flex justify-center gap-2">
                                        {Array.from({ length: m }).map((_, j) => (
                                            <Skeleton key={`${i}-${j}`} className="h-12 w-12 rounded-md" />
                                        ))}
                                    </div>
                                ))}
                            </div>
                            <div className="mb-8 w-full max-w-lg text-center">
                                <Skeleton className="mx-auto mb-2 h-8 w-32 rounded-md" />
                                <Skeleton className="h-12 w-full rounded-md" />
                            </div>
                            <div className="flex flex-wrap justify-center gap-4">
                                {Array.from({ length: 4 }).map((_, i) => (
                                    <Skeleton key={i} className="h-10 w-20 rounded-md" />
                                ))}
                            </div>
                        </div>
                    ) : (
                        <div className="flex flex-col items-center">
                            {/* 格子 */}
                            <div className="mb-8 max-w-full overflow-x-auto">
                                <div className="mx-auto grid w-max min-w-full grid-cols-1 gap-2">
                                    {gridData.map((row, i) => (
                                        <div key={i} className="flex justify-center gap-2">
                                            {row.map((char, j) => {
                                                const buttonId = `${i}-${j}`;
                                                const isSelected = selectedButtons.has(buttonId);
                                                return (
                                                    <Button
                                                        key={buttonId}
                                                        onClick={() => selectPoem(char, i, j)}
                                                        disabled={isSelected}
                                                        className={`h-12 w-12 text-xl font-medium text-primary transition-all duration-200 ${
                                                            isSelected
                                                                ? 'bg-foreground text-primary-foreground'
                                                                : 'bg-secondary hover:bg-secondary/80'
                                                        }`}
                                                    >
                                                        {char}
                                                    </Button>
                                                );
                                            })}
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* 已选诗句 */}
                            <div className="mb-8 w-full max-w-lg text-center">
                                <h2 className="mb-2 text-xl font-semibold text-muted-foreground">
                                    已选诗句
                                </h2>
                                <div className="min-h-12 rounded-md bg-secondary/50 p-4 py-2 text-2xl font-medium text-foreground">
                                    {selectedPoem}
                                </div>
                            </div>

                            {/* 操作按钮 */}
                            {!showCorrectAnswer && (
                                <div className="flex flex-wrap justify-center gap-4">
                                    <Button onClick={clearSelection} variant="secondary">
                                        清空
                                    </Button>
                                    <Button onClick={deleteLastChar} variant="secondary">
                                        删除
                                    </Button>
                                    <Button onClick={giveUp} variant="destructive">
                                        看答案
                                    </Button>
                                    <Button
                                        onClick={submitAnswer}
                                        className="bg-primary text-primary-foreground hover:bg-primary/90"
                                    >
                                        提交
                                    </Button>
                                </div>
                            )}

                            {/* 答案对比 */}
                            {showCorrectAnswer && correctAnswer && (
                                <>
                                    <div className="w-full">
                                        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                                            {/* 用户答案 */}
                                            <Alert className="hidden bg-secondary/50 md:block">
                                                <AlertTitle className="text-xl font-semibold text-foreground">
                                                    你的答案
                                                </AlertTitle>
                                                <AlertDescription className="text-lg text-muted-foreground">
                                                    {selectedPoem} {selectedPoem === correctAnswer?.line ? '✅' : '❌'}
                                                </AlertDescription>
                                            </Alert>

                                            {/* 正确答案 */}
                                            <Alert className="bg-secondary/50">
                                                <AlertTitle className="text-xl font-semibold text-foreground">
                                                    正确答案
                                                </AlertTitle>
                                                <AlertDescription className="text-lg text-muted-foreground">
                                                    {correctAnswer.line}
                                                </AlertDescription>
                                                <AlertDescription className="text-muted-foreground">
                                                    {correctAnswer.name} {correctAnswer.author}
                                                </AlertDescription>
                                            </Alert>
                                        </div>

                                        {/* Wordle风格逐字对比 */}
                                        <div className="mt-6 rounded-lg bg-secondary/30 p-4">
                                            <div className="flex flex-wrap gap-2">
                                                {correctAnswer.line.split('').map((correctChar, index) => {
                                                    const userChar = selectedPoem[index];
                                                    const isCorrectPosition = userChar === correctChar;
                                                    const isPresent = userChar && correctAnswer.line.includes(userChar);
                                                    const isMissing = !userChar;

                                                    return (
                                                        <span
                                                            key={index}
                                                            className={`rounded-md px-3 py-2 text-lg font-medium transition-all duration-200 ${
                                                                isCorrectPosition
                                                                    ? 'border border-green-300 bg-green-100 text-green-800'
                                                                    : isMissing
                                                                      ? 'border border-gray-300 bg-gray-100 italic text-gray-400'
                                                                      : isPresent
                                                                        ? 'border border-yellow-300 bg-yellow-100 text-yellow-800'
                                                                        : 'border border-gray-300 bg-gray-100 text-gray-600'
                                                            }`}
                                                        >
                                                            {userChar || '_'}
                                                        </span>
                                                    );
                                                })}
                                            </div>
                                            <div className="mt-4 text-sm text-muted-foreground">
                                                <div className="mb-1 flex items-center gap-2">
                                                    <span className="inline-block h-4 w-4 rounded border border-green-300 bg-green-100"></span>
                                                    <span>字正确且位置正确</span>
                                                </div>
                                                <div className="mb-1 flex items-center gap-2">
                                                    <span className="inline-block h-4 w-4 rounded border border-yellow-300 bg-yellow-100"></span>
                                                    <span>字正确但位置错误</span>
                                                </div>
                                                <div className="mb-1 flex items-center gap-2">
                                                    <span className="inline-block h-4 w-4 rounded border border-gray-300 bg-gray-100"></span>
                                                    <span>字不存在于正确答案中</span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                    <Button onClick={() => void startGame()} className="mt-8">
                                        下一题
                                    </Button>
                                </>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </>
    );
};

export default GamePage;
