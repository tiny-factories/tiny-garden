import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

function createPrismaClient(): PrismaClient {
  // Prisma 7 talks to Postgres through the `pg` driver. Runtime uses the pooled DATABASE_URL.
  const adapter = new PrismaPg({
    connectionString: process.env.DATABASE_URL,
    // pg defaults to no connect timeout (Prisma 6 used 5s). Allow for Neon cold starts.
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
  });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma || createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

const TRANSIENT_PRISMA_CODES = new Set([
  "P1001", // Can't reach database server (Neon cold start / network blip)
  "P1002", // Database server timed out (advisory lock / Neon wake)
  "P1008", // Operations timed out
  "P1017", // Server has closed the connection
]);

/** Network-level failures surfaced by the `pg` driver (Prisma 7 driver adapter). */
const TRANSIENT_DRIVER_ERRORS =
  /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|Connection terminated|timeout exceeded when trying to connect|Can't reach database/i;

function isTransientPrismaError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (TRANSIENT_PRISMA_CODES.has(error.code)) return true;
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return true;
  }
  const message = error instanceof Error ? `${error.message} ${(error as { code?: string }).code ?? ""}` : "";
  return TRANSIENT_DRIVER_ERRORS.test(message);
}

/**
 * Retry a database operation on transient connection errors (P1001, P1002, etc.).
 * Designed for Neon Postgres cold starts where the first connection attempt may
 * fail while the database is waking from suspension.
 */
export async function withDbRetry<T>(
  fn: () => Promise<T>,
  opts?: { maxAttempts?: number; baseDelayMs?: number; label?: string }
): Promise<T> {
  const maxAttempts = opts?.maxAttempts ?? 4;
  const baseDelayMs = opts?.baseDelayMs ?? 2000;
  const label = opts?.label ?? "db";

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (!isTransientPrismaError(error) || attempt === maxAttempts) {
        throw error;
      }
      const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
      const code =
        error instanceof Prisma.PrismaClientKnownRequestError
          ? error.code
          : "init_error";
      console.warn(
        `[${label}] Transient DB error ${code} on attempt ${attempt}/${maxAttempts}, retrying in ${delayMs}ms…`
      );
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError;
}
