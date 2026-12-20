import { describe, expect, it } from "vitest"

import { evaluateBankLayer } from "./bank-layer"
import { evaluateContentLayer, extractExternalUrls, parseExactVndBigInt } from "./content-layer"
import { emptyDbCrossCheckResult } from "./db-crosscheck"
import { evaluateOrganizerLayer, parseOrganizerSocialTarget } from "./organizer-layer"
import { evaluatePhoneLayer, extractVnPhonesFromText, isFakeOrRepeatingPhone, normalizeVnPhone } from "./phone-layer"

describe("phone-layer", () => {
  it("normalizes valid VN mobile numbers and detects fake/repeating patterns", () => {
    expect(normalizeVnPhone("0912 345 679")).toEqual({
      local: "0912345679",
      e164: "+84912345679",
      strictCarrierMatch: true,
    })
    expect(normalizeVnPhone("+84 389 123 456")).toEqual({
      local: "0389123456",
      e164: "+84389123456",
      strictCarrierMatch: true,
    })
    expect(normalizeVnPhone("0281234567")).toBeNull()
    expect(normalizeVnPhone("12345")).toBeNull()

    expect(isFakeOrRepeatingPhone("0900000000")).toBe(true)
    expect(isFakeOrRepeatingPhone("0911111111")).toBe(true)
    expect(isFakeOrRepeatingPhone("0912345678")).toBe(true)
    expect(isFakeOrRepeatingPhone("0901010101")).toBe(true)
    expect(isFakeOrRepeatingPhone("0903814275")).toBe(false)
  })

  it("extracts off-platform phones from campaign text and merges DB + DOSafe flags", () => {
    const phones = extractVnPhonesFromText("Liên hệ 0903 814 275 hoặc +84 918 223 344 để nhận STK")
    expect(phones.map((p) => p.local)).toEqual(["0903814275", "0918223344"])

    const summary = evaluatePhoneLayer(
      {
        surface: "admin",
        phone: "0903814275",
        campaignStory: "Gọi 0918223344 để chuyển khoản riêng",
      },
      { matchedOrganizerCount: 2, rejectedOrganizerCount: 1, haltedCampaignCount: 1 },
      {
        entityType: "phone",
        entityIdMasked: "****4275",
        riskScore: 86,
        riskLevel: "high",
        flagged: true,
        categories: ["scam"],
        sources: ["checkscam_vn"],
        signals: ["db_flagged_scam"],
        clusterLinked: true,
      }
    )

    expect(summary.checked).toBe(true)
    expect(summary.level).toBe("critical")
    expect(summary.signals.some((s) => s.id === "phone-offplatform-in-text")).toBe(true)
    expect(summary.signals.some((s) => s.id === "phone-db-duplicate-organizers")).toBe(true)
    expect(summary.signals.some((s) => s.id === "phone-db-halted-campaign")).toBe(true)
    expect(summary.signals.some((s) => s.id === "phone-dosafe-flagged")).toBe(true)
  })
})

describe("bank-layer", () => {
  it("validates BIN, account length, Vietnamese diacritic-folded holder name, DB reuse, and DOSafe flags", () => {
    const clean = evaluateBankLayer(
      {
        surface: "organizer",
        bankBin: "970436",
        accountNumber: "0011 0123 45678",
        accountName: "NGUYEN THI DUONG",
        organizerLegalName: "Nguyễn Thị Dương",
      },
      {
        ...emptyDbCrossCheckResult(true).bankAccount,
        matchedRecordCount: 1,
        matchedStatus: "verified",
        matchedKind: "transparent_charity",
        distinctOwnerCount: 1,
      }
    )

    expect(clean.checked).toBe(true)
    expect(clean.score).toBe(0)
    expect(clean.level).toBe("low")
    expect(clean.signals.some((s) => s.id === "bank-holder-name-match")).toBe(true)
    expect(clean.signals.some((s) => s.id === "bank-db-verified-dedicated")).toBe(true)

    const risky = evaluateBankLayer(
      {
        surface: "admin",
        bankBin: "970422",
        accountNumber: "123",
        accountName: "NGUYEN VAN A",
        organizerLegalName: "TRAN THI B",
      },
      {
        matchedRecordCount: 2,
        matchedStatus: "disabled",
        matchedKind: "standard",
        priorRejectedOrDisabledCount: 1,
        activeOtherCampaignBindingCount: 1,
        historicalBindingCount: 2,
        distinctOwnerCount: 2,
      },
      {
        entityType: "bank_account",
        entityIdMasked: "MB:****123",
        riskScore: 90,
        riskLevel: "critical",
        flagged: true,
        categories: ["fraud"],
        sources: ["dosafe_db"],
        signals: ["db_flagged_fraud"],
        clusterLinked: false,
      }
    )

    expect(risky.level).toBe("critical")
    expect(risky.signals.some((s) => s.id === "bank-invalid-account-number")).toBe(true)
    expect(risky.signals.some((s) => s.id === "bank-holder-name-mismatch")).toBe(true)
    expect(risky.signals.some((s) => s.id === "bank-db-prior-rejected-disabled")).toBe(true)
    expect(risky.signals.some((s) => s.id === "bank-db-decree93-active-reuse")).toBe(true)
    expect(risky.signals.some((s) => s.id === "bank-db-multiple-owners")).toBe(true)
    expect(risky.signals.some((s) => s.id === "bank-dosafe-flagged")).toBe(true)
  })
})

