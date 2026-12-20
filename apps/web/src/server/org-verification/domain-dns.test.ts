import { describe, expect, it, vi } from "vitest"

import { isValidDomainVerificationToken } from "@/lib/org-verification"
import { generateDomainVerificationToken, verifyDomainDnsTxt, type ResolveTxtFn } from "./domain-dns"

const VALID_TOKEN = "give-verify-0123456789abcdef0123456789abcdef"
const FIXED_DATE = new Date("2026-12-20T11:00:00.000Z")

describe("generateDomainVerificationToken", () => {
  it("generates unique, valid 32-hex tokens", () => {
    const token1 = generateDomainVerificationToken()
    const token2 = generateDomainVerificationToken()
    expect(isValidDomainVerificationToken(token1)).toBe(true)
    expect(isValidDomainVerificationToken(token2)).toBe(true)
    expect(token1).not.toBe(token2)
  })
})

describe("verifyDomainDnsTxt", () => {
  it("rejects invalid domains and tokens with invalid_input without querying DNS", async () => {
    const mockResolve = vi.fn<ResolveTxtFn>()

    expect(await verifyDomainDnsTxt("localhost", VALID_TOKEN, { resolveTxtImpl: mockResolve })).toEqual({
      status: "invalid_input",
    })
    expect(await verifyDomainDnsTxt("127.0.0.1", VALID_TOKEN, { resolveTxtImpl: mockResolve })).toEqual({
      status: "invalid_input",
    })
    expect(await verifyDomainDnsTxt("https://give.vn/foo", VALID_TOKEN, { resolveTxtImpl: mockResolve })).toEqual({
      status: "invalid_input",
    })
    expect(await verifyDomainDnsTxt("give.vn", "not-a-valid-token", { resolveTxtImpl: mockResolve })).toEqual({
      status: "invalid_input",
    })
    expect(await verifyDomainDnsTxt("give.vn", VALID_TOKEN.toUpperCase(), { resolveTxtImpl: mockResolve })).toEqual({
      status: "invalid_input",
    })
    expect(mockResolve).not.toHaveBeenCalled()
  })

  it("verifies exact TXT record match including multi-chunk TXT strings and whitespace trimming", async () => {
    const mockResolve = vi
      .fn<ResolveTxtFn>()
      .mockResolvedValue([
        ["v=spf1 include:_spf.google.com ~all"],
        ["  give-verify-0123456789abcdef", "0123456789abcdef  "],
      ])

    const result = await verifyDomainDnsTxt("Give.VN.", VALID_TOKEN, {
      resolveTxtImpl: mockResolve,
      now: () => FIXED_DATE,
    })

    expect(mockResolve).toHaveBeenCalledTimes(1)
    expect(mockResolve).toHaveBeenCalledWith("_give-verification.give.vn")
    expect(result).toEqual({
      status: "verified",
      domain: "give.vn",
      txtHost: "_give-verification.give.vn",
      verifiedAtIso: "2026-12-20T11:00:00.000Z",
    })
    // Ensure raw verification token is never echoed in result payload.
    expect(JSON.stringify(result)).not.toContain(VALID_TOKEN)
  })

  it("returns not_found when TXT records do not match exactly (case-sensitive, no substring match)", async () => {
    const mockResolve = vi
      .fn<ResolveTxtFn>()
      .mockResolvedValue([
        [VALID_TOKEN.toUpperCase()],
        [`prefix-${VALID_TOKEN}`],
        [`${VALID_TOKEN}-suffix`],
        ["give-verify-ffffffffffffffffffffffffffffffff"],
      ])

    const result = await verifyDomainDnsTxt("charity.org.vn", VALID_TOKEN, { resolveTxtImpl: mockResolve })
    expect(result).toEqual({
      status: "not_found",
      domain: "charity.org.vn",
      txtHost: "_give-verification.charity.org.vn",
    })
  })

  it("maps ENOTFOUND and ENODATA to not_found", async () => {
    for (const code of ["ENOTFOUND", "ENODATA"]) {
      const err = Object.assign(new Error(`queryTxt ${code}`), { code })
      const mockResolve = vi.fn<ResolveTxtFn>().mockRejectedValue(err)
      const result = await verifyDomainDnsTxt("charity.vn", VALID_TOKEN, { resolveTxtImpl: mockResolve })
      expect(result).toEqual({
        status: "not_found",
        domain: "charity.vn",
        txtHost: "_give-verification.charity.vn",
      })
    }
  })

  it("maps transient DNS errors to unavailable and DNS ETIMEOUT to timeout", async () => {
    for (const code of ["ESERVFAIL", "EREFUSED", "ECONNREFUSED"]) {
      const err = Object.assign(new Error(`queryTxt ${code}`), { code })
      const mockResolve = vi.fn<ResolveTxtFn>().mockRejectedValue(err)
      const result = await verifyDomainDnsTxt("charity.vn", VALID_TOKEN, { resolveTxtImpl: mockResolve })
      expect(result).toEqual({
        status: "unavailable",
        domain: "charity.vn",
        txtHost: "_give-verification.charity.vn",
      })
    }

    const etimeout = Object.assign(new Error("queryTxt ETIMEOUT"), { code: "ETIMEOUT" })
    const mockTimeoutCode = vi.fn<ResolveTxtFn>().mockRejectedValue(etimeout)
    expect(await verifyDomainDnsTxt("charity.vn", VALID_TOKEN, { resolveTxtImpl: mockTimeoutCode })).toEqual({
      status: "timeout",
      domain: "charity.vn",
      txtHost: "_give-verification.charity.vn",
    })
  })

  it("enforces timeoutMs cleanly without leaking timers or unhandled rejections", async () => {
    let rejectLate: ((err: Error) => void) | undefined
    const slowResolve = vi.fn<ResolveTxtFn>().mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          rejectLate = reject
        })
    )

    const result = await verifyDomainDnsTxt("charity.vn", VALID_TOKEN, {
      resolveTxtImpl: slowResolve,
      timeoutMs: 25,
    })
    expect(result).toEqual({
      status: "timeout",
      domain: "charity.vn",
      txtHost: "_give-verification.charity.vn",
    })

    // Trigger late rejection after timeout settled — must not become an unhandled rejection.
    rejectLate?.(new Error("late DNS failure"))
    await new Promise((r) => setTimeout(r, 10))
  })
})
