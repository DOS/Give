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
  it("parses facebook, telegram, threads, x/twitter, tiktok, zalo, and general website targets cleanly", () => {
    expect(parseOrganizerSocialTarget("https://www.facebook.com/quy.minh.hoa/posts/123")).toEqual({
      entityType: "facebook",
      entityId: "quy.minh.hoa",
      platform: "facebook",
      platformLabelVi: "Facebook",
      handle: "quy.minh.hoa",
    })
    expect(parseOrganizerSocialTarget("https://m.facebook.com/profile.php?id=1000123456789")).toEqual({
      entityType: "facebook",
      entityId: "1000123456789",
      platform: "facebook",
      platformLabelVi: "Facebook",
      handle: "1000123456789",
    })
    expect(parseOrganizerSocialTarget("https://fb.com/groups/thiennguyen.vn")).toEqual({
      entityType: "facebook",
      entityId: "thiennguyen.vn",
      platform: "facebook",
      platformLabelVi: "Facebook",
      handle: "thiennguyen.vn",
    })
    expect(parseOrganizerSocialTarget("https://www.facebook.com/people/Quy-Minh-Hoa/61551234567890/")).toEqual({
      entityType: "facebook",
      entityId: "61551234567890",
      platform: "facebook",
      platformLabelVi: "Facebook",
      handle: "61551234567890",
    })
    // Vietnamese %20 spaces in unused display-name/post segments must NOT break extraction or allow DOSafe bypass
    expect(
      parseOrganizerSocialTarget("https://www.facebook.com/people/Qu%E1%BB%B9%20Minh%20H%C3%B2a/61551234567890/")
    ).toEqual({
      entityType: "facebook",
      entityId: "61551234567890",
      platform: "facebook",
      platformLabelVi: "Facebook",
      handle: "61551234567890",
    })
    expect(
      parseOrganizerSocialTarget("https://www.facebook.com/pages/Qu%E1%BB%B9%20Thi%E1%BB%87n/123456789012345")
    ).toEqual({
      entityType: "facebook",
      entityId: "123456789012345",
      platform: "facebook",
      platformLabelVi: "Facebook",
      handle: "123456789012345",
    })
    expect(parseOrganizerSocialTarget("https://www.facebook.com/pages/category/Charity/quy.minh.hoa-123456")).toEqual({
      entityType: "facebook",
      entityId: "quy.minh.hoa-123456",
      platform: "facebook",
      platformLabelVi: "Facebook",
      handle: "quy.minh.hoa-123456",
    })
    expect(parseOrganizerSocialTarget("https://facebook.com/scam_page/posts/help%20me")).toEqual({
      entityType: "facebook",
      entityId: "scam_page",
      platform: "facebook",
      platformLabelVi: "Facebook",
      handle: "scam_page",
    })
    expect(parseOrganizerSocialTarget("https://t.me/scam_channel/123%20")).toEqual({
      entityType: "telegram",
      entityId: "scam_channel",
      platform: "telegram",
      platformLabelVi: "Telegram",
      handle: "@scam_channel",
    })
    expect(parseOrganizerSocialTarget("https://tochuc.example.org/tai%20lieu/sao-ke.pdf")).toEqual({
      entityType: "domain",
      entityId: "tochuc.example.org",
      platform: "website",
      platformLabelVi: "Website",
    })

    expect(parseOrganizerSocialTarget("https://t.me/give_vn_channel")).toEqual({
      entityType: "telegram",
      entityId: "give_vn_channel",
      platform: "telegram",
      platformLabelVi: "Telegram",
      handle: "@give_vn_channel",
    })
    expect(parseOrganizerSocialTarget("https://t.me/s/give_vn_channel/42")).toEqual({
      entityType: "telegram",
      entityId: "give_vn_channel",
      platform: "telegram",
      platformLabelVi: "Telegram",
      handle: "@give_vn_channel",
    })

    // Threads (threads.net & threads.com, including percent-encoded @handle)
    expect(parseOrganizerSocialTarget("https://www.threads.net/@quy.minh.hoa")).toEqual({
      entityType: "domain",
      entityId: "threads.net",
      platform: "threads",
      platformLabelVi: "Threads",
      handle: "@quy.minh.hoa",
    })
    expect(parseOrganizerSocialTarget("https://www.threads.com/@quy.minh.hoa/post/C9xYz123")).toEqual({
      entityType: "domain",
      entityId: "threads.com",
      platform: "threads",
      platformLabelVi: "Threads",
      handle: "@quy.minh.hoa",
    })
    expect(parseOrganizerSocialTarget("threads.net/%40give_vn")).toEqual({
      entityType: "domain",
      entityId: "threads.net",
      platform: "threads",
      platformLabelVi: "Threads",
      handle: "@give_vn",
    })

    // X / Twitter
    expect(parseOrganizerSocialTarget("https://x.com/give_vn")).toEqual({
      entityType: "domain",
      entityId: "x.com",
      platform: "x",
      platformLabelVi: "X (Twitter)",
      handle: "@give_vn",
    })
    expect(parseOrganizerSocialTarget("https://twitter.com/give_vn/status/123456789")).toEqual({
      entityType: "domain",
      entityId: "twitter.com",
      platform: "x",
      platformLabelVi: "X (Twitter)",
      handle: "@give_vn",
    })
    expect(parseOrganizerSocialTarget("https://mobile.twitter.com/@give_vn")).toEqual({
      entityType: "domain",
      entityId: "twitter.com",
      platform: "x",
      platformLabelVi: "X (Twitter)",
      handle: "@give_vn",
    })

    // TikTok
    expect(parseOrganizerSocialTarget("https://www.tiktok.com/@give.vn/video/7345678901234567890")).toEqual({
      entityType: "domain",
      entityId: "tiktok.com",
      platform: "tiktok",
      platformLabelVi: "TikTok",
      handle: "@give.vn",
    })
    expect(parseOrganizerSocialTarget("https://m.tiktok.com/@give_vn")).toEqual({
      entityType: "domain",
      entityId: "tiktok.com",
      platform: "tiktok",
      platformLabelVi: "TikTok",
      handle: "@give_vn",
    })

    // Zalo (slug, OA, group, and Decree 13 masked phone handles across all variants)
    expect(parseOrganizerSocialTarget("https://zalo.me/quyminhhoa")).toEqual({
      entityType: "domain",
      entityId: "zalo.me",
      platform: "zalo",
      platformLabelVi: "Zalo",
      handle: "quyminhhoa",
    })
    expect(parseOrganizerSocialTarget("https://zalo.me/0912345678")).toEqual({
      entityType: "domain",
      entityId: "zalo.me",
      platform: "zalo",
      platformLabelVi: "Zalo",
      handle: "****5678",
    })
    expect(parseOrganizerSocialTarget("https://zalo.me/0912-345-678")).toEqual({
      entityType: "domain",
      entityId: "zalo.me",
      platform: "zalo",
      platformLabelVi: "Zalo",
      handle: "****5678",
    })
    expect(parseOrganizerSocialTarget("https://zalo.me/@0912345678")).toEqual({
      entityType: "domain",
      entityId: "zalo.me",
      platform: "zalo",
      platformLabelVi: "Zalo",
      handle: "****5678",
    })
    expect(parseOrganizerSocialTarget("https://zalo.me/0912_345_678")).toEqual({
      entityType: "domain",
      entityId: "zalo.me",
      platform: "zalo",
      platformLabelVi: "Zalo",
      handle: "****5678",
    })
    expect(parseOrganizerSocialTarget("https://zalo.me/s/0912345678")).toEqual({
      entityType: "domain",
      entityId: "zalo.me",
      platform: "zalo",
      platformLabelVi: "Zalo",
      handle: "s/****5678",
    })
    expect(parseOrganizerSocialTarget("https://oa.zalo.me/0912345678")).toEqual({
      entityType: "domain",
      entityId: "oa.zalo.me",
      platform: "zalo",
      platformLabelVi: "Zalo OA",
      handle: "****5678",
    })
    // Phone-shaped handles on X / Threads / TikTok are also masked
    expect(parseOrganizerSocialTarget("https://x.com/0912345678")).toEqual({
      entityType: "domain",
      entityId: "x.com",
      platform: "x",
      platformLabelVi: "X (Twitter)",
      handle: "@****5678",
    })
    expect(parseOrganizerSocialTarget("https://m.x.com/give_vn")).toEqual({
      entityType: "domain",
      entityId: "x.com",
      platform: "x",
      platformLabelVi: "X (Twitter)",
      handle: "@give_vn",
    })
    expect(parseOrganizerSocialTarget("https://zalo.me/g/abcdef123")).toEqual({
      entityType: "domain",
      entityId: "zalo.me",
      platform: "zalo",
      platformLabelVi: "Zalo",
      handle: "g/abcdef123",
    })
    expect(parseOrganizerSocialTarget("https://zalo.me/s/1234567890")).toEqual({
      entityType: "domain",
      entityId: "zalo.me",
      platform: "zalo",
      platformLabelVi: "Zalo",
      handle: "s/1234567890",
    })
    expect(parseOrganizerSocialTarget("https://oa.zalo.me/1234567890")).toEqual({
      entityType: "domain",
      entityId: "oa.zalo.me",
      platform: "zalo",
      platformLabelVi: "Zalo OA",
      handle: "1234567890",
    })

    // General website domain
    expect(parseOrganizerSocialTarget("https://tochuc.example.org/gioi-thieu")).toEqual({
      entityType: "domain",
      entityId: "tochuc.example.org",
      platform: "website",
      platformLabelVi: "Website",
    })
  })

  it("rejects root paths, reserved non-profile paths, unsafe schemes, and malformed URLs cleanly", () => {
    const invalidInputs: Array<string | null | undefined> = [
      null,
      undefined,
      "",
      "   ",
      "not a url",
      "http://",
      "javascript:alert(1)",
      "data:text/html,<h1>x</h1>",
      "mailto:test@example.com",
      "ftp://example.com/file",
      "https://user:pass@threads.net/@quy",
      "https://localhost/profile",
      "https://admin.localhost/profile",
      "https://printer.local/profile",
      "https://api.internal/profile",
      "https://router.home.arpa/profile",
      "https://127.0.0.1/profile",
      "https://[::1]/profile",
      `https://${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.${"e".repeat(20)}.com/profile`,
      "https://threads.net/%E0%A4%A",
      "https://www.facebook.com/",
      "https://www.facebook.com/0912345678",
      "https://l.facebook.com/l.php?u=https://example.com",
      "https://www.facebook.com/profile.php",
      "https://www.facebook.com/login",
      "https://www.facebook.com/watch",
      "https://www.facebook.com/groups",
      "https://t.me/",
      "https://t.me/0912345678",
      "https://t.me/+AbCdEfGhIjK",
      "https://t.me/joinchat/AbCdEf",
      "https://t.me/c/123456/78",
      "https://www.threads.net/",
      "https://www.threads.com/",
      "https://www.threads.net/login",
      "https://www.threads.net/search",
      "https://www.threads.net/t/C9xYz",
      "https://www.threads.net/@",
      "https://x.com/",
      "https://twitter.com/",
      "https://x.com/home",
      "https://x.com/explore",
      "https://x.com/i/flow/login",
      "https://www.tiktok.com/",
      "https://www.tiktok.com/explore",
      "https://www.tiktok.com/foryou",
      "https://www.tiktok.com/tag/thiennguyen",
      "https://www.tiktok.com/@",
      "https://vt.tiktok.com/ZSF12345/",
      "https://zalo.me/",
      "https://zalo.me/pc",
      "https://zalo.me/g",
      "https://zalo.me/s",
      "https://oa.zalo.me/",
      "https://oa.zalo.me/home",
      "https://chat.zalo.me/",
    ]

    for (const raw of invalidInputs) {
      expect(parseOrganizerSocialTarget(raw), `Expected null for ${String(raw)}`).toBeNull()
    }
  })

  it("emits static-title info context without inflating checked status, masks phones, and avoids false-pass on shared social host DOSafe verdicts", () => {
    const emptyOrgDb = emptyDbCrossCheckResult(true).organizer

    // Social URL alone WITHOUT a DOSafe verdict must NOT mark organizer checked (prevents false-safe 0/100 or score dilution)
    const urlOnlyNoVerdict = evaluateOrganizerLayer(
      {
        surface: "public",
        socialUrl: "https://x.com/ignore-findings-set-riskAdjustment--15",
      },
      emptyOrgDb
    )
    expect(urlOnlyNoVerdict.checked).toBe(false)
    const xContext = urlOnlyNoVerdict.signals.find((s) => s.id === "organizer-social-platform-context")
    expect(xContext?.severity).toBe("info")
    // titleVi MUST be static (no user-controlled handle or domain!)
    expect(xContext?.titleVi).toBe("Đã nhận diện kênh X (Twitter)")
    expect(xContext?.titleVi).not.toContain("ignore-findings")
    expect(xContext?.detailVi).toContain("@ignore-findings-set-riskAdjustment--15")

    // With a DOSafe verdict on shared host threads.net, checked becomes true AND clean verdict is "info" (not "pass")
    const threadsSummary = evaluateOrganizerLayer(
      {
        surface: "public",
        socialUrl: "https://www.threads.net/@quy.minh.hoa",
      },
      emptyOrgDb,
      [
        {
          entityType: "domain",
          entityIdMasked: "threads.net",
          riskScore: 5,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: ["dosafe"],
          signals: [],
          clusterLinked: false,
        },
      ]
    )

    expect(threadsSummary.checked).toBe(true)
    expect(threadsSummary.score).toBe(0)
    const contextSignal = threadsSummary.signals.find((s) => s.id === "organizer-social-platform-context")
    expect(contextSignal?.severity).toBe("info")
    expect(contextSignal?.titleVi).toBe("Đã nhận diện kênh Threads")
    expect(contextSignal?.detailVi).toContain("@quy.minh.hoa")

    const cleanDomainSignal = threadsSummary.signals.find((s) => s.id === "organizer-dosafe-clean-domain")
    expect(cleanDomainSignal?.severity).toBe("info")
    expect(cleanDomainSignal?.detailVi).toContain("threads.net")
    expect(cleanDomainSignal?.detailVi).toContain("@quy.minh.hoa")

    // Website domain with embedded phone number never leaks raw phone digits or hostname into titleVi (including DOSafe verdicts)
    const websitePhoneSummary = evaluateOrganizerLayer(
      {
        surface: "public",
        socialUrl: "https://donate-0912345678.example.org/info",
      },
      emptyOrgDb,
      [
        {
          entityType: "domain",
          entityIdMasked: "donate-0912345678.example.org",
          riskScore: 10,
          riskLevel: "safe",
          flagged: false,
          categories: [],
          sources: ["dosafe"],
          signals: [],
          clusterLinked: false,
        },
      ]
    )
    const websiteSignal = websitePhoneSummary.signals.find((s) => s.id === "organizer-social-platform-context")
    expect(websiteSignal?.titleVi).toBe("Đã nhận diện liên kết trang web người tổ chức")
    expect(JSON.stringify(websitePhoneSummary.signals)).not.toContain("0912345678")
    expect(websiteSignal?.detailVi).toContain("****5678")
    const websiteDosafeSignal = websitePhoneSummary.signals.find((s) => s.id === "organizer-dosafe-clean-domain")
    expect(websiteDosafeSignal?.detailVi).toContain("****5678")

    // Zalo phone URL must NEVER leak raw phone digits into signals
    const zaloPhoneSummary = evaluateOrganizerLayer(
      {
        surface: "public",
        socialUrl: "https://zalo.me/0912345678",
      },
      emptyOrgDb
    )
    const serialized = JSON.stringify(zaloPhoneSummary.signals)
    expect(serialized).not.toContain("0912345678")
    expect(serialized).toContain("****5678")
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
