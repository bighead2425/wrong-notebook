-- DropIndex
DROP INDEX "ReviewVolumeItem_insightId_idx";

-- CreateTable
CREATE TABLE "KgTopic" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "subject" TEXT NOT NULL DEFAULT 'math',
    "grade" INTEGER NOT NULL,
    "semester" TEXT,
    "chapter" TEXT,
    "lesson" TEXT,
    "domain" TEXT,
    "type" TEXT,
    "description" TEXT,
    "masteryCriteria" TEXT,
    "standards" TEXT,
    "diagnosticQuestion" TEXT,
    "external" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'upstream'
);

-- CreateTable
CREATE TABLE "KgEdge" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "topicId" TEXT NOT NULL,
    "prerequisiteId" TEXT NOT NULL,
    "strength" TEXT NOT NULL DEFAULT 'hard',
    "reason" TEXT
);

-- CreateTable
CREATE TABLE "KgQuestion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "topicId" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL DEFAULT 'standard',
    "type" TEXT NOT NULL DEFAULT 'choice',
    "prompt" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "explanation" TEXT,
    "verify" TEXT
);

-- CreateTable
CREATE TABLE "KgStandard" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "domain" TEXT,
    "section" TEXT,
    "clause" TEXT,
    "text" TEXT,
    "ref" TEXT,
    "verbatim" BOOLEAN NOT NULL DEFAULT false
);

-- CreateTable
CREATE TABLE "KgEdition" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "label" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "source" TEXT
);

-- CreateTable
CREATE TABLE "KgEditionEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "editionId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "grade" INTEGER NOT NULL,
    "term" TEXT,
    "unit" TEXT,
    "chapter" TEXT
);

-- CreateTable
CREATE TABLE "KgMeta" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'kg',
    "dataVersion" TEXT NOT NULL,
    "checksum" TEXT,
    "counts" TEXT,
    "importedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ErrorItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "notebookId" TEXT,
    "originalImageUrl" TEXT NOT NULL,
    "ocrText" TEXT,
    "questionText" TEXT,
    "answerText" TEXT,
    "analysis" TEXT,
    "wrongAnswerText" TEXT,
    "mistakeAnalysis" TEXT,
    "mistakeStatus" TEXT,
    "knowledgePoints" TEXT,
    "tagResolution" TEXT,
    "tagDeviation" TEXT,
    "tagStatus" TEXT,
    "stage1Keywords" TEXT,
    "source" TEXT,
    "errorType" TEXT,
    "userNotes" TEXT,
    "mistakeCategory" TEXT,
    "mistakeCategorySource" TEXT,
    "masteryLevel" INTEGER NOT NULL DEFAULT 0,
    "levelCountdown" INTEGER,
    "gradeSemester" TEXT,
    "paperLevel" TEXT,
    "manageType" TEXT,
    "manageTypeSource" TEXT,
    "emojiMark" TEXT,
    "printCount" INTEGER NOT NULL DEFAULT 0,
    "reviewPrintCount" INTEGER NOT NULL DEFAULT 0,
    "attention" INTEGER NOT NULL DEFAULT 1,
    "reviewOutcomes" TEXT,
    "levelLedger" TEXT,
    "deepNudgeDismissed" BOOLEAN NOT NULL DEFAULT false,
    "redoCount" INTEGER NOT NULL DEFAULT 0,
    "mergeSource" TEXT,
    "deletedAt" DATETIME,
    "lastPrintedAt" DATETIME,
    "inputMethod" TEXT,
    "cropRegions" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "parentId" TEXT,
    CONSTRAINT "ErrorItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ErrorItem_notebookId_fkey" FOREIGN KEY ("notebookId") REFERENCES "Notebook" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ErrorItem_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "ErrorItem" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_ErrorItem" ("analysis", "answerText", "attention", "createdAt", "cropRegions", "deepNudgeDismissed", "deletedAt", "emojiMark", "errorType", "gradeSemester", "id", "inputMethod", "knowledgePoints", "lastPrintedAt", "levelCountdown", "levelLedger", "manageType", "manageTypeSource", "masteryLevel", "mergeSource", "mistakeAnalysis", "mistakeCategory", "mistakeCategorySource", "mistakeStatus", "notebookId", "ocrText", "originalImageUrl", "paperLevel", "parentId", "printCount", "questionText", "redoCount", "reviewOutcomes", "reviewPrintCount", "source", "stage1Keywords", "tagDeviation", "tagResolution", "tagStatus", "updatedAt", "userId", "userNotes", "wrongAnswerText") SELECT "analysis", "answerText", "attention", "createdAt", "cropRegions", "deepNudgeDismissed", "deletedAt", "emojiMark", "errorType", "gradeSemester", "id", "inputMethod", "knowledgePoints", "lastPrintedAt", "levelCountdown", "levelLedger", "manageType", "manageTypeSource", "masteryLevel", "mergeSource", "mistakeAnalysis", "mistakeCategory", "mistakeCategorySource", "mistakeStatus", "notebookId", "ocrText", "originalImageUrl", "paperLevel", "parentId", "printCount", "questionText", "redoCount", "reviewOutcomes", "reviewPrintCount", "source", "stage1Keywords", "tagDeviation", "tagResolution", "tagStatus", "updatedAt", "userId", "userNotes", "wrongAnswerText" FROM "ErrorItem";
