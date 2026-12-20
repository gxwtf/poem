-- CreateTable
CREATE TABLE "perfect_dictation_drafts" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "mode" TEXT NOT NULL,
    "questions" JSONB NOT NULL,
    "results" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "perfect_dictation_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "perfect_dictation_drafts_userId_key" ON "perfect_dictation_drafts"("userId");

-- AddForeignKey
ALTER TABLE "perfect_dictation_drafts" ADD CONSTRAINT "perfect_dictation_drafts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
