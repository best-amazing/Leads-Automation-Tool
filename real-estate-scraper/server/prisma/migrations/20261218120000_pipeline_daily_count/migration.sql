-- CreateTable
CREATE TABLE "PipelineDailyCount" (
    "day" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PipelineDailyCount_pkey" PRIMARY KEY ("day","source","metric")
);

-- CreateIndex
CREATE INDEX "PipelineDailyCount_day_idx" ON "PipelineDailyCount"("day");