describe("organizer-layer", () => {
  it("parses facebook, telegram, and domain targets from social URLs", () => {
    expect(parseOrganizerSocialTarget("https://www.facebook.com/quy.minh.hoa/posts/123")).toEqual({
      entityType: "facebook",
      entityId: "quy.minh.hoa",
    })
    expect(parseOrganizerSocialTarget("https://t.me/give_vn_channel")).toEqual({
      entityType: "telegram",
      entityId: "give_vn_channel",
    })
    expect(parseOrganizerSocialTarget("https://tochuc.example.org/gioi-thieu")).toEqual({
      entityType: "domain",
      entityId: "tochuc.example.org",
    })
  })

  it("evaluates verification status, DB history, statement freshness, and DOSafe verdicts", () => {
    const nowMs = Date.parse("2026-12-12T00:00:00.000Z")
    const summary = evaluateOrganizerLayer(
      {
        surface: "admin",
        organizerName: "Nhóm Kiểm Thử",
        organizerKind: "individual",
        organizerVerificationStatus: "rejected",
        statementFreshness: "2026-10-01T00:00:00.000Z", // > 30 days stale
      },
      {
        verificationStatus: "rejected",
        kind: "individual",
        haltedCampaignCount: 1,
        openReportCount: 0,
        actionedReportCount: 2,
        pendingSwapCount: 0,
        approvedSwapCount: 2,
        rejectedSwapCount: 1,
        lastStatementAt: null,
      },
      [],
      nowMs
    )

    expect(summary.level).toBe("critical")
    expect(summary.signals.some((s) => s.id === "organizer-rejected")).toBe(true)
    expect(summary.signals.some((s) => s.id === "organizer-db-halted-campaigns")).toBe(true)
    expect(summary.signals.some((s) => s.id === "organizer-db-actioned-reports")).toBe(true)
    expect(summary.signals.some((s) => s.id === "organizer-db-frequent-swaps")).toBe(true)
    expect(summary.signals.some((s) => s.id === "organizer-statement-stale")).toBe(true)
  })

  it("emits neutral info signal for unverified organizations and reserves pass signal for verified ones (DOS/Give#1009)", () => {
    const emptyOrgDb = emptyDbCrossCheckResult(true).organizer

    const unverified = evaluateOrganizerLayer(
      {
        surface: "admin",
        organizerName: "Công ty TNHH DOS",
        organizerKind: "organization",
        organizerVerificationStatus: "unverified",
      },
      emptyOrgDb,
      [
        {
          entityType: "organization",
          entityIdMasked: "Công ty TNHH DOS",
          riskScore: 15,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: ["dosafe"],
          signals: [],
          clusterLinked: false,
        },
      ]
    )

    const unverifiedKindSignal = unverified.signals.find((s) => s.id === "organizer-kind-organization-unverified")
    expect(unverifiedKindSignal).toBeDefined()
    expect(unverifiedKindSignal?.severity).toBe("info")
    expect(unverifiedKindSignal?.titleVi).toBe(
      "Hồ sơ khai báo tư cách tổ chức — cần đối chiếu MST / giấy phép pháp nhân khi duyệt"
    )
    expect(unverified.signals.some((s) => s.id === "organizer-kind-organization")).toBe(false)

    // Clean free-text organization DOSafe verdict is also info (not pass) with localized label
    const cleanOrgVerdictSignal = unverified.signals.find((s) => s.id === "organizer-dosafe-clean-organization")
    expect(cleanOrgVerdictSignal?.severity).toBe("info")
    expect(cleanOrgVerdictSignal?.titleVi).toContain("Tên tổ chức (nhập tay)")
    expect(cleanOrgVerdictSignal?.detailVi).toContain("không thay thế xác minh MST / giấy phép pháp nhân")

    // Pending organization also gets info (not pass)
    const pending = evaluateOrganizerLayer(
      {
        surface: "admin",
        organizerName: "Quỹ Từ thiện XYZ",
        organizerKind: "organization",
        organizerVerificationStatus: "pending",
      },
      emptyOrgDb
    )
    expect(
      pending.signals.some((s) => s.id === "organizer-kind-organization-unverified" && s.severity === "info")
    ).toBe(true)
    expect(pending.signals.some((s) => s.id === "organizer-kind-organization")).toBe(false)

    // Verified organization retains the pass legal-entity signal
    const verified = evaluateOrganizerLayer(
      {
        surface: "admin",
        organizerName: "Quỹ Ánh Sáng",
        organizerKind: "organization",
        organizerVerificationStatus: "verified",
      },
      emptyOrgDb
    )
    const verifiedKindSignal = verified.signals.find((s) => s.id === "organizer-kind-organization")
    expect(verifiedKindSignal).toBeDefined()
    expect(verifiedKindSignal?.severity).toBe("pass")
    expect(verifiedKindSignal?.titleVi).toBe("Đơn vị đứng ra vận động là tổ chức có pháp nhân")
    expect(verified.signals.some((s) => s.id === "organizer-kind-organization-unverified")).toBe(false)
  })
})

