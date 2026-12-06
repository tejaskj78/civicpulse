-- AlterTable
ALTER TABLE "User" ADD COLUMN     "passwordHash" TEXT;

-- AlterTable
ALTER TABLE "Issue" ADD COLUMN     "resolvedAt" TIMESTAMP(3);
