import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it, vi } from "vitest"

import { containsGvCode } from "@/lib/give-share-origin"
import type { OrganizerDirectoryEntry, OrganizerDirectorySnapshot } from "@/lib/organizer-directory"
import {
  buildOrganizerDirectoryCardModel,
  buildOrganizerDirectoryCardSeed,
  buildOrganizerDirectoryShareCaption,
  ORGANIZER_DIRECTORY_CARD_FILENAME,
  ORGANIZER_DIRECTORY_CARD_SIZE,
  renderOrganizerDirectoryCardCanvas,
  type OrganizerDirectoryCardEntryInput,
  type OrganizerDirectoryCardSnapshotInput,
} from "@/lib/organizer-directory-card-canvas"
import { detectTextPiiKinds } from "@/lib/pii-guard"

const BANNED_JARGON_RE =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|append-only|BigInt|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres|webhook|HMAC-SHA512|sub-merchant|Master Merchant|RAM|BIN|AER|PII|PKCE)\b|gemini-|DOS\s*Claw|bốn mắt|0%\s*giữ\s*(?:hộ\s*)?tiền/i

const FORBIDDEN_TAX_RE =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|\bCIT\b|khấu trừ(?:\s+thuế)?|giảm\s*thuế|miễn\s*thuế|hoàn\s*thuế|tiết kiệm\s*thuế|ưu\s*đãi\s*thuế/iu

function makeEntry(overrides: Partial<OrganizerDirectoryEntry> = {}): OrganizerDirectoryEntry {
  return {
    handle: "quy-ban-may",
    displayName: "Quỹ Bản Mây",
    kind: "organization",
    verificationStatus: "verified",
    publicCampaignCount: 3,
    liveCampaignCount: 1,
    completedCampaignCount: 2,
    giveCampaignCount: 3,
    backCampaignCount: 0,
    totalVerifiedRaisedVnd: 150_000_000,
    totalDisbursedVnd: 120_000_000,
    totalExplainedOutVnd: 120_000_000,
    totalUnexplainedOutCount: 0,
    disbursementsExplainedPercent: 100,
    publishedImpactReportCount: 2,
    totalContributorsCount: 85,
    excludedNonVndCampaignCount: 0,
    ...overrides,
  }
}

function makeSnapshot(overrides: Partial<OrganizerDirectorySnapshot> = {}): OrganizerDirectorySnapshot {
  return {
    organizers: [
      makeEntry(),
      makeEntry({
        handle: "hoi-thien-nguyen-hue",
        displayName: "Hội Thiện Nguyện Huế",
        kind: "organization",
        verificationStatus: "verified",
        publicCampaignCount: 2,
        liveCampaignCount: 1,
        completedCampaignCount: 1,
        totalVerifiedRaisedVnd: 80_000_000,
        totalDisbursedVnd: 50_000_000,
        totalExplainedOutVnd: 50_000_000,
        totalUnexplainedOutCount: 0,
        disbursementsExplainedPercent: 100,
        publishedImpactReportCount: 1,
        totalContributorsCount: 40,
      }),
    ],
    scannedCampaignCount: 5,
    excludedNonVndCampaignCount: 0,
    isTruncated: false,
    generatedAt: "2026-12-30T18:00:00.000Z", // 01:00 31/12/2026 UTC+7
    ...overrides,
  }
}

function createMockCanvas() {
  const texts: string[] = []
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    font: "",
    textAlign: "left",
    textBaseline: "top",
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillRect: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    fillText: vi.fn((text: string) => {
      texts.push(text)
    }),
  }
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement
  return { canvas, ctx, texts }
}