DROP TABLE "ErrorItem";
ALTER TABLE "new_ErrorItem" RENAME TO "ErrorItem";
CREATE INDEX "ErrorItem_notebookId_idx" ON "ErrorItem"("notebookId");
CREATE INDEX "ErrorItem_deletedAt_idx" ON "ErrorItem"("deletedAt");
CREATE INDEX "ErrorItem_userId_createdAt_idx" ON "ErrorItem"("userId", "createdAt");
CREATE INDEX "ErrorItem_parentId_idx" ON "ErrorItem"("parentId");
CREATE TABLE "new_Insight" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "dateKey" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "gradeSemester" TEXT,
    "subject" TEXT,
    "content" TEXT,
    "headword" TEXT,
    "errorItemNo" TEXT,
    "source" TEXT,
    "status" TEXT NOT NULL DEFAULT 'final',
    "errorItemId" TEXT,
    "photoUrl" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Insight_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Insight" ("code", "content", "createdAt", "dateKey", "errorItemId", "errorItemNo", "gradeSemester", "headword", "id", "photoUrl", "seq", "source", "status", "subject", "updatedAt", "userId") SELECT "code", "content", "createdAt", "dateKey", "errorItemId", "errorItemNo", "gradeSemester", "headword", "id", "photoUrl", "seq", "source", "status", "subject", "updatedAt", "userId" FROM "Insight";
DROP TABLE "Insight";
ALTER TABLE "new_Insight" RENAME TO "Insight";
CREATE INDEX "Insight_userId_createdAt_idx" ON "Insight"("userId", "createdAt");
CREATE INDEX "Insight_errorItemId_idx" ON "Insight"("errorItemId");
CREATE INDEX "Insight_userId_status_idx" ON "Insight"("userId", "status");
CREATE INDEX "Insight_userId_headword_idx" ON "Insight"("userId", "headword");
CREATE UNIQUE INDEX "Insight_userId_code_key" ON "Insight"("userId", "code");
CREATE UNIQUE INDEX "Insight_userId_dateKey_seq_key" ON "Insight"("userId", "dateKey", "seq");
CREATE UNIQUE INDEX "Insight_userId_errorItemNo_key" ON "Insight"("userId", "errorItemNo");
CREATE TABLE "new_UpgradeDecision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "errorItemId" TEXT NOT NULL,
    "decision" TEXT NOT NULL DEFAULT 'kept',
    "wrongCountAtDecision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UpgradeDecision_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "UpgradeDecision_errorItemId_fkey" FOREIGN KEY ("errorItemId") REFERENCES "ErrorItem" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_UpgradeDecision" ("createdAt", "decision", "errorItemId", "id", "updatedAt", "userId", "wrongCountAtDecision") SELECT "createdAt", "decision", "errorItemId", "id", "updatedAt", "userId", "wrongCountAtDecision" FROM "UpgradeDecision";
DROP TABLE "UpgradeDecision";
ALTER TABLE "new_UpgradeDecision" RENAME TO "UpgradeDecision";
CREATE INDEX "UpgradeDecision_userId_decision_idx" ON "UpgradeDecision"("userId", "decision");
CREATE UNIQUE INDEX "UpgradeDecision_userId_errorItemId_key" ON "UpgradeDecision"("userId", "errorItemId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "KgTopic_subject_grade_semester_idx" ON "KgTopic"("subject", "grade", "semester");

-- CreateIndex
CREATE INDEX "KgTopic_name_idx" ON "KgTopic"("name");

-- CreateIndex
CREATE INDEX "KgTopic_chapter_idx" ON "KgTopic"("chapter");

-- CreateIndex
CREATE INDEX "KgEdge_prerequisiteId_idx" ON "KgEdge"("prerequisiteId");

-- CreateIndex
CREATE UNIQUE INDEX "KgEdge_topicId_prerequisiteId_key" ON "KgEdge"("topicId", "prerequisiteId");

-- CreateIndex
CREATE INDEX "KgQuestion_topicId_difficulty_idx" ON "KgQuestion"("topicId", "difficulty");

-- CreateIndex
CREATE INDEX "KgStandard_domain_idx" ON "KgStandard"("domain");

-- CreateIndex
CREATE INDEX "KgEditionEntry_editionId_grade_term_idx" ON "KgEditionEntry"("editionId", "grade", "term");

-- CreateIndex
CREATE UNIQUE INDEX "KgEditionEntry_editionId_topicId_grade_term_key" ON "KgEditionEntry"("editionId", "topicId", "grade", "term");
