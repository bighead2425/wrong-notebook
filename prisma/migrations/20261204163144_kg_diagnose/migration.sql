-- CreateTable
CREATE TABLE "KgDiagSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT,
    "targetId" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "report" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "KgAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT,
    "userId" TEXT,
    "topicId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "verdict" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'diagnose',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "KgDiagSession_targetId_idx" ON "KgDiagSession"("targetId");

-- CreateIndex
CREATE INDEX "KgDiagSession_status_idx" ON "KgDiagSession"("status");

-- CreateIndex
CREATE INDEX "KgAttempt_topicId_idx" ON "KgAttempt"("topicId");

-- CreateIndex
CREATE INDEX "KgAttempt_createdAt_idx" ON "KgAttempt"("createdAt");
