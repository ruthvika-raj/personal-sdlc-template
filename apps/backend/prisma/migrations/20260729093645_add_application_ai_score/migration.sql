-- AlterTable
ALTER TABLE "Application" ADD COLUMN     "aiModel" TEXT,
ADD COLUMN     "aiReasoning" TEXT,
ADD COLUMN     "aiScore" INTEGER,
ADD COLUMN     "aiScoredAt" TIMESTAMP(3);

