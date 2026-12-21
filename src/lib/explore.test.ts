import { describe, expect, it } from "vitest";
import { filterExploreSites, type ExploreSite } from "./explore";

const site = (over: Partial<ExploreSite>): ExploreSite => ({
  id: over.subdomain ?? "x",
  subdomain: "x",
  channelTitle: "X",
  template: "blog",
  featured: false,
  arenaUsername: "someone",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

const sites = [
  site({ subdomain: "birds", channelTitle: "Birds of Prey", template: "gallery", arenaUsername: "ana", createdAt: "2026-03-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" }),
  site({ subdomain: "atlas", channelTitle: "atlas", template: "blog", arenaUsername: "ben", createdAt: "2026-05-01T00:00:00.000Z", updatedAt: "2026-06-01T00:00:00.000Z" }),
  site({ subdomain: "zines", channelTitle: "Zines", template: "gallery", arenaUsername: "cy", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-12-20T00:00:00.000Z" }),
];
const base = { query: "", template: "all", sort: "updated" as const, templateNames: { gallery: "Gallery", blog: "Blog" } };
const ids = (r: ExploreSite[]) => r.map((s) => s.subdomain);

describe("filterExploreSites", () => {
  it("sorts by last update, newest site, or title (case-insensitive)", () => {
    expect(ids(filterExploreSites(sites, base))).toEqual(["zines", "birds", "atlas"]);
    expect(ids(filterExploreSites(sites, { ...base, sort: "newest" }))).toEqual(["atlas", "birds", "zines"]);
    expect(ids(filterExploreSites(sites, { ...base, sort: "az" }))).toEqual(["atlas", "birds", "zines"]);
  });

  it("filters by template", () => {
    expect(ids(filterExploreSites(sites, { ...base, template: "blog" }))).toEqual(["atlas"]);
  });

  it("searches title, subdomain, maker (with or without @) and template name", () => {
    expect(ids(filterExploreSites(sites, { ...base, query: "prey" }))).toEqual(["birds"]);
    expect(ids(filterExploreSites(sites, { ...base, query: "@ben" }))).toEqual(["atlas"]);
    expect(ids(filterExploreSites(sites, { ...base, query: "GALLERY" }))).toEqual(["zines", "birds"]);
  });

  it("doesn't reorder the input array", () => {
    const copy = [...sites];
    filterExploreSites(sites, { ...base, sort: "az" });
    expect(sites).toEqual(copy);
  });
});
