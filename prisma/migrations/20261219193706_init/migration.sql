-- CreateEnum
CREATE TYPE "RoomStatus" AS ENUM ('OPEN', 'LOCKED', 'CLOSED');

-- CreateEnum
CREATE TYPE "ParticipantRole" AS ENUM ('DM', 'PLAYER');

-- CreateEnum
CREATE TYPE "ParticipantStatus" AS ENUM ('ACTIVE', 'KICKED');

-- CreateTable
CREATE TABLE "GameRoom" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "inviteCode" VARCHAR(32) NOT NULL,
    "ownerCredentialHash" CHAR(64) NOT NULL,
    "status" "RoomStatus" NOT NULL DEFAULT 'OPEN',
    "settings" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GameRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomParticipant" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "sessionIdHash" CHAR(64) NOT NULL,
    "displayName" VARCHAR(32) NOT NULL,
    "role" "ParticipantRole" NOT NULL,
    "status" "ParticipantStatus" NOT NULL DEFAULT 'ACTIVE',
    "connectedAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoomParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Character" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "ownerParticipantId" TEXT,
    "sourceJson" JSONB NOT NULL,
    "sourceVersion" INTEGER NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "surname" VARCHAR(80) NOT NULL,
    "age" INTEGER,
    "level" INTEGER NOT NULL,
    "ego" INTEGER NOT NULL,
    "stats" JSONB NOT NULL,
    "skills" TEXT[],
    "story" TEXT NOT NULL,
    "likes" TEXT NOT NULL,
    "dislikes" TEXT NOT NULL,
    "connections" TEXT NOT NULL,
    "goals" TEXT NOT NULL,
    "weapon" TEXT NOT NULL,
    "avatarUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Character_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CharacterAvatar" (
    "characterId" TEXT NOT NULL,
    "mimeType" VARCHAR(32) NOT NULL,
    "data" BYTEA NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CharacterAvatar_pkey" PRIMARY KEY ("characterId")
);

-- CreateTable
CREATE TABLE "BoardToken" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "characterId" TEXT NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "size" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "BoardToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoardState" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "fieldSettings" JSONB NOT NULL,
    "ballPosition" JSONB NOT NULL,
    "markers" JSONB NOT NULL DEFAULT '[]',
    "drawings" JSONB NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BoardState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoardSnapshot" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "label" VARCHAR(60) NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BoardSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiceRoll" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "participantId" TEXT,
    "participantName" VARCHAR(32) NOT NULL,
    "characterId" TEXT,
    "characterName" VARCHAR(170),
    "action" VARCHAR(80) NOT NULL,
    "formula" VARCHAR(80) NOT NULL,
    "attribute" VARCHAR(16),
    "skillId" VARCHAR(64),
    "individualResults" JSONB NOT NULL,
    "modifier" INTEGER NOT NULL,
    "proficiency" INTEGER NOT NULL,
    "extraBonus" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,
    "hiddenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiceRoll_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomEvent" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "participantId" TEXT,
    "eventType" VARCHAR(40) NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoomEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GameRoom_inviteCode_key" ON "GameRoom"("inviteCode");

-- CreateIndex
CREATE UNIQUE INDEX "RoomParticipant_sessionIdHash_key" ON "RoomParticipant"("sessionIdHash");

-- CreateIndex
CREATE INDEX "RoomParticipant_roomId_status_idx" ON "RoomParticipant"("roomId", "status");

-- CreateIndex
CREATE INDEX "Character_roomId_idx" ON "Character"("roomId");

-- CreateIndex
CREATE INDEX "Character_ownerParticipantId_idx" ON "Character"("ownerParticipantId");

-- CreateIndex
CREATE UNIQUE INDEX "BoardToken_characterId_key" ON "BoardToken"("characterId");

-- CreateIndex
CREATE INDEX "BoardToken_roomId_idx" ON "BoardToken"("roomId");

-- CreateIndex
CREATE UNIQUE INDEX "BoardState_roomId_key" ON "BoardState"("roomId");

-- CreateIndex
CREATE INDEX "BoardSnapshot_roomId_createdAt_idx" ON "BoardSnapshot"("roomId", "createdAt");

-- CreateIndex
CREATE INDEX "DiceRoll_roomId_createdAt_idx" ON "DiceRoll"("roomId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DiceRoll_roomId_actionId_key" ON "DiceRoll"("roomId", "actionId");

-- CreateIndex
CREATE INDEX "RoomEvent_roomId_createdAt_idx" ON "RoomEvent"("roomId", "createdAt");

-- AddForeignKey
ALTER TABLE "RoomParticipant" ADD CONSTRAINT "RoomParticipant_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "GameRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Character" ADD CONSTRAINT "Character_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "GameRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Character" ADD CONSTRAINT "Character_ownerParticipantId_fkey" FOREIGN KEY ("ownerParticipantId") REFERENCES "RoomParticipant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CharacterAvatar" ADD CONSTRAINT "CharacterAvatar_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardToken" ADD CONSTRAINT "BoardToken_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "GameRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardToken" ADD CONSTRAINT "BoardToken_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardState" ADD CONSTRAINT "BoardState_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "GameRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardSnapshot" ADD CONSTRAINT "BoardSnapshot_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "GameRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiceRoll" ADD CONSTRAINT "DiceRoll_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "GameRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiceRoll" ADD CONSTRAINT "DiceRoll_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "RoomParticipant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiceRoll" ADD CONSTRAINT "DiceRoll_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomEvent" ADD CONSTRAINT "RoomEvent_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "GameRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomEvent" ADD CONSTRAINT "RoomEvent_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "RoomParticipant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
