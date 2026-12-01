-- DropIndex
DROP INDEX "Project_companyId_projectCode_key";

-- AlterTable
ALTER TABLE "Company" ALTER COLUMN "companyCode" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Project" ALTER COLUMN "projectCode" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "Project_companyId_projectCode_idx" ON "Project"("companyId", "projectCode");
