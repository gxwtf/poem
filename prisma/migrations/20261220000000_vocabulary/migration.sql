-- 文言字词积累：只新增对象，不修改现有诗文和用户表的数据。
-- 部署前请按 DEPLOY.md 核对生产迁移状态；不要在未确认基线时直接 migrate deploy。
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateEnum
CREATE TYPE "VocabularyExampleOrigin" AS ENUM ('NONE', 'MANUAL', 'CORPUS');

-- CreateEnum
CREATE TYPE "VocabularyQuoteTier" AS ENUM ('CLASSROOM', 'CLASSIC');

-- CreateEnum
CREATE TYPE "VocabularyJobKind" AS ENUM ('SELECT_EXAMPLE', 'DEDUP_ALIAS');

-- CreateEnum
CREATE TYPE "VocabularyJobStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateTable
CREATE TABLE "vocabulary_notebooks" (
    "id" TEXT NOT NULL,
    "ownerId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vocabulary_notebooks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vocabulary_entries" (
    "id" TEXT NOT NULL,
    "notebookId" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "termNorm" TEXT NOT NULL,
    "termSortKey" TEXT NOT NULL,
    "definition" TEXT NOT NULL,
    "definitionNorm" TEXT NOT NULL,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "publishedAt" TIMESTAMP(3),
    "exampleText" TEXT,
    "exampleOrigin" "VocabularyExampleOrigin" NOT NULL DEFAULT 'NONE',
    "exampleCitation" JSONB,
    "exampleSelectedAt" TIMESTAMP(3),
    "exampleJobId" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vocabulary_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vocabulary_senses" (
    "id" TEXT NOT NULL,
    "termNorm" TEXT NOT NULL,
    "anchorDefinition" TEXT NOT NULL,
    "anchorDefinitionNorm" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vocabulary_senses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vocabulary_sense_aliases" (
    "id" TEXT NOT NULL,
    "senseId" TEXT NOT NULL,
    "termNorm" TEXT NOT NULL,
    "definitionNorm" TEXT NOT NULL,
    "semanticVersion" TEXT,
    "semanticCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vocabulary_sense_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vocabulary_public_cards" (
    "senseId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "termNorm" TEXT NOT NULL,
    "termSortKey" TEXT NOT NULL,
    "definition" TEXT NOT NULL,
    "definitionNorm" TEXT NOT NULL,
    "exampleText" TEXT,
    "exampleOrigin" "VocabularyExampleOrigin" NOT NULL DEFAULT 'NONE',
    "exampleCitation" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vocabulary_public_cards_pkey" PRIMARY KEY ("senseId")
);

-- CreateTable
CREATE TABLE "vocabulary_quotes" (
    "id" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "tier" "VocabularyQuoteTier" NOT NULL,
    "text" TEXT NOT NULL,
    "textNorm" TEXT NOT NULL,
    "work" TEXT NOT NULL,
    "author" TEXT,
    "dynasty" TEXT,
    "locator" TEXT NOT NULL,
    "contextBefore" TEXT,
    "contextAfter" TEXT,
    "sourceKey" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "sourceRevision" TEXT,
    "license" TEXT,
    "retrievedAt" TIMESTAMP(3),
    "contentHash" TEXT NOT NULL,
    "poemId" TEXT,
    "poemVersion" TEXT,
    "sequence" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vocabulary_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vocabulary_jobs" (
    "id" TEXT NOT NULL,
    "ownerId" INTEGER,
    "kind" "VocabularyJobKind" NOT NULL,
    "status" "VocabularyJobStatus" NOT NULL DEFAULT 'PENDING',
    "dedupeKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 4,
    "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMP(3),
    "lastError" TEXT,
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vocabulary_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vocabulary_notebooks_ownerId_updatedAt_idx" ON "vocabulary_notebooks"("ownerId", "updatedAt");

-- CreateIndex
CREATE INDEX "vocabulary_entries_notebookId_updatedAt_idx" ON "vocabulary_entries"("notebookId", "updatedAt");

-- CreateIndex
CREATE INDEX "vocabulary_entries_termNorm_definitionNorm_idx" ON "vocabulary_entries"("termNorm", "definitionNorm");

-- CreateIndex
CREATE INDEX "vocabulary_entries_isPublic_publishedAt_idx" ON "vocabulary_entries"("isPublic", "publishedAt");

-- CreateIndex
CREATE INDEX "vocabulary_senses_termNorm_idx" ON "vocabulary_senses"("termNorm");

-- CreateIndex
CREATE INDEX "vocabulary_sense_aliases_senseId_idx" ON "vocabulary_sense_aliases"("senseId");

-- CreateIndex
CREATE UNIQUE INDEX "vocabulary_sense_aliases_termNorm_definitionNorm_key" ON "vocabulary_sense_aliases"("termNorm", "definitionNorm");

-- CreateIndex
CREATE UNIQUE INDEX "vocabulary_public_cards_entryId_key" ON "vocabulary_public_cards"("entryId");

-- CreateIndex
CREATE INDEX "vocabulary_public_cards_termSortKey_senseId_idx" ON "vocabulary_public_cards"("termSortKey", "senseId");

-- CreateIndex
CREATE INDEX "vocabulary_public_cards_termNorm_idx" ON "vocabulary_public_cards"("termNorm");

-- CreateIndex
CREATE INDEX "vocabulary_public_cards_definitionNorm_idx" ON "vocabulary_public_cards"("definitionNorm");

-- CreateIndex
CREATE UNIQUE INDEX "vocabulary_quotes_dedupeKey_key" ON "vocabulary_quotes"("dedupeKey");

-- CreateIndex
CREATE INDEX "vocabulary_quotes_tier_enabled_idx" ON "vocabulary_quotes"("tier", "enabled");

-- CreateIndex
CREATE INDEX "vocabulary_quotes_sourceKey_sequence_idx" ON "vocabulary_quotes"("sourceKey", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "vocabulary_jobs_dedupeKey_key" ON "vocabulary_jobs"("dedupeKey");

-- CreateIndex
CREATE INDEX "vocabulary_jobs_status_runAt_idx" ON "vocabulary_jobs"("status", "runAt");

-- CreateIndex
CREATE INDEX "vocabulary_jobs_kind_status_idx" ON "vocabulary_jobs"("kind", "status");

-- CreateIndex
CREATE INDEX "vocabulary_jobs_ownerId_kind_createdAt_idx" ON "vocabulary_jobs"("ownerId", "kind", "createdAt");

-- AddForeignKey
ALTER TABLE "vocabulary_notebooks" ADD CONSTRAINT "vocabulary_notebooks_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vocabulary_entries" ADD CONSTRAINT "vocabulary_entries_notebookId_fkey" FOREIGN KEY ("notebookId") REFERENCES "vocabulary_notebooks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vocabulary_sense_aliases" ADD CONSTRAINT "vocabulary_sense_aliases_senseId_fkey" FOREIGN KEY ("senseId") REFERENCES "vocabulary_senses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vocabulary_public_cards" ADD CONSTRAINT "vocabulary_public_cards_senseId_fkey" FOREIGN KEY ("senseId") REFERENCES "vocabulary_senses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vocabulary_public_cards" ADD CONSTRAINT "vocabulary_public_cards_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "vocabulary_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- 默认积累本每人至多一个（Prisma Schema 无法表达部分唯一索引）。
CREATE UNIQUE INDEX "vocabulary_notebooks_one_default_per_owner"
ON "vocabulary_notebooks"("ownerId") WHERE "isDefault" = true;

-- 公开页的字词、释义包含筛选；引用检索也使用规范化文本。没有扩展时功能仍正确，只是使用普通扫描。
CREATE INDEX "vocabulary_public_cards_termNorm_trgm_idx"
ON "vocabulary_public_cards" USING gin ("termNorm" gin_trgm_ops);
CREATE INDEX "vocabulary_public_cards_definitionNorm_trgm_idx"
ON "vocabulary_public_cards" USING gin ("definitionNorm" gin_trgm_ops);
CREATE INDEX "vocabulary_quotes_textNorm_trgm_idx"
ON "vocabulary_quotes" USING gin ("textNorm" gin_trgm_ops);
