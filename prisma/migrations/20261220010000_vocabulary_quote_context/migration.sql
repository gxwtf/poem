-- 课内逐句注释和译文只用于例句候选排序和词义判断，不改变引文原文或出处。
-- 纯新增可空字段和筛选索引，可单事务应用。
ALTER TABLE "vocabulary_quotes" ADD COLUMN "noteText" TEXT;
ALTER TABLE "vocabulary_quotes" ADD COLUMN "noteNorm" TEXT;
ALTER TABLE "vocabulary_quotes" ADD COLUMN "translationText" TEXT;
ALTER TABLE "vocabulary_quotes" ADD COLUMN "translationNorm" TEXT;

CREATE INDEX "vocabulary_quotes_noteNorm_trgm_idx"
ON "vocabulary_quotes" USING gin ("noteNorm" gin_trgm_ops);
CREATE INDEX "vocabulary_quotes_translationNorm_trgm_idx"
ON "vocabulary_quotes" USING gin ("translationNorm" gin_trgm_ops);