describe("content-layer", () => {
  it("parses exact VND BigInt values and rejects malformed decimals/negatives", () => {
    expect(parseExactVndBigInt("50.000.000")).toBe(50_000_000n)
    expect(parseExactVndBigInt("99999999999999999")).toBe(99_999_999_999_999_999n)
    expect(parseExactVndBigInt("100,000,000 VND")).toBe(100_000_000n)
    expect(parseExactVndBigInt(500_000)).toBe(500_000n)
    expect(parseExactVndBigInt("50.5")).toBeNull()
    expect(parseExactVndBigInt("-100000")).toBeNull()
    expect(parseExactVndBigInt("abc")).toBeNull()
  })

  it("extracts up to 3 unique external non-give.vn HTTPS URLs", () => {
    const text =
      "Xem thêm https://give.vn/chien-dich/abc và https://sub.give.vn/x và http://insecure.example " +
      "cùng https://a.example.org/1, https://a.example.org/1, https://b.example.org/2, " +
      "https://c.example.org/3, https://d.example.org/4 và https://127.0.0.1/admin"
    expect(extractExternalUrls(text)).toEqual([
      "https://a.example.org/1",
      "https://b.example.org/2",
      "https://c.example.org/3",
    ])
  })

  it("detects exact BigInt >25% milestone mismatch, off-platform traps, urgency manipulation, and Decree 93 gaps", () => {
    // Exact boundary test: 25% diff is OK (100 vs 75 -> diff 25 -> 25*100 == 100*25, NOT > 25%)
    const boundaryOk = evaluateContentLayer({
      surface: "organizer",
      goalAmountVnd: "100000000000000000", // > Number.MAX_SAFE_INTEGER!
      milestones: [{ title: "Mốc 1", targetAmountVnd: "75000000000000000" }],
    })
    expect(boundaryOk.summary.signals.some((s) => s.id === "content-goal-milestone-aligned")).toBe(true)

    // Exact boundary test: 1 VND past 25% triggers mismatch!
    const boundaryMismatch = evaluateContentLayer({
      surface: "organizer",
      goalAmountVnd: "100000000000000000",
      milestones: [{ title: "Mốc 1", targetAmountVnd: "74999999999999999" }],
    })
    expect(boundaryMismatch.summary.signals.some((s) => s.id === "content-goal-milestone-mismatch")).toBe(true)

    // Off-platform + urgency + phishing URL
    const scam = evaluateContentLayer(
      {
        surface: "public",
        campaignType: "give",
        campaignTitle: "Khẩn cấp trong 2 giờ!",
        campaignSummary: "Chuyển thẳng STK cá nhân hoặc MoMo, inbox nhận STK ngay, không kịp chờ xác minh!",
        campaignStory: "Xem ảnh tại https://evil.example/donate",
        goalAmountVnd: "200000000",
      },
      [
        {
          entityType: "url",
          entityIdMasked: "evil.example/donate",
          riskScore: 95,
          riskLevel: "critical",
          flagged: true,
          categories: ["phishing"],
          sources: ["phishing_database"],
          signals: ["db_flagged_phishing"],
          clusterLinked: false,
        },
      ]
    )

    expect(scam.externalUrls).toEqual(["https://evil.example/donate"])
    expect(scam.summary.level).toBe("critical")
    expect(scam.summary.signals.some((s) => s.id === "content-offplatform-transfer-trap")).toBe(true)
    expect(scam.summary.signals.some((s) => s.id === "content-urgency-manipulation")).toBe(true)
    expect(scam.summary.signals.some((s) => s.id === "content-high-goal-no-milestones")).toBe(true)
    expect(scam.summary.signals.some((s) => s.id === "content-decree93-cues-sparse")).toBe(true)
    expect(scam.summary.signals.some((s) => s.id === "content-dosafe-url-flagged-1")).toBe(true)
  })
})
