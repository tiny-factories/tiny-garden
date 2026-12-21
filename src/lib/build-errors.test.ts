import { describe, expect, it } from "vitest";
import { isLocalDatabaseUrl } from "./build-errors";

describe("isLocalDatabaseUrl", () => {
  it("treats databases on this machine as local", () => {
    expect(isLocalDatabaseUrl("postgresql://u:p@localhost:5432/db")).toBe(true);
    expect(isLocalDatabaseUrl("postgresql://u:p@127.0.0.1/db")).toBe(true);
    expect(isLocalDatabaseUrl("postgresql://u@[::1]:5432/db")).toBe(true);
    // Unix socket via ?host=/tmp (Postgres.app, the rehearsal runbook).
    expect(isLocalDatabaseUrl("postgresql://postgres@localhost:55432/tg?host=/tmp")).toBe(true);
    expect(isLocalDatabaseUrl("postgresql://postgres@/tg?host=/var/run/postgresql")).toBe(true);
  });

  it("treats hosted databases (and anything unparseable or missing) as shared", () => {
    expect(isLocalDatabaseUrl("postgresql://u:p@ep-abc-123-pooler.us-west-2.aws.neon.tech/db?sslmode=require")).toBe(false);
    expect(isLocalDatabaseUrl("postgresql://u:p@db.example.com:5432/db")).toBe(false);
    expect(isLocalDatabaseUrl("not a url")).toBe(false);
    expect(isLocalDatabaseUrl(undefined)).toBe(false);
  });
});
