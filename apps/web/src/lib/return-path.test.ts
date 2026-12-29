import { describe, expect, it } from "vitest"

import { safeReturnPath } from "./return-path"

describe("safeReturnPath", () => {
  it("keeps same-site paths and their query, canonicalizing legacy /me/* paths to /quan-ly/*", () => {
    expect(safeReturnPath("/quan-ly/chien-dich")).toBe("/quan-ly/chien-dich")
    expect(safeReturnPath("/me/campaigns")).toBe("/quan-ly/chien-dich")
    expect(safeReturnPath("/me/accounts?tingee=returned")).toBe("/quan-ly/tai-khoan?tingee=returned")
    expect(safeReturnPath("/chien-dich?type=give")).toBe("/chien-dich?type=give")
  })

  it("rejects other origins and tricks", () => {
    for (const value of [
      null,
      undefined,
      "",
      "https://evil.example/",
      "//evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "javascript:alert(1)",
      "/ok\u0000",
      "/auth",
      "/auth?next=/",
      "/auth/login",
      "/auth/callback?code=x",
      "/x/../auth",
      "/x/../auth/login",
      "/x/..//auth/login",
    ]) {
      expect(safeReturnPath(value), String(value)).toBe("/")
    }
  })

  it("rejects dot-segment paths that normalize to protocol-relative URLs (DOS/Give#1407)", () => {
    for (const value of [
      "/x/..//evil.example",
      "/x/..//x/..//evil.example",
      "/.//evil.example",
      "/%2e//evil.example",
      "/x/%2e%2e//evil.example/a?b=1",
    ]) {
      const result = safeReturnPath(value)
      expect(result, value).toBe("/")
      expect(new URL(result, "https://give.vn").origin, value).toBe("https://give.vn")
    }
  })
})
