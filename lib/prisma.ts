import { PrismaClient } from "@prisma/client";

/**
 * Single PrismaClient for the whole process. Next.js dev mode re-evaluates
 * modules on every hot reload, which would otherwise spin up a new connection
 * pool each time and exhaust Postgres — so we cache the client on globalThis.
 */
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