describe("organizer-directory-card-canvas (Give v122E, DOS/Give#1627)", () => {
  it("builds a live 1080x1080 model with exact BigInt VND sums, top organizers, VN date, caption, and zero PII/U+2014", () => {
    const snapshot = makeSnapshot()
    const seed = buildOrganizerDirectoryCardSeed(snapshot)
    expect(seed).not.toBeNull()
    // Seed must be 100% JSON-serializable (no BigInt across RSC boundary)
    expect(() => JSON.stringify(seed)).not.toThrow()

    const model = buildOrganizerDirectoryCardModel({
      snapshot: seed,
      origin: "https://www.give.vn",
    })
    expect(model.width).toBe(ORGANIZER_DIRECTORY_CARD_SIZE)
    expect(model.height).toBe(ORGANIZER_DIRECTORY_CARD_SIZE)
    expect(model.mode).toBe("live")
    expect(model.fallbackReason).toBeNull()
    expect(model.filename).toBe(ORGANIZER_DIRECTORY_CARD_FILENAME)
    expect(model.canonicalUrl).toBe("https://give.vn/to-chuc")
    expect(model.statusBadgeText).toBe("Dữ liệu sao kê công khai")
    expect(model.statusBadgeTone).toBe("brand")
    expect(model.subtitle).toContain("31/12/2026")
    expect(model.exactAmounts).toEqual({
      totalVerifiedRaisedVnd: 230_000_000n,
      totalDisbursedVnd: 170_000_000n,
      totalExplainedOutVnd: 170_000_000n,
      totalUnexplainedOutVnd: 0n,
    })
    expect(model.metrics?.[0].valueText).toBe("2")
    expect(model.metrics?.[1].valueText).toBe("230.000.000 ₫")
    expect(model.metrics?.[2].valueText).toBe("100%")
    expect(model.metrics?.[3].valueText).toBe("125")
    expect(model.topOrganizers).toHaveLength(2)
    expect(model.topOrganizers[0].handle).toBe("quy-ban-may")

    const caption = buildOrganizerDirectoryShareCaption(model)
    expect(caption).toContain("give.vn/to-chuc")
    expect(caption).toContain("230.000.000 ₫")
    expect(caption).toContain("100%")
    expect(caption).not.toContain("\u2014")
    expect(caption).not.toMatch(BANNED_JARGON_RE)
    expect(caption).not.toMatch(FORBIDDEN_TAX_RE)
    expect(detectTextPiiKinds(caption)).toEqual([])
    expect(containsGvCode(caption)).toBe(false)

    const { canvas, texts } = createMockCanvas()
    expect(renderOrganizerDirectoryCardCanvas(canvas, model)).toBe(true)
    expect(canvas.width).toBe(1080)
    expect(canvas.height).toBe(1080)
    const rendered = texts.join("\n")
    expect(rendered).toContain("230.000.000 ₫")
    expect(rendered).toContain("100%")
    expect(rendered).toContain("Quỹ Bản Mây")
    expect(rendered).not.toContain("\u2014")
    expect(rendered).not.toMatch(BANNED_JARGON_RE)
    expect(rendered).not.toMatch(FORBIDDEN_TAX_RE)
  })

  it("uses exact BigInt separation above Number.MAX_SAFE_INTEGER and clamps explained per organizer", () => {
    const bigEntryA: OrganizerDirectoryCardEntryInput = {
      handle: "org-a",
      displayName: "Tổ chức A",
      kind: "organization",
      verificationStatus: "verified",
      publicCampaignCount: 2,
      totalVerifiedRaisedVnd: "9007199254740995", // > MAX_SAFE_INTEGER
      totalDisbursedVnd: "10000000000000000",
      totalExplainedOutVnd: "12000000000000000", // over-explained anomaly, must clamp to 10e15
      totalUnexplainedOutCount: 0,
      disbursementsExplainedPercent: 100,
    }
    const bigEntryB: OrganizerDirectoryCardEntryInput = {
      handle: "org-b",
      displayName: "Tổ chức B",
      kind: "individual",
      verificationStatus: "unverified",
      publicCampaignCount: 1,
      totalVerifiedRaisedVnd: "5",
      totalDisbursedVnd: "100",
      totalExplainedOutVnd: "99",
      totalUnexplainedOutCount: 1,
      disbursementsExplainedPercent: 99,
    }
    const snapshot: OrganizerDirectoryCardSnapshotInput = {
      organizers: [bigEntryA, bigEntryB],
      scannedCampaignCount: 3,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const model = buildOrganizerDirectoryCardModel({ snapshot, origin: "https://give.vn" })
    expect(model.exactAmounts?.totalVerifiedRaisedVnd).toBe(9_007_199_254_741_000n)
    expect(model.exactAmounts?.totalDisbursedVnd).toBe(10_000_000_000_000_100n)
    expect(model.exactAmounts?.totalExplainedOutVnd).toBe(10_000_000_000_000_099n)
    expect(model.exactAmounts?.totalUnexplainedOutVnd).toBe(1n)
    // Hard <= 99% cap even when ratio rounds near 100%
    expect(model.metrics?.[2].valueText).toBe("99%")
    expect(model.metrics?.[2].tone).toBe("warning")
    expect(model.statusBadgeText).toBe("Cần đối chiếu khoản chi")
    expect(model.caveatLines.join(" ")).toContain("1 khoản chi chưa giải trình")
  })

  it("caps explained percent at 99% whenever totalUnexplainedOutCount > 0 even if caller says 100%", () => {
    const snapshot = makeSnapshot({
      organizers: [
        makeEntry({
          totalDisbursedVnd: 100_000_000,
          totalExplainedOutVnd: 100_000_000,
          totalUnexplainedOutCount: 2,
          disbursementsExplainedPercent: 100,
        }),
      ],
    })
    const model = buildOrganizerDirectoryCardModel({ snapshot })
    expect(model.metrics?.[2].valueText).toBe("99%")
    expect(model.metrics?.[2].tone).toBe("warning")
    expect(model.topOrganizers[0].explainedText).toBe("99%")
    expect(model.topOrganizers[0].explainedTone).toBe("warning")
  })

  it("returns neutral 'Chưa có' (never NaN or 0%) when totalDisbursedVnd === 0 and discloses truncation & non-VND caveats", () => {
    const snapshot = makeSnapshot({
      organizers: [
        makeEntry({
          totalVerifiedRaisedVnd: 0,
          totalDisbursedVnd: 0,
          totalExplainedOutVnd: 0,
          totalUnexplainedOutCount: 0,
          disbursementsExplainedPercent: null,
          excludedNonVndCampaignCount: 2,
        }),
      ],
      excludedNonVndCampaignCount: 2,
      isTruncated: true,
    })

    const model = buildOrganizerDirectoryCardModel({ snapshot })
    expect(model.metrics?.[2].valueText).toBe("Chưa có")
    expect(model.metrics?.[2].subText).toBe("Chưa phát sinh khoản chi")
    expect(model.caveatLines.join(" ")).toContain("2 chiến dịch dùng đơn vị ngoài VND")
    expect(model.caveatLines.join(" ")).toContain("5.000 chiến dịch công khai đầu tiên")
    expect(buildOrganizerDirectoryShareCaption(model)).not.toContain("NaN")

    // Render with caveats + top organizers exercises compact layout path cleanly
    const { canvas, texts } = createMockCanvas()
    expect(renderOrganizerDirectoryCardCanvas(canvas, model)).toBe(true)
    expect(texts.join("\n")).toContain("5.000 chiến dịch công khai đầu tiên")
    expect(texts.join("\n")).not.toContain("\u2014")
  })

  it("handles all-non-VND directories honestly without fabricating 0 VND totals", () => {
    const snapshot = makeSnapshot({
      organizers: [
        makeEntry({
          publicCampaignCount: 2,
          totalVerifiedRaisedVnd: 0,
          totalDisbursedVnd: 0,
          totalExplainedOutVnd: 0,
          totalUnexplainedOutCount: 0,
          disbursementsExplainedPercent: null,
          excludedNonVndCampaignCount: 2,
        }),
      ],
      excludedNonVndCampaignCount: 2,
    })
    const model = buildOrganizerDirectoryCardModel({ snapshot })
    expect(model.metrics?.[1].valueText).toBe("Chưa có")
    expect(model.metrics?.[1].subText).toBe("Không cộng tổng ngoài VND")
    expect(model.exactAmounts).toBeNull()
  })

  it("falls back to non-custodial charter card when snapshot is null, empty, or truncated-empty", () => {
    const unavailable = buildOrganizerDirectoryCardModel({ snapshot: null })
    expect(unavailable.mode).toBe("charter")
    expect(unavailable.fallbackReason).toBe("unavailable")
    expect(unavailable.metrics).toBeNull()
    expect(buildOrganizerDirectoryShareCaption(unavailable)).toContain("give.vn/to-chuc")

    const empty = buildOrganizerDirectoryCardModel({
      snapshot: { organizers: [], scannedCampaignCount: 0, excludedNonVndCampaignCount: 0, isTruncated: false },
    })
    expect(empty.mode).toBe("charter")
    expect(empty.fallbackReason).toBe("empty")

    const truncatedEmpty = buildOrganizerDirectoryCardModel({
      snapshot: { organizers: [], scannedCampaignCount: 5000, excludedNonVndCampaignCount: 0, isTruncated: true },
    })
    expect(truncatedEmpty.mode).toBe("charter")
    expect(truncatedEmpty.fallbackReason).toBe("unavailable")
    expect(truncatedEmpty.caveatLines.join(" ")).toContain("5.000 chiến dịch công khai đầu tiên")

    const { canvas, texts } = createMockCanvas()
    expect(renderOrganizerDirectoryCardCanvas(canvas, unavailable)).toBe(true)
    expect(texts.join("\n")).toContain("Nghị định 93/2021")
    expect(texts.join("\n")).not.toContain("\u2014")
  })

  it("scrubs PII, GV codes, spoofed verified claims, and rejects unsafe handles/origins; fails closed on guard", () => {
    const dirtySnapshot = makeSnapshot({
      organizers: [
        makeEntry({
          handle: "0901234567", // PII handle must be skipped
          displayName: "Bad Phone Handle",
        }),
        makeEntry({
          handle: "gv23456789", // GV-like handle must be skipped
          displayName: "Bad GV Handle",
        }),
        makeEntry({
          handle: "clean-org",
          verificationStatus: "unverified",
          displayName: "Quỹ Ánh Sáng 0912345678 gv@example.com GV23456789 Đã xác minh",
        }),
      ],
    })

    const model = buildOrganizerDirectoryCardModel({
      snapshot: dirtySnapshot,
      origin: "https://evil.example.com",
    })
    expect(model.canonicalUrl).toBe("https://give.vn/to-chuc")
    // All 3 unique organizers remain counted in totals; only safe handle appears in topOrganizers
    expect(model.metrics?.[0].valueText).toBe("3")
    expect(model.exactAmounts?.totalVerifiedRaisedVnd).toBe(450_000_000n)
    expect(model.topOrganizers).toHaveLength(1)
    expect(model.topOrganizers[0].handle).toBe("clean-org")
    expect(model.topOrganizers[0].isVerified).toBe(false)
    expect(model.topOrganizers[0].displayName).not.toContain("0912345678")
    expect(model.topOrganizers[0].displayName).not.toContain("gv@example.com")
    expect(model.topOrganizers[0].displayName).not.toContain("GV23456789")
    expect(model.topOrganizers[0].displayName).not.toContain("Đã xác minh")

    // forceGuard returns canonical charter card
    const guarded = buildOrganizerDirectoryCardModel({
      snapshot: makeSnapshot(),
      origin: "https://beta.give.vn",
      forceGuard: true,
    })
    expect(guarded.mode).toBe("charter")
    expect(guarded.fallbackReason).toBe("guard")
    expect(guarded.canonicalUrl).toBe("https://give.vn/to-chuc")

    // Filtered names (BIN / U+2014 / #1208 tax claim) NEVER drop totals, unexplained spending, or trigger false "empty"
    const filteredOnlySnapshot = makeSnapshot({
      organizers: [
        makeEntry({
          handle: "tax-org",
          displayName: "Quỹ miễn thuế TNDN 20%",
          totalVerifiedRaisedVnd: 100_000_000,
          totalDisbursedVnd: 50_000_000,
          totalExplainedOutVnd: 50_000_000,
          totalUnexplainedOutCount: 1,
          disbursementsExplainedPercent: 100,
        }),
      ],
    })
    const taxModel = buildOrganizerDirectoryCardModel({ snapshot: filteredOnlySnapshot })
    expect(taxModel.mode).toBe("live")
    expect(taxModel.fallbackReason).toBeNull()
    expect(taxModel.metrics?.[0].valueText).toBe("1")
    expect(taxModel.exactAmounts?.totalVerifiedRaisedVnd).toBe(100_000_000n)
    expect(taxModel.metrics?.[2].valueText).toBe("99%")
    expect(taxModel.metrics?.[2].tone).toBe("warning")
    expect(taxModel.statusBadgeText).toBe("Cần đối chiếu khoản chi")
    expect(taxModel.caveatLines.join(" ")).toContain("1 khoản chi chưa giải trình")
    const combined = `${JSON.stringify(taxModel, (_k, v) => (typeof v === "bigint" ? v.toString() : v))}\n${buildOrganizerDirectoryShareCaption(taxModel)}`
    expect(combined).not.toMatch(FORBIDDEN_TAX_RE)
  })

  it("keeps BIN and em-dash display names in aggregate totals with fallback label and preserves null malformed amounts across seed", () => {
    const mixedSnapshot = makeSnapshot({
      organizers: [
        makeEntry({
          handle: "safe-org",
          displayName: "Quỹ Sạch",
          totalVerifiedRaisedVnd: 100_000_000,
          totalDisbursedVnd: 100_000_000,
          totalExplainedOutVnd: 100_000_000,
          totalUnexplainedOutCount: 0,
          disbursementsExplainedPercent: 100,
        }),
        makeEntry({
          handle: "quy-be-bin",
          displayName: "Quỹ Bé BIN",
          totalVerifiedRaisedVnd: 50_000_000,
          totalDisbursedVnd: 50_000_000,
          totalExplainedOutVnd: 50_000_000,
          totalUnexplainedOutCount: 1,
          disbursementsExplainedPercent: 100,
        }),
        makeEntry({
          handle: "em-dash-org",
          displayName: "Quỹ A \u2014 B",
          totalVerifiedRaisedVnd: 25_000_000,
          totalDisbursedVnd: 25_000_000,
          totalExplainedOutVnd: 25_000_000,
          totalUnexplainedOutCount: 0,
          disbursementsExplainedPercent: 100,
        }),
      ],
    })
    const direct = buildOrganizerDirectoryCardModel({ snapshot: mixedSnapshot })
    const seed = buildOrganizerDirectoryCardSeed(mixedSnapshot)
    const fromSeed = buildOrganizerDirectoryCardModel({ snapshot: seed })

    for (const model of [direct, fromSeed]) {
      expect(model.mode).toBe("live")
      expect(model.metrics?.[0].valueText).toBe("3")
      expect(model.exactAmounts?.totalVerifiedRaisedVnd).toBe(175_000_000n)
      expect(model.exactAmounts?.totalDisbursedVnd).toBe(175_000_000n)
      expect(model.metrics?.[2].valueText).toBe("99%")
      expect(model.statusBadgeText).toBe("Cần đối chiếu khoản chi")
      expect(model.caveatLines.join(" ")).toContain("1 khoản chi chưa giải trình")
      expect(model.topOrganizers.every((r) => !r.displayName.includes("\u2014"))).toBe(true)
    }

    // Seed-vs-direct parity for malformed row amounts (must stay null / "Chưa có VND", never "0 ₫")
    const malformedSnapshot = {
      organizers: [
        makeEntry({
          handle: "bad-amount",
          displayName: "Quỹ Lỗi Số",
          totalVerifiedRaisedVnd: Number.NaN,
          totalDisbursedVnd: -50,
          totalExplainedOutVnd: 0,
          totalUnexplainedOutCount: 0,
          disbursementsExplainedPercent: null,
        }),
      ],
      scannedCampaignCount: 1,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }
    const malformedSeed = buildOrganizerDirectoryCardSeed(malformedSnapshot)
    expect(malformedSeed?.organizers[0].totalVerifiedRaisedVnd).toBeNull()
    expect(malformedSeed?.organizers[0].totalDisbursedVnd).toBeNull()
    expect(malformedSeed?.summary.totalVerifiedRaisedVnd).toBeNull()
    expect(malformedSeed?.summary.totalDisbursedVnd).toBeNull()
    expect(malformedSeed?.summary.hasUncertainAmounts).toBe(true)

    const malformedDirect = buildOrganizerDirectoryCardModel({ snapshot: malformedSnapshot })
    const malformedFromSeed = buildOrganizerDirectoryCardModel({ snapshot: malformedSeed })
    expect(malformedDirect.topOrganizers[0].raisedText).toBe("Chưa có VND")
    expect(malformedFromSeed.topOrganizers[0].raisedText).toBe("Chưa có VND")
    expect(malformedFromSeed.metrics?.[1].valueText).toBe("Chưa có")
    expect(malformedFromSeed.topOrganizers[0].raisedBigInt).toBeNull()
  })

  it("uses zero regex lookbehinds, zero server/DB/AI imports, zero U+2014 em-dashes, and returns false without canvas 2D ctx", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "organizer-directory-card-canvas.ts")
    const source = readFileSync(filePath, "utf8")
    // Safari < 16.4 safety: zero regex lookbehinds (?<! or (?<=
    expect(source).not.toMatch(/\(\?<[!=]/)
    // Pure client-safe module (type-only import from ./organizer-directory is erased at runtime)
    expect(source).not.toMatch(
      /^\s*import\s+(?!type\s).*from\s+["'](?:\.\/organizer-directory["']|\.\/supabase["']|@\/server\/|server-only["']|node:|ai["']|@ai-sdk\/)/m
    )
    expect(source).not.toContain("\u2014")
    const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    expect(withoutComments).not.toMatch(FORBIDDEN_TAX_RE)

    const nullCanvas = { width: 0, height: 0, getContext: () => null } as unknown as HTMLCanvasElement
    const model = buildOrganizerDirectoryCardModel({ snapshot: makeSnapshot() })
    expect(renderOrganizerDirectoryCardCanvas(nullCanvas, model)).toBe(false)
  })
})
