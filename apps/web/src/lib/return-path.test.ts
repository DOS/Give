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
      "",
      "https://evil.example/",
      "//evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "javascript:alert(1)",
      "/ok\u0000",
      "/auth/login",
      "/auth/callback?code=x",
    ]) {
      expect(safeReturnPath(value), String(value)).toBe("/")
    }
  })
})
