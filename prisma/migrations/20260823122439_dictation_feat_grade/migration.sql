/*
  Warnings:

  - Added the required column `grade` to the `dictation_appearances` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "dictation_appearances" ADD COLUMN     "grade" TEXT NOT NULL;
