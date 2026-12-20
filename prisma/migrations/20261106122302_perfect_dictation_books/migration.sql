-- AlterTable
ALTER TABLE "perfect_dictation_settings" ADD COLUMN     "books" TEXT[] DEFAULT ARRAY[]::TEXT[];
