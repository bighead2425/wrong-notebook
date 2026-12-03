-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_KgQuestion" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "topicId" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL DEFAULT 'standard',
    "type" TEXT NOT NULL DEFAULT 'choice',
    "prompt" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "explanation" TEXT,
    "verify" TEXT,
    "choices" TEXT,
    "figure" TEXT,
    "hideChoiceText" BOOLEAN NOT NULL DEFAULT false
);
INSERT INTO "new_KgQuestion" ("answer", "difficulty", "explanation", "id", "prompt", "topicId", "type", "verify") SELECT "answer", "difficulty", "explanation", "id", "prompt", "topicId", "type", "verify" FROM "KgQuestion";
DROP TABLE "KgQuestion";
ALTER TABLE "new_KgQuestion" RENAME TO "KgQuestion";
CREATE INDEX "KgQuestion_topicId_difficulty_idx" ON "KgQuestion"("topicId", "difficulty");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
