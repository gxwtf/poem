-- CreateTable
CREATE TABLE "dictation_mistakes" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "poemId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dictation_mistakes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "perfect_dictation_settings" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "dailyCount" INTEGER NOT NULL DEFAULT 10,
    "mode" TEXT NOT NULL DEFAULT 'mixed',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "perfect_dictation_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dictation_review_states" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "poemId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "repetitions" INTEGER NOT NULL DEFAULT 0,
    "intervalDays" INTEGER NOT NULL DEFAULT 0,
    "easeFactor" DOUBLE PRECISION NOT NULL DEFAULT 2.5,
    "lapses" INTEGER NOT NULL DEFAULT 0,
    "dueAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dictation_review_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "perfect_dictation_groups" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "day" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "correct" INTEGER NOT NULL,
    "wrong" INTEGER NOT NULL,
    "notYet" INTEGER NOT NULL,
    "tooEasy" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "perfect_dictation_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "perfect_dictation_answers" (
    "id" SERIAL NOT NULL,
    "groupId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "poemId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "pool" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "perfect_dictation_answers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dictation_mistakes_userId_idx" ON "dictation_mistakes"("userId");

-- CreateIndex
CREATE INDEX "dictation_mistakes_poemId_idx" ON "dictation_mistakes"("poemId");

-- CreateIndex
CREATE UNIQUE INDEX "dictation_mistakes_userId_normalized_key" ON "dictation_mistakes"("userId", "normalized");

-- CreateIndex
CREATE UNIQUE INDEX "perfect_dictation_settings_userId_key" ON "perfect_dictation_settings"("userId");

-- CreateIndex
CREATE INDEX "dictation_review_states_userId_status_dueAt_idx" ON "dictation_review_states"("userId", "status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "dictation_review_states_userId_normalized_key" ON "dictation_review_states"("userId", "normalized");

-- CreateIndex
CREATE INDEX "perfect_dictation_groups_userId_day_idx" ON "perfect_dictation_groups"("userId", "day");

-- CreateIndex
CREATE INDEX "perfect_dictation_groups_userId_createdAt_idx" ON "perfect_dictation_groups"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "perfect_dictation_answers_groupId_idx" ON "perfect_dictation_answers"("groupId");

-- CreateIndex
CREATE INDEX "perfect_dictation_answers_userId_normalized_idx" ON "perfect_dictation_answers"("userId", "normalized");

-- CreateIndex
CREATE INDEX "perfect_dictation_answers_userId_createdAt_idx" ON "perfect_dictation_answers"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "dictation_mistakes" ADD CONSTRAINT "dictation_mistakes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dictation_mistakes" ADD CONSTRAINT "dictation_mistakes_poemId_fkey" FOREIGN KEY ("poemId") REFERENCES "poems"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "perfect_dictation_settings" ADD CONSTRAINT "perfect_dictation_settings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dictation_review_states" ADD CONSTRAINT "dictation_review_states_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dictation_review_states" ADD CONSTRAINT "dictation_review_states_poemId_fkey" FOREIGN KEY ("poemId") REFERENCES "poems"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "perfect_dictation_groups" ADD CONSTRAINT "perfect_dictation_groups_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "perfect_dictation_answers" ADD CONSTRAINT "perfect_dictation_answers_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "perfect_dictation_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "perfect_dictation_answers" ADD CONSTRAINT "perfect_dictation_answers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "perfect_dictation_answers" ADD CONSTRAINT "perfect_dictation_answers_poemId_fkey" FOREIGN KEY ("poemId") REFERENCES "poems"("id") ON DELETE CASCADE ON UPDATE CASCADE;
