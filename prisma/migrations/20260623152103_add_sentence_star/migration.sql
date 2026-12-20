-- CreateTable
CREATE TABLE "sentence_stars" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "poemId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "charOffset" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sentence_stars_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sentence_stars_userId_idx" ON "sentence_stars"("userId");

-- CreateIndex
CREATE INDEX "sentence_stars_poemId_idx" ON "sentence_stars"("poemId");

-- CreateIndex
CREATE UNIQUE INDEX "sentence_stars_userId_poemId_text_charOffset_key" ON "sentence_stars"("userId", "poemId", "text", "charOffset");

-- AddForeignKey
ALTER TABLE "sentence_stars" ADD CONSTRAINT "sentence_stars_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sentence_stars" ADD CONSTRAINT "sentence_stars_poemId_fkey" FOREIGN KEY ("poemId") REFERENCES "poems"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
