import { afterEach, describe, expect, it, vi } from "vitest";
import { encryptSessionPayload, parseSessionCookie } from "./session-crypto";

const payload = { userId: "u1", arenaToken: "tok", arenaUserId: 7, arenaUsername: "ada" };

afterEach(() => vi.unstubAllEnvs());

describe("session cookies", () => {
  it("round-trips a payload", () => {
    const cookie = encryptSessionPayload(JSON.stringify(payload));
    expect(parseSessionCookie(cookie)).toEqual(payload);
  });

  it("uses a fresh IV each time", () => {
    const a = encryptSessionPayload(JSON.stringify(payload));
    const b = encryptSessionPayload(JSON.stringify(payload));
    expect(a).not.toBe(b);
  });

  it("rejects a tampered ciphertext", () => {
    const [iv, tag, data] = encryptSessionPayload(JSON.stringify(payload)).split(":");
    const flipped = (data![0] === "0" ? "1" : "0") + data!.slice(1);
    expect(parseSessionCookie(`${iv}:${tag}:${flipped}`)).toBeNull();
  });

  it("rejects a truncated auth tag", () => {
    const [iv, tag, data] = encryptSessionPayload(JSON.stringify(payload)).split(":");
    expect(parseSessionCookie(`${iv}:${tag!.slice(0, 8)}:${data}`)).toBeNull();
  });

  it("rejects cookies made with another secret", () => {
    const cookie = encryptSessionPayload(JSON.stringify(payload));
    vi.stubEnv("SESSION_SECRET", "a-completely-different-secret-value-0000");
    expect(parseSessionCookie(cookie)).toBeNull();
  });

  it("rejects garbage and empty values", () => {
    expect(parseSessionCookie("")).toBeNull();
    expect(parseSessionCookie(null)).toBeNull();
    expect(parseSessionCookie("not-a-cookie")).toBeNull();
    expect(parseSessionCookie("aa:bb:cc")).toBeNull();
  });

  it("refuses to encrypt without a secret", () => {
    vi.stubEnv("SESSION_SECRET", "");
    expect(() => encryptSessionPayload("{}")).toThrow(/SESSION_SECRET/);
  });
});
