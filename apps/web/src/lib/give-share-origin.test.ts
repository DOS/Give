import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import { sanitizeCampaignShareOrigin } from "./campaign-share-caption"
import { buildCsrExecutivePitchMessage, buildCsrPublicAnnouncementPost } from "./csr-proposal"
import { sanitizeDonorShareOrigin } from "./donor-share-caption"
import { containsGvCode, replaceGvCodes, sanitizeGiveShareOrigin } from "./give-share-origin"
import { sanitizeOrganizerCommitteeOrigin } from "./organizer-committee-pitch"
import { sanitizeTrustBadgeOrigin } from "./organizer-trust-badge"

const CANONICAL = "https://give.vn"

function csrOrigin(origin: string): string {
  const url = buildCsrExecutivePitchMessage({ origin }).match(/https:\/\/[^\s)]+\/de-xuat-csr\?/)
  return new URL(url![0]).origin
}

const SANITIZERS = [
  ["shared", sanitizeGiveShareOrigin],
  ["campaign caption", sanitizeCampaignShareOrigin],
  ["committee pitch", sanitizeOrganizerCommitteeOrigin],
  ["trust badge", sanitizeTrustBadgeOrigin],
  ["donor caption", sanitizeDonorShareOrigin],
  ["CSR proposal", csrOrigin],
] as const

const MAX_LENGTH_HOST = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(53)}.give.vn`

describe.each(SANITIZERS)("*.give.vn origin sanitizer: %s (Give v109A, DOS/Give#1482)", (_name, sanitize) => {
  it("keeps give.vn and ordinary subdomains, including a host of exactly 253 characters", () => {
    expect(MAX_LENGTH_HOST).toHaveLength(253)
    expect(sanitize("https://www.give.vn/path")).toBe(CANONICAL)
    expect(sanitize("https://beta.give.vn/path?x=1")).toBe("https://beta.give.vn")
    expect(sanitize("https://beta-2026.give.vn")).toBe("https://beta-2026.give.vn")
    expect(sanitize(`https://${MAX_LENGTH_HOST}`)).toBe(`https://${MAX_LENGTH_HOST}`)
  })

  it.each([
    ["punycode label", "https://xn--gve-1ma.give.vn"],
    ["nested punycode label", "https://beta.xn--gve-1ma.give.vn"],
    ["IDN label that becomes punycode", "https://gí.give.vn"],
    ["host over 253 characters", `https://d${MAX_LENGTH_HOST}`],
    ["digits split across labels", "https://0901.234567.give.vn"],
    ["digits split by hyphens", "https://0901-23-45.give.vn"],
    ["digits split by letters", "https://a0901b234c5.give.vn"],
    ["receipt code", "https://gvabcdefg.give.vn"],
    ["demo code", "https://gv-demo-204.give.vn"],
    ["lookalike suffix", "https://evilgive.vn"],
    ["preview alias", "https://give-git-dev-metados.vercel.app"],
    ["credentials", "https://user:pass@beta.give.vn"],
    ["custom port", "https://beta.give.vn:8443"],
    ["plain HTTP", "http://beta.give.vn"],
  ])("falls back to https://give.vn for %s", (_label, origin) => {
    expect(sanitize(origin)).toBe(CANONICAL)
  })
})

describe("containsGvCode", () => {
  it("matches receipt codes and demo codes written with any dash, repeatedly", () => {
    for (const dash of ["-", "\u2010", "\u2011", "\u2012", "\u2013", "\u2014", "\u2015", "\u2212"]) {
      const text = `Mã GV${dash}DEMO${dash}204 nhé`
      expect(containsGvCode(text), text).toBe(true)
      expect(containsGvCode(text), text).toBe(true)
    }
    expect(containsGvCode("Mã GVABCDEFG")).toBe(true)
    expect(containsGvCode("Đội GV tình nguyện 2026")).toBe(false)
    expect(containsGvCode("xGVABCDEFG")).toBe(false)
    expect(containsGvCode("xGV-DEMO-204")).toBe(false)
  })

  it("contains zero Safari < 16.4 lookbehinds and preserves boundary characters in replaceGvCodes (DOS/Give#1647)", () => {
    const source = readFileSync(resolve(__dirname, "./give-share-origin.ts"), "utf8")
    expect(source).not.toContain("(?<!")
    expect(source).not.toContain("(?<=")

    expect(replaceGvCodes("GV7K3M9P,GV8M4N2Q", "[ẩn]")).toBe("[ẩn],[ẩn]")
    expect(replaceGvCodes("Mã (GV-DEMO-204) và xGVABCDEFG", "$&")).toBe("Mã ($&) và xGVABCDEFG")
    expect(replaceGvCodes("🌱GV7K3M9P!", "[ẩn]")).toBe("🌱[ẩn]!")
  })
})

describe("CSR text", () => {
  it("removes demo codes written with typographic dashes from the sponsor name", () => {
    for (const sponsorCompanyName of ["Công ty Lá GV-DEMO-204", "Công ty Lá GV\u2013DEMO\u2013204"]) {
      for (const text of [
        buildCsrExecutivePitchMessage({ sponsorCompanyName }),
        buildCsrPublicAnnouncementPost({ sponsorCompanyName }),
      ]) {
        expect(text).toContain("Công ty Lá")
        expect(containsGvCode(text)).toBe(false)
      }
    }
  })
})
