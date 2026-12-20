import { beforeEach, describe, expect, it, vi } from "vitest";

const fns = vi.hoisted(() => ({
  addCacheTag: vi.fn(),
  invalidateByTag: vi.fn(),
  dangerouslyDeleteByTag: vi.fn(),
}));
vi.mock("@vercel/functions", () => fns);

import { purgeSiteCache, tagSiteResponse } from "./site-cache";

// On Vercel the runtime's cache functions can return undefined (not a Promise).
// Calling .catch() on that 500'd every served site in production.
describe("site-cache", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  for (const [name, impl] of [
    ["returns undefined", () => undefined],
    ["returns a resolved promise", () => Promise.resolve()],
    ["returns a rejected promise", () => Promise.reject(new Error("nope"))],
    ["throws synchronously", () => { throw new Error("boom"); }],
  ] as const) {
    it(`tagSiteResponse never throws when addCacheTag ${name}`, async () => {
      fns.addCacheTag.mockImplementation(impl);
      await expect(tagSiteResponse("photography")).resolves.toBeUndefined();
      expect(fns.addCacheTag).toHaveBeenCalledWith("site:photography");
    });

    it(`purgeSiteCache never throws when the purge API ${name}`, async () => {
      fns.invalidateByTag.mockImplementation(impl);
      fns.dangerouslyDeleteByTag.mockImplementation(impl);
      await expect(purgeSiteCache("photography")).resolves.toBeUndefined();
      await expect(purgeSiteCache("photography", { hard: true })).resolves.toBeUndefined();
    });
  }

  it("purgeSiteCache skips empty subdomains", async () => {
    await purgeSiteCache(null);
    expect(fns.invalidateByTag).not.toHaveBeenCalled();
  });
});
