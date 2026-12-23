-- CreateEnum
CREATE TYPE "SanctionType" AS ENUM ('YELLOW', 'RED_DIRECT', 'RED_SECOND_YELLOW');

-- CreateTable
CREATE TABLE "Sanction" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "characterId" TEXT,
    "characterName" VARCHAR(170) NOT NULL,
    "ownerParticipantId" TEXT,
    "ownerName" VARCHAR(80) NOT NULL,
    "type" "SanctionType" NOT NULL,
    "reason" VARCHAR(200) NOT NULL DEFAULT '',
    "dmParticipantId" TEXT,
    "causeId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,
    "revokeNote" VARCHAR(200) NOT NULL DEFAULT '',

    CONSTRAINT "Sanction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Sanction_roomId_createdAt_idx" ON "Sanction"("roomId", "createdAt");

-- CreateIndex
CREATE INDEX "Sanction_characterId_idx" ON "Sanction"("characterId");

-- AddForeignKey
ALTER TABLE "Sanction" ADD CONSTRAINT "Sanction_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "GameRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Sanction" ADD CONSTRAINT "Sanction_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE SET NULL ON UPDATE CASCADE;
