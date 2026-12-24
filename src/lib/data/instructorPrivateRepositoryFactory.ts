import type { InstructorPrivateRepository } from "./instructorPrivateRepository";
import { PrismaInstructorPrivateRepository } from "./prismaInstructorPrivateRepository";
import { getDataRepositoryOverride } from "./dataRepositoryContext";

// 강사 민감정보 저장소. 라이브 Mongo override(runInstructorAccessRequest 스코프)가 있으면 그걸, 없으면 postgres(Prisma).
export function getInstructorPrivateRepository(): InstructorPrivateRepository {
  const override = getDataRepositoryOverride("instructorPrivate");
  if (override) return override;
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required to access the instructor private repository.");
  }

  return new PrismaInstructorPrivateRepository();
}
