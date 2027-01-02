import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import {
  buildLiveOverlayApiPath,
  buildLiveOverlayDonations,
  buildLiveOverlayPath,
  buildLiveOverlayPayload,
  buildLiveOverlayUrl,
  formatDonationRelativeTime,
  isValidLiveOverlayPayload,
  isValidLiveOverlaySlug,
  LIVE_OVERLAY_ANONYMOUS_LABEL,
  LIVE_OVERLAY_MAX_DONATIONS,
  parseLiveOverlayOptions,
  sanitizeOverlayTitle,
  sanitizePublicDonorName,
  type LiveOverlayStatementRowInput,
} from "./live-overlay"

function donationRow(overrides: Partial<LiveOverlayStatementRowInput> = {}): LiveOverlayStatementRowInput {
  return {
    id: "tx-1",
    direction: "in",
    asset: "VND",
    amount: 500_000,
    booked_at: "2027-01-01T12:00:00.000Z",
    booked_date_only: false,
    matched: true,
    donor_name: "Minh Anh",
    donor_anonymous: false,
    in_explanation: null,
    own_transfer_label: null,
    return_of: null,
    ...overrides,
  }
}

describe("live-overlay pure helpers (DOS/Give#1777)", () => {
  it("contains zero Safari < 16.4 regex lookbehinds and zero U+2014 em-dashes in source", () => {
    const src = readFileSync(resolve(__dirname, "./live-overlay.ts"), "utf8")
    expect(src).not.toMatch(/\(\?<[=!]/)
    expect(src).not.toContain("\u2014")
  })

  it("validates slugs strictly", () => {
    expect(isValidLiveOverlaySlug("xay-truong-ban-may")).toBe(true)
    expect(isValidLiveOverlaySlug("")).toBe(false)
    expect(isValidLiveOverlaySlug("a".repeat(81))).toBe(false)
    expect(isValidLiveOverlaySlug("UPPER-SLUG")).toBe(false)
    expect(isValidLiveOverlaySlug("bad/slug")).toBe(false)
    expect(isValidLiveOverlaySlug('bad"><script>')).toBe(false)
    expect(isValidLiveOverlaySlug(null)).toBe(false)
  })

  it("parses query params via closed allowlists with safe defaults", () => {
    expect(parseLiveOverlayOptions()).toEqual({
      theme: "transparent",
      layout: "bar",
      poll: 30,
      showGoal: true,
    })

    expect(parseLiveOverlayOptions({ theme: "dark", layout: "toast", poll: "15", goal: "0" })).toEqual({
      theme: "dark",
      layout: "toast",
      poll: 15,
      showGoal: false,
    })

    expect(parseLiveOverlayOptions({ theme: "light", layout: "goal", poll: "60", goal: "1" })).toEqual({
      theme: "light",
      layout: "goal",
      poll: 60,
      showGoal: true,
    })

    // Rejects arbitrary / injected values cleanly.
    expect(
      parseLiveOverlayOptions({
        theme: 'dark" style="background:red',
        layout: "fullscreen",
        poll: "1",
        goal: "false",
      })
    ).toEqual({
      theme: "transparent",
      layout: "bar",
      poll: 30,
      showGoal: true,
    })

    // Clamps out-of-range polls and takes first array item.
    expect(parseLiveOverlayOptions({ poll: ["60", "15"], theme: ["light", "dark"] })).toEqual({
      theme: "light",
      layout: "bar",
      poll: 60,
      showGoal: true,
    })
  })

  it("enforces Decree 13 zero-PII donor name sanitization", () => {
    expect(sanitizePublicDonorName("Cô Ba", false)).toBe("Cô Ba")
    expect(sanitizePublicDonorName("Cô Ba", true)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName(null, false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("   ", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)

    // Phone, email, CCCD, STK, and GV reference codes fall back to anonymous.
    expect(sanitizePublicDonorName("0912345678", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("Minh 0912 345 678", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("donor@example.com", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("001203045678", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("STK 19034567890123", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("GV7K3M9PQ", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("MinhGV7K3M9PQ", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("abcGV1234", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("GV1234567890123", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("GV-A-1", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("Ung ho GV-DEMO-123", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("GV DEMO 1234", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("GV_DEMO_AB12", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("Minh GV1234", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)

    // Full-width digits, full-width GV codes, and full-width emails fall back to anonymous via NFKC.
    expect(sanitizePublicDonorName("Minh ０９１２３４５６７８", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("ＧＶ２Ｋ９Ｍ４ＸＰ", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("ＧＶ-ＤＥＭＯ-１２３", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("ｍｉｎｈ＠ｅｘａｍｐｌｅ．ｃｏｍ", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    // Symbols that NFKC expands into ASCII letters (™ -> TM, º -> o) must still be caught via raw/width-folded forms.
    expect(sanitizePublicDonorName("Minh 0912345678™", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("Minh 0912345678º", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("Minh ０９１２３４５６７８™", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("Minh ０９１２３４５６７８º", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("ＧＶ２Ｋ９Ｍ４ＸＰ™", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    // Unicode \p{No} digits (superscript/subscript/circled) combined with ™/º must fold without expanding ™/º.
    expect(sanitizePublicDonorName("Minh ⁰⁹¹²³⁴⁵⁶⁷⁸™", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("Minh ⁰⁹¹²³⁴⁵⁶⁷⁸º", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("Minh ₀₉₁₂₃₄₅₆₇₈™", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("Minh ⓪⑨①②③④⑤⑥⑦⑧™", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    // Keeping \p{Nd}-only widthFolded prevents adjacent \p{No} digits from fusing onto grouped full-width phones.
    expect(sanitizePublicDonorName("Minh ０９１２ ３４５ ６７８²", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)
    expect(sanitizePublicDonorName("①０９１２ ３４５ ６７８", false)).toBe(LIVE_OVERLAY_ANONYMOUS_LABEL)

    // Normal Vietnamese teacher names starting with GV are kept intact.
    expect(sanitizePublicDonorName("GV Hương Lan", false)).toBe("GV Hương Lan")
    expect(sanitizePublicDonorName("GV-Hoa", false)).toBe("GV-Hoa")

    // Long names are truncated cleanly.
    const longName = "A".repeat(60)
    const sanitized = sanitizePublicDonorName(longName, false)
    expect(Array.from(sanitized).length).toBeLessThanOrEqual(40)
    expect(sanitized.endsWith("…")).toBe(true)

    // Strips HTML angle brackets & control chars.
    expect(sanitizePublicDonorName("Minh <script>\u0007Anh", false)).toBe("Minh scriptAnh")
  })

  it("sanitizes overlay titles cleanly", () => {
    expect(sanitizeOverlayTitle("  Xây\n\ttrường  Bản Mây  ")).toBe("Xây trường Bản Mây")
    expect(sanitizeOverlayTitle("")).toBe("Chiến dịch Give")
    expect(sanitizeOverlayTitle(null)).toBe("Chiến dịch Give")
    expect(sanitizeOverlayTitle("A".repeat(200)).endsWith("…")).toBe(true)
  })

  it("filters statement rows to verified incoming VND donations only and deduplicates", () => {
    const rows: LiveOverlayStatementRowInput[] = [
      donationRow({ id: "ok-1", donor_name: "Lan", amount: 200_000 }),
      donationRow({ id: "ok-1", donor_name: "DUP", amount: 999_000 }),
      donationRow({ id: "out-1", direction: "out", amount: 100_000 }),
      donationRow({ id: "unmatched", matched: false, amount: 100_000 }),
      donationRow({ id: "own", own_transfer_label: "Chuyển sang tài khoản mới" }),
      donationRow({ id: "ret", return_of: "tx-orig" }),
      donationRow({ id: "other-in", in_explanation: "interest" }),
      donationRow({ id: "usd", asset: "USD", amount: 100 }),
      donationRow({ id: "zero", amount: 0 }),
      donationRow({ id: "bad-date", booked_at: "not-a-date" }),
      donationRow({ id: "anon", donor_name: "SECRET", donor_anonymous: true, amount: 300_000 }),
      donationRow({ id: "pii", donor_name: "0912345678", amount: 150_000 }),
    ]

    const result = buildLiveOverlayDonations(rows)
    expect(result).toEqual([
      {
        id: "ok-1",
        displayName: "Lan",
        amountVnd: 200_000,
        bookedAt: "2027-01-01T12:00:00.000Z",
        bookedDateOnly: false,
      },
      {
        id: "anon",
        displayName: LIVE_OVERLAY_ANONYMOUS_LABEL,
        amountVnd: 300_000,
        bookedAt: "2027-01-01T12:00:00.000Z",
        bookedDateOnly: false,
      },
      {
        id: "pii",
        displayName: LIVE_OVERLAY_ANONYMOUS_LABEL,
        amountVnd: 150_000,
        bookedAt: "2027-01-01T12:00:00.000Z",
        bookedDateOnly: false,
      },
    ])

    const many = Array.from({ length: 20 }, (_, i) => donationRow({ id: `tx-${i}` }))
    expect(buildLiveOverlayDonations(many)).toHaveLength(LIVE_OVERLAY_MAX_DONATIONS)
  })

  it("builds safe paths, URLs, and validates payload shape", () => {
    expect(buildLiveOverlayPath("xay-truong")).toBe("/embed/xay-truong/live")
    expect(buildLiveOverlayPath("xay-truong", { theme: "dark", layout: "toast", poll: 15, showGoal: false })).toBe(
      "/embed/xay-truong/live?theme=dark&layout=toast&poll=15&goal=0"
    )
    expect(buildLiveOverlayUrl("xay-truong", { origin: "https://give.vn" })).toBe(
      "https://give.vn/embed/xay-truong/live"
    )
    expect(buildLiveOverlayUrl("xay-truong", { origin: "javascript:alert(1)" })).toBe("/embed/xay-truong/live")
    expect(buildLiveOverlayApiPath("xay-truong")).toBe("/api/embed/xay-truong/live")

    const payload = buildLiveOverlayPayload({
      slug: "xay-truong",
      title: "Xây trường Bản Mây",
      type: "give",
      status: "live",
      asset: "VND",
      totalRaisedVnd: 45_000_000,
      goalAmountVnd: 100_000_000,
      donorCount: 18,
      matchingActive: true,
      matchingRatioLabel: "1:1",
      updatedAt: "2027-01-01T12:00:00.000Z",
      recentDonationRows: [donationRow()],
    })
    expect(payload.progressPercent).toBe(45)
    expect(payload.matching).toEqual({ active: true, ratioLabel: "1:1" })
    expect(payload.showProgressBar).toBe(true)
    expect(payload.showBackersCount).toBe(true)
    expect(payload.acceptingDonations).toBe(true)
    expect(isValidLiveOverlayPayload(payload)).toBe(true)
    expect(isValidLiveOverlayPayload({ ...payload, donorCount: null, showBackersCount: false })).toBe(true)
    expect(isValidLiveOverlayPayload({ ...payload, totalRaisedVnd: -1 })).toBe(false)
    expect(isValidLiveOverlayPayload({ ...payload, progressPercent: 101 })).toBe(false)
    expect(isValidLiveOverlayPayload({ ...payload, slug: "BAD" })).toBe(false)
    expect(isValidLiveOverlayPayload({ ...payload, asset: "USD" })).toBe(false)
    expect(isValidLiveOverlayPayload({ ...payload, asset: "vnd" })).toBe(false)
    expect(isValidLiveOverlayPayload(null)).toBe(false)
  })

  it("formats Vietnamese relative timestamps cleanly", () => {
    const now = new Date("2027-01-01T12:00:00.000Z")
    expect(formatDonationRelativeTime("2027-01-01T11:59:30.000Z", false, now)).toBe("Vừa xong")
    expect(formatDonationRelativeTime("2027-01-01T11:55:00.000Z", false, now)).toBe("5 phút trước")
    expect(formatDonationRelativeTime("2027-01-01T10:00:00.000Z", false, now)).toBe("2 giờ trước")
    expect(formatDonationRelativeTime("2026-12-31T08:00:00.000Z", false, now)).toBe("Hôm qua")
    expect(formatDonationRelativeTime("2026-12-20T08:00:00.000Z", true, now)).toBe("20/12/2026")
  })
})
