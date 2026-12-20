-- CreateTable
CREATE TABLE "dictations" (
    "id" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "revised" TEXT,
    "sourceType" TEXT NOT NULL,
    "note" TEXT,
    "title" TEXT,
    "author" TEXT,
    "dynasty" TEXT,
    "poemTitle" TEXT,
    "poemVersion" TEXT,

    CONSTRAINT "dictations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dictation_appearances" (
    "id" SERIAL NOT NULL,
    "dictationId" INTEGER NOT NULL,
    "category" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "region" TEXT NOT NULL,
    "paper" TEXT NOT NULL,

    CONSTRAINT "dictation_appearances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dictations_sourceType_idx" ON "dictations"("sourceType");

-- CreateIndex
CREATE INDEX "dictation_appearances_dictationId_idx" ON "dictation_appearances"("dictationId");

-- CreateIndex
CREATE INDEX "dictation_appearances_year_idx" ON "dictation_appearances"("year");

-- CreateIndex
CREATE INDEX "dictation_appearances_region_idx" ON "dictation_appearances"("region");

-- AddForeignKey
ALTER TABLE "dictation_appearances" ADD CONSTRAINT "dictation_appearances_dictationId_fkey" FOREIGN KEY ("dictationId") REFERENCES "dictations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
