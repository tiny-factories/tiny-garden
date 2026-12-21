import { describe, expect, it } from "vitest";
import { describeBuildError } from "./build-error-display";

describe("describeBuildError", () => {
  it("returns null when there is no error", () => {
    expect(describeBuildError(null)).toBeNull();
  });

  it("asks to log in again for auth failures", () => {
    const issue = describeBuildError("arena:401|Are.na API error: 401 Unauthorized");
    expect(issue?.action).toBe("login");
    expect(issue?.actionLabel).toBeUndefined();
  });

  it("asks to choose a channel when the channel is gone", () => {
    expect(describeBuildError("Are.na API error: 404 Not Found")?.action).toBe("change-channel");
  });

  it("offers Reconnect (pick the same or another channel) when Are.na is unavailable", () => {
    for (const raw of ["Are.na API error: 503 Service Unavailable", "Are.na API error: 429 Too Many Requests"]) {
      const issue = describeBuildError(raw, { hasLiveVersion: true });
      expect(issue?.kind).toBe("arena-unavailable");
      expect(issue?.action).toBe("change-channel");
      expect(issue?.actionLabel).toBe("Reconnect");
      expect(issue?.message).toContain("still online");
    }
  });
});

describe("describeBuildError: local-only builds", () => {
  const raw = "local:unpublished|Built on a development machine without Blob storage; files are only in generated/x";

  it("explains the site isn't live and offers a rebuild", () => {
    const issue = describeBuildError(raw);
    expect(issue).toMatchObject({ kind: "local-only", title: "Not published", action: "retry", actionLabel: "Rebuild" });
    expect(issue!.message).toMatch(/Rebuild it on tiny\.garden/);
    expect(issue!.message).not.toMatch(/Visitors still see/);
  });

  it("mentions the live version when there is one", () => {
    expect(describeBuildError(raw, { hasLiveVersion: true })!.message).toMatch(/Visitors still see the last published version/);
  });
});
