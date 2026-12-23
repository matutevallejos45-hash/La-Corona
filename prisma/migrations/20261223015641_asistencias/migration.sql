-- AlterTable
ALTER TABLE "Goal" ADD COLUMN     "assistCharacterId" TEXT,
ADD COLUMN     "assistName" VARCHAR(170) NOT NULL DEFAULT '';
