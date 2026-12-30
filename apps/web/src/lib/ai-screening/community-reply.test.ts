import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { detectTextPiiKinds } from "@/lib/pii-guard"

import {
  buildCheckerCommunityReply,
  buildCommunityReplyShareUrl,
  COMMUNITY_REPLY_COPY_LABEL,
  COMMUNITY_REPLY_TOAST_LABEL,
  sanitizeCommunityReplyOrigin,
} from "./community-reply"
import { SCREENING_DISCLAIMER_VI, type ScreeningReport } from "./types"

const DEFAMATORY_TERMS_RE =
  /lừa\s*đảo|lua\s*dao|\bscam(?:mer)?\b|kẻ\s*gian|ke\s*gian|gian\s*lận|gian\s*lan|giả\s*mạo|gia\s*mao|lừa\s*gạt|chiếm\s*đoạt|tội\s*phạm|lừa\s*lọc|trục\s*lợi|bốc\s*phốt|thủ\s*phạm/iu

const VENDOR_JARGON_RE =
  /\b(?:DOSafe|NAPAS|BIN|Tingee|AER)\b|DOS\s*Claw|bốn\s*mắt|4\s*lớp|gemini-|Đăng nhập bằng DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền/iu

const GV_CODE_RE =
  /(?<![\p{L}0-9])GV-DEMO-[A-Z0-9]{2,12}(?![\p{L}0-9])|(?<![\p{L}0-9])GV[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6,10}(?![\p{L}0-9])/iu

function makeBaseReport(overrides: Partial<ScreeningReport> = {}): ScreeningReport {
  return {
    overallScore: 10,
    riskLevel: "low",
    trustLabelVi: "Tín hiệu minh bạch ổn định",
    summaryVi: "Chưa ghi nhận bất thường.",
    pillars: {
      phone: { pillar: "phone", labelVi: "Số điện thoại", score: 0, level: "low", checked: false, signals: [] },
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 0,
        level: "low",
        checked: false,
        signals: [],
      },
      organizer: {
        pillar: "organizer",
        labelVi: "Người tổ chức",
        score: 0,
        level: "low",
        checked: false,
        signals: [],
      },
      campaign_content: {
        pillar: "campaign_content",
        labelVi: "Nội dung & Nghị định 93",
        score: 0,
        level: "low",
        checked: false,
        signals: [],
      },
    },
    signals: [],
    dosafe: { status: "ok", verdicts: [] },
    ai: { status: "skipped", decree93Gaps: [], recommendedChecksVi: [] },
    disclaimerVi: SCREENING_DISCLAIMER_VI,
    checkedAt: "2026-12-30T09:00:00.000Z",
    ...overrides,
  }
}

function makeVerifiedSafeReport(
  options: { withFreshStatement?: boolean; overrides?: Partial<ScreeningReport> } = {}
): ScreeningReport {
  const organizerSignals = [
    {
      id: "organizer-verified",
      pillar: "organizer" as const,
      severity: "pass" as const,
      titleVi: "Người tổ chức đã xác minh danh tính",
      detailVi: "Đã hoàn tất xác minh.",
      source: "give_db" as const,
    },
    ...(options.withFreshStatement
      ? [
          {
            id: "organizer-statement-fresh",
            pillar: "organizer" as const,
            severity: "pass" as const,
            titleVi: "Sao kê ngân hàng được cập nhật gần đây",
            detailVi: "Cập nhật trong vòng 14 ngày.",
            source: "give_db" as const,
          },
        ]
      : []),
  ]

  return makeBaseReport({
    overallScore: 4,
    riskLevel: "low",
    pillars: {
      phone: { pillar: "phone", labelVi: "Số điện thoại", score: 0, level: "low", checked: true, signals: [] },
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 0,
        level: "low",
        checked: true,
        signals: [
          {
            id: "bank-db-verified-dedicated",
            pillar: "bank_account",
            severity: "pass",
            titleVi: "Tài khoản đã xác minh chuyên biệt",
            detailVi: "Tách riêng cho chiến dịch.",
            source: "give_db",
          },
        ],
      },
      organizer: {
        pillar: "organizer",
        labelVi: "Người tổ chức",
        score: 0,
        level: "low",
        checked: true,
        signals: organizerSignals,
      },
      campaign_content: {
        pillar: "campaign_content",
        labelVi: "Nội dung & Nghị định 93",
        score: 0,
        level: "low",
        checked: true,
        signals: [],
      },
    },
    ...options.overrides,
  })
}

function makeCriticalReportWithHostileData(overrides: Partial<ScreeningReport> = {}): ScreeningReport {
  return makeBaseReport({
    overallScore: 88,
    riskLevel: "critical",
    trustLabelVi: "Phát hiện tín hiệu cảnh báo nghiêm trọng",
    summaryVi:
      "Lừa đảo scam kẻ gian Nguyễn Văn A dùng SĐT 0912345678, STK 19034567890123, CCCD 001204009988, email bad@example.com, mã GVA7K3M9P trên DOSafe.",
    pillars: {
      phone: {
        pillar: "phone",
        labelVi: "Số điện thoại",
        score: 85,
        level: "critical",
        checked: true,
        signals: [
          {
            id: "phone-dosafe-flagged",
            pillar: "phone",
            severity: "flag",
            titleVi: "Số điện thoại 0912345678 có cảnh báo lừa đảo trên DOSafe",
            detailVi: "Trần Thị B bị báo cáo gian lận chiếm đoạt.",
            source: "dosafe",
          },
        ],
      },
      bank_account: {
        pillar: "bank_account",
        labelVi: "Tài khoản nhận tiền",
        score: 70,
        level: "high",
        checked: true,
        signals: [
          {
            id: "bank-holder-name-mismatch",
            pillar: "bank_account",
            severity: "warn",
            titleVi: "Chủ tài khoản 19034567890123 khác tên Nguyễn Văn A",
            detailVi: "Lệch tên chủ tài khoản ngân hàng.",
            source: "rules",
          },
        ],
      },
      organizer: {
        pillar: "organizer",
        labelVi: "Người tổ chức",
        score: 40,
        level: "medium",
        checked: true,
        signals: [],
      },
      campaign_content: {
        pillar: "campaign_content",
        labelVi: "Nội dung & Nghị định 93",
        score: 80,
        level: "critical",
        checked: true,
        signals: [
          {
            id: "content-offplatform",
            pillar: "campaign_content",
            severity: "flag",
            titleVi: "Kêu gọi chuyển thẳng tài khoản cá nhân",
            detailVi: "Gọi 0912345678 hoặc mail bad@example.com.",
            source: "rules",
          },
        ],
      },
    },
    dosafe: {
      status: "ok",
      verdicts: [
        {
          entityType: "phone",
          entityIdMasked: "0912345678",
          riskScore: 90,
          riskLevel: "critical",
          flagged: true,
          categories: ["scam"],
          sources: ["DOSafe"],
          signals: ["fraud"],
          clusterLinked: true,
          summary: "Cảnh báo lừa đảo Nguyễn Văn A",
        },
      ],
    },
    ai: {
      status: "ok",
      model: "gemini-2.5-flash",
      summaryVi: "Nghi vấn giả mạo lừa đảo từ Nguyễn Văn A (0912345678).",
      decree93Gaps: ["Thiếu sao kê công khai"],
      scamIndicatorsVi: ["Dấu hiệu scam chuyển khoản gấp"],
      recommendedChecksVi: ["Xác minh trực tiếp"],
    },
    ...overrides,
  })
}

function assertCommunityReplyInvariants(reply: string, expectedLinkPrefix = "https://give.vn/kiem-tra") {
  const lines = reply.split("\n").filter((line) => line.trim().length > 0)
  expect(lines.length, `expected 3–4 non-empty lines, got:\n${reply}`).toBeGreaterThanOrEqual(3)
  expect(lines.length, `expected 3–4 non-empty lines, got:\n${reply}`).toBeLessThanOrEqual(4)
  expect(reply, `must not contain defamatory accusations:\n${reply}`).not.toMatch(DEFAMATORY_TERMS_RE)
  expect(reply, `must not contain vendor jargon:\n${reply}`).not.toMatch(VENDOR_JARGON_RE)
  expect(reply, `must not contain GV codes:\n${reply}`).not.toMatch(GV_CODE_RE)
  expect(detectTextPiiKinds(reply), `must have zero Decree 13 PII:\n${reply}`).toEqual([])
  expect(reply).toContain(expectedLinkPrefix)
}

describe("community-reply client-safe boundary & copy constants (DOS/Give#1448)", () => {
  it("keeps community-reply.ts strictly client-safe with zero server-only, node:*, supabase, app/*, or AI Gateway imports", () => {
    const filePath = join(dirname(fileURLToPath(import.meta.url)), "community-reply.ts")
    const source = readFileSync(filePath, "utf8")
    expect(source).not.toMatch(/from\s+["'](?:server-only|node:|@\/server\/|@\/lib\/supabase|@\/app\/|ai|@ai-sdk\/)/)
    expect(source).not.toMatch(/import\s+["']server-only["']/)
    expect(COMMUNITY_REPLY_COPY_LABEL).toBe("Chép nhận xét đăng bình luận")
    expect(COMMUNITY_REPLY_TOAST_LABEL).toBe("nhận xét đăng bình luận")
  })
})

describe("sanitizeCommunityReplyOrigin & buildCommunityReplyShareUrl", () => {
  it("allows strictly https://give.vn and https://*.give.vn, canonicalizing www.give.vn and rejecting unsafe or PII/GV-bearing origins", () => {
    expect(sanitizeCommunityReplyOrigin(undefined)).toBe("https://give.vn")
    expect(sanitizeCommunityReplyOrigin("")).toBe("https://give.vn")
    expect(sanitizeCommunityReplyOrigin("https://give.vn")).toBe("https://give.vn")
    expect(sanitizeCommunityReplyOrigin("https://www.give.vn")).toBe("https://give.vn")
    expect(sanitizeCommunityReplyOrigin("https://give.vn.")).toBe("https://give.vn")
    expect(sanitizeCommunityReplyOrigin("https://beta.give.vn")).toBe("https://beta.give.vn")

    for (const unsafe of [
      "http://give.vn",
      "http://beta.give.vn",
      "https://give.vn:8443",
      "https://user:pass@give.vn",
      "https://give-git-feat-metados.vercel.app",
      "https://give.vn.evil.com",
      "https://evil.com",
      "https://localhost",
      "https://0912345678.give.vn",
      "https://sub123456789.give.vn",
      "https://gva7k3m9p.give.vn",
      "https://gv-demo-2026.give.vn",
      "https://xn--bta-9ma.give.vn",
      "https://béta.give.vn",
      "https://0901.234567.give.vn",
      "javascript:alert(1)",
      "not-a-url",
    ]) {
      expect(sanitizeCommunityReplyOrigin(unsafe), unsafe).toBe("https://give.vn")
    }
  })

  it("drops checked links carrying typographic-dash GV–DEMO– codes (DOS/Give#1491)", () => {
    for (const code of ["GV–DEMO–204", "GV\u2014DEMO\u2014204", "GV−DEMO−204"]) {
      for (const checkedUrl of [
        `https://example.org/bai-viet/${code}`,
        `https://example.org/bai-viet?ref=${encodeURIComponent(code)}`,
      ]) {
        expect(buildCommunityReplyShareUrl({ report: makeBaseReport(), checkedUrl }), checkedUrl).toBe(
          "https://give.vn/kiem-tra"
        )
      }
    }
  })

  it("preserves clean social/Give URLs, strips PII query params, and falls back to https://give.vn/kiem-tra on raw text, blocked links, GV codes, or decoded PII", () => {
    const cleanReport = makeBaseReport()

    expect(
      buildCommunityReplyShareUrl({
        report: cleanReport,
        verifiedGiveCampaignSlug: "hoc-bong-vung-cao-2026",
      })
    ).toBe("https://give.vn/kiem-tra?url=https%3A%2F%2Fgive.vn%2Fchien-dich%2Fhoc-bong-vung-cao-2026")

    expect(
      buildCommunityReplyShareUrl({
        report: cleanReport,
        checkedUrl:
          "https://www.facebook.com/groups/thiennguyen/posts/1234567890123456?phone=0912345678&stk=19034567890123&utm_source=zalo",
      })
    ).toBe(
      "https://give.vn/kiem-tra?url=https%3A%2F%2Fwww.facebook.com%2Fgroups%2Fthiennguyen%2Fposts%2F1234567890123456%3Futm_source%3Dzalo"
    )

    expect(
      buildCommunityReplyShareUrl({
        report: cleanReport,
        checkedUrl: "https://facebook.com/story.php?story_fbid=1234567890123456",
      })
    ).toBe("https://give.vn/kiem-tra?url=https%3A%2F%2Ffacebook.com%2Fstory.php%3Fstory_fbid%3D1234567890123456")

    expect(
      buildCommunityReplyShareUrl({
        report: cleanReport,
        checkedUrl: "/chien-dich/nuoc-sach-2026",
        origin: "https://beta.give.vn",
      })
    ).toBe("https://beta.give.vn/kiem-tra?url=https%3A%2F%2Fgive.vn%2Fchien-dich%2Fnuoc-sach-2026")

    // Blocked link MUST never embed the blocked URL in ?url=
    const blockedReport = makeBaseReport({
      linkInspection: {
        urlMasked: "127.0.0.1",
        platform: "website",
        platformLabelVi: "Trang web",
        domain: "example.com",
        isHttps: true,
        isShortener: false,
        fetchStatus: "blocked",
        fetchNoteVi: "Blocked",
        extractedPhoneCount: 0,
        extractedBankAccountCount: 0,
      },
    })
    expect(
      buildCommunityReplyShareUrl({
        report: blockedReport,
        checkedUrl: "https://example.com/redirect-internal",
      })
    ).toBe("https://give.vn/kiem-tra")

    // Unsafe URLs, raw text, decoded PII (landline, bank-prefixed, bare 9–16 digit non-social path),
    // percent-encoded GV codes with stray %, hyphenated GV-DEMO, and oversized URLs fall back cleanly
    for (const unsafeTarget of [
      "",
      "   ",
      "Bài kêu gọi chuyển khoản gấp cho bé A",
      "0912345678",
      "VCB 19034567890123",
      "javascript:alert(1)",
      "data:text/html,<h1>x</h1>",
      "http://127.0.0.1/admin",
      "https://localhost/kiem-tra",
      "https://internal.local/post",
      "https://zalo.me/0912345678",
      "https://example.org/user/scam@example.com",
      "https://example.org/cccd/001204009988",
      "https://example.org/receipt/GVA7K3M9P",
      "https://example.org/receipt/GV-DEMO-2026",
      "https://example.org/post-GV-DEMO-2026",
      "https://example.org/giam-50%/receipt/GV%417K3M9P",
      "https://example.org/p?a=%ZZ&b=GV%417K3M9P",
      "https://example.org/post_19034567890123",
      "https://example.org/19034567890123",
      "https://example.org/ung-ho-vcb-19034567890123",
      "https://example.org/p?ref=vcb-19034567890123",
      "https://example.org/p#vcb-19034567890123",
      "https://example.org/p?ref=02812345678",
      "https://example.org/p?note=VCB%2019034567890123",
      "https://give.vn/chien-dich/ung-ho-1234567890",
      `https://example.org/${"a".repeat(2100)}`,
    ]) {
      const shareUrl = buildCommunityReplyShareUrl({ report: cleanReport, checkedUrl: unsafeTarget })
      expect(shareUrl, unsafeTarget).toBe("https://give.vn/kiem-tra")
      expect(detectTextPiiKinds(shareUrl), unsafeTarget).toEqual([])
    }

    // Rejected verifiedGiveCampaignSlug MUST return fallback immediately and NEVER fall through to checkedUrl
    expect(
      buildCommunityReplyShareUrl({
        report: cleanReport,
        verifiedGiveCampaignSlug: "ung-ho-1234567890",
        checkedUrl: "https://give.vn/chien-dich/ung-ho-1234567890",
      })
    ).toBe("https://give.vn/kiem-tra")
    expect(
      buildCommunityReplyShareUrl({
        report: cleanReport,
        verifiedGiveCampaignSlug: "ma-gva7k3m9p",
        checkedUrl: "https://give.vn/chien-dich/hoc-bong-2026",
      })
    ).toBe("https://give.vn/kiem-tra")
    expect(
      buildCommunityReplyShareUrl({
        report: cleanReport,
        verifiedGiveCampaignSlug: "ma-gv-demo-2026",
        checkedUrl: "https://give.vn/chien-dich/hoc-bong-2026",
      })
    ).toBe("https://give.vn/kiem-tra")
  })
})

describe("buildCheckerCommunityReply: neutral states and adversarial safety guards", () => {
  it("mentions public statement ONLY when confirmed (via organizer-statement-fresh or hasPublicStatement)", () => {
    const replyWithStatementSignal = buildCheckerCommunityReply({
      report: makeVerifiedSafeReport({ withFreshStatement: true }),
      breakdown: { scamRedFlags: [] },
      verifiedGiveCampaignSlug: "hoc-bong-vung-cao-2026",
      isVerifiedGiveCampaign: true,
    })

    assertCommunityReplyInvariants(
      replyWithStatementSignal,
      "https://give.vn/kiem-tra?url=https%3A%2F%2Fgive.vn%2Fchien-dich%2Fhoc-bong-vung-cao-2026"
    )
    expect(replyWithStatementSignal).toContain("đã có hồ sơ công khai và sao kê minh bạch")

    const replyWithStatementProp = buildCheckerCommunityReply({
      report: makeVerifiedSafeReport({ withFreshStatement: false }),
      breakdown: { scamRedFlags: [] },
      verifiedGiveCampaignSlug: "hoc-bong-vung-cao-2026",
      isVerifiedGiveCampaign: true,
      hasPublicStatement: true,
    })
    assertCommunityReplyInvariants(replyWithStatementProp)
    expect(replyWithStatementProp).toContain("đã có hồ sơ công khai và sao kê minh bạch")

    // Verified Give campaign WITHOUT confirmed statement MUST NOT falsely claim statement exists
    const replyWithoutStatement = buildCheckerCommunityReply({
      report: makeVerifiedSafeReport({ withFreshStatement: false }),
      breakdown: { scamRedFlags: [] },
      verifiedGiveCampaignSlug: "hoc-bong-moi-mo-2026",
      isVerifiedGiveCampaign: true,
      hasPublicStatement: false,
    })
    assertCommunityReplyInvariants(
      replyWithoutStatement,
      "https://give.vn/kiem-tra?url=https%3A%2F%2Fgive.vn%2Fchien-dich%2Fhoc-bong-moi-mo-2026"
    )
    expect(replyWithoutStatement).toContain("có hồ sơ công khai của đơn vị đã xác minh trên nền tảng")
    expect(replyWithoutStatement).not.toContain("đã có hồ sơ công khai và sao kê minh bạch")
  })

  it("does NOT claim a Give campaign is clean when it has warning/flag findings", () => {
    const reply = buildCheckerCommunityReply({
      report: makeCriticalReportWithHostileData(),
      breakdown: {
        scamRedFlags: [
          {
            id: "flag-1",
            severity: "flag",
            titleVi: "Điểm 1",
            detailVi: "Chi tiết 1",
            originLabelVi: "Code kiểm tra tự động",
          },
          {
            id: "flag-2",
            severity: "warn",
            titleVi: "Điểm 2",
            detailVi: "Chi tiết 2",
            originLabelVi: "Nhận định AI",
          },
        ],
      },
      verifiedGiveCampaignSlug: "chien-dich-can-xem",
      isVerifiedGiveCampaign: true,
    })

    assertCommunityReplyInvariants(reply)
    expect(reply).not.toContain("đã có hồ sơ công khai và sao kê minh bạch")
    expect(reply).toContain("có 2 điểm cần lưu ý trước khi chuyển khoản")
  })

  it("generates a strictly neutral, non-defamatory, zero-PII reply even when report signals contain hostile accusations, names, phones, STKs, CCCD, emails, and GV codes", () => {
    const report = makeCriticalReportWithHostileData()
    const reply = buildCheckerCommunityReply({
      report,
      breakdown: {
        scamRedFlags: [
          {
            id: "f1",
            severity: "flag",
            titleVi: "Lừa đảo scam 0912345678",
            detailVi: "Nguyễn Văn A STK 19034567890123",
            originLabelVi: "Cảnh báo lừa đảo cộng đồng",
          },
          {
            id: "f2",
            severity: "warn",
            titleVi: "Giả mạo CCCD 001204009988",
            detailVi: "Trần Thị B bad@example.com GVA7K3M9P",
            originLabelVi: "Code kiểm tra tự động",
          },
          {
            id: "f3",
            severity: "flag",
            titleVi: "Kẻ gian chiếm đoạt",
            detailVi: "Chuyển gấp",
            originLabelVi: "Nhận định AI",
          },
        ],
      },
      checkedUrl: "https://www.facebook.com/share/p/abc123?phone=0912345678&email=bad@example.com",
    })

    assertCommunityReplyInvariants(
      reply,
      "https://give.vn/kiem-tra?url=https%3A%2F%2Fwww.facebook.com%2Fshare%2Fp%2Fabc123"
    )
    expect(reply).toContain("có 3 điểm cần lưu ý trước khi chuyển khoản")
    expect(reply).toContain("không kết luận về cá nhân hay tổ chức")
    expect(reply).not.toContain("Nguyễn Văn A")
    expect(reply).not.toContain("Trần Thị B")
    expect(reply).not.toContain("0912345678")
    expect(reply).not.toContain("19034567890123")
    expect(reply).not.toContain("001204009988")
    expect(reply).not.toContain("bad@example.com")
    expect(reply).not.toContain("GVA7K3M9P")
  })

  it("counts observable check points directly from report (including clusterLinked verdicts) when breakdown is not supplied", () => {
    const reply = buildCheckerCommunityReply({
      report: makeCriticalReportWithHostileData(),
      checkedUrl: "https://threads.net/@demo_account/post/xyz",
    })

    assertCommunityReplyInvariants(
      reply,
      "https://give.vn/kiem-tra?url=https%3A%2F%2Fthreads.net%2F%40demo_account%2Fpost%2Fxyz"
    )
    // 3 distinct warn/flag signals in pillars + 1 AI scamIndicatorVi = 4
    expect(reply).toContain("có 4 điểm cần lưu ý trước khi chuyển khoản")

    const clusterLinkedReport = makeBaseReport({
      dosafe: {
        status: "ok",
        verdicts: [
          {
            entityType: "phone",
            entityIdMasked: "****1234",
            riskScore: 20,
            riskLevel: "low",
            flagged: false,
            categories: [],
            sources: ["community"],
            signals: [],
            clusterLinked: true,
          },
        ],
      },
    })
    const clusterReply = buildCheckerCommunityReply({ report: clusterLinkedReport })
    assertCommunityReplyInvariants(clusterReply)
    expect(clusterReply).toContain("có 1 điểm cần lưu ý trước khi chuyển khoản")
  })

  it("adapts neutrally to login-walled, blocked, and incomplete link sources both with 0 and with >0 alert points", () => {
    const loginWallClean = makeBaseReport({
      linkInspection: {
        urlMasked: "facebook.com/share/p/demo",
        platform: "facebook",
        platformLabelVi: "Facebook",
        domain: "facebook.com",
        isHttps: true,
        isShortener: false,
        fetchStatus: "login_wall",
        fetchNoteVi: "Yêu cầu đăng nhập",
        extractedPhoneCount: 0,
        extractedBankAccountCount: 0,
      },
    })
    const replyNoAlerts = buildCheckerCommunityReply({
      report: loginWallClean,
      breakdown: { scamRedFlags: [] },
      checkedUrl: "https://www.facebook.com/share/p/demo",
    })
    assertCommunityReplyInvariants(
      replyNoAlerts,
      "https://give.vn/kiem-tra?url=https%3A%2F%2Fwww.facebook.com%2Fshare%2Fp%2Fdemo"
    )
    expect(replyNoAlerts).toContain("chưa đọc hết được nội dung gốc")

    const blockedNoAlerts = makeBaseReport({
      linkInspection: {
        urlMasked: "example.com",
        platform: "website",
        platformLabelVi: "Trang web",
        domain: "example.com",
        isHttps: true,
        isShortener: false,
        fetchStatus: "blocked",
        fetchNoteVi: "Blocked",
        extractedPhoneCount: 0,
        extractedBankAccountCount: 0,
      },
    })
    const blockedReply = buildCheckerCommunityReply({
      report: blockedNoAlerts,
      breakdown: { scamRedFlags: [] },
      checkedUrl: "https://example.com/internal",
    })
    assertCommunityReplyInvariants(blockedReply, "https://give.vn/kiem-tra")
    expect(blockedReply).toContain("chưa thể truy cập nội dung từ đường dẫn này")
    expect(blockedReply).not.toContain("yêu cầu đăng nhập")
    expect(blockedReply).not.toContain("?url=")

    const loginWallWithAlerts = makeCriticalReportWithHostileData({
      linkInspection: loginWallClean.linkInspection,
    })
    const replyWithAlerts = buildCheckerCommunityReply({
      report: loginWallWithAlerts,
      breakdown: {
        scamRedFlags: [
          {
            id: "a",
            severity: "warn",
            titleVi: "Thiếu thông tin",
            detailVi: "Cần xem thêm",
            originLabelVi: "Code kiểm tra tự động",
          },
        ],
      },
      checkedUrl: "https://www.facebook.com/share/p/demo",
    })
    assertCommunityReplyInvariants(
      replyWithAlerts,
      "https://give.vn/kiem-tra?url=https%3A%2F%2Fwww.facebook.com%2Fshare%2Fp%2Fdemo"
    )
    expect(replyWithAlerts).toContain("chưa đọc hết nội dung gốc")
    expect(replyWithAlerts).toContain("có 1 điểm cần lưu ý")
  })

  it("adapts neutrally to clean verified non-Give checks and insufficient-data neutral checks", () => {
    const cleanReply = buildCheckerCommunityReply({
      report: makeVerifiedSafeReport({ withFreshStatement: true }),
      breakdown: { scamRedFlags: [] },
      checkedUrl: "https://example.org/charity-update",
    })
    assertCommunityReplyInvariants(
      cleanReply,
      "https://give.vn/kiem-tra?url=https%3A%2F%2Fexample.org%2Fcharity-update"
    )
    expect(cleanReply).toContain("chưa ghi nhận điểm bất thường")
    expect(cleanReply).toContain("đối chiếu đúng tên tài khoản và sao kê công khai")

    const neutralReply = buildCheckerCommunityReply({
      report: makeBaseReport(),
      breakdown: { scamRedFlags: [] },
      checkedUrl: "Bài kêu gọi không có đường dẫn kèm SĐT 0912345678",
    })
    assertCommunityReplyInvariants(neutralReply, "https://give.vn/kiem-tra")
    expect(neutralReply).toContain("ít dữ liệu công khai để đối chiếu đầy đủ")
    expect(neutralReply).not.toContain("?url=")
    expect(neutralReply).not.toContain("\u2014")

    const degradedReply = buildCheckerCommunityReply({
      report: makeBaseReport({ dosafe: { status: "unavailable", verdicts: [] } }),
      breakdown: { scamRedFlags: [] },
      checkedUrl: "https://example.org/charity-post",
    })
    assertCommunityReplyInvariants(
      degradedReply,
      "https://give.vn/kiem-tra?url=https%3A%2F%2Fexample.org%2Fcharity-post"
    )
    expect(degradedReply).toContain("nguồn đối chiếu cảnh báo tạm thời chưa phản hồi")
    expect(degradedReply).not.toContain("hiện chưa ghi nhận cảnh báo bất thường")
    expect(degradedReply).not.toContain("\u2014")
  })

  it("fails closed to canonical https://give.vn/kiem-tra even if caller passes a PII- or GV-bearing origin", () => {
    const replyPhoneOrigin = buildCheckerCommunityReply({
      report: makeBaseReport(),
      origin: "https://0912345678.give.vn",
    })
    assertCommunityReplyInvariants(replyPhoneOrigin, "https://give.vn/kiem-tra")
    expect(replyPhoneOrigin).not.toContain("0912345678")

    const replyGvOrigin = buildCheckerCommunityReply({
      report: makeBaseReport(),
      origin: "https://gva7k3m9p.give.vn",
    })
    assertCommunityReplyInvariants(replyGvOrigin, "https://give.vn/kiem-tra")
    expect(replyGvOrigin).not.toContain("gva7k3m9p")

    const replyNumericSubOrigin = buildCheckerCommunityReply({
      report: makeBaseReport(),
      origin: "https://sub123456789.give.vn",
    })
    assertCommunityReplyInvariants(replyNumericSubOrigin, "https://give.vn/kiem-tra")
    expect(replyNumericSubOrigin).not.toContain("sub123456789")
  })

  it("handles partial or missing signals, dosafe.verdicts, and ai arrays defensively without throwing (#1457)", () => {
    const partialReport = {
      ...makeBaseReport(),
      signals: undefined,
      dosafe: undefined,
      ai: undefined,
    } as unknown as ScreeningReport

    const reply = buildCheckerCommunityReply({
      report: partialReport,
      checkedUrl: "https://example.org/charity-post",
    })
    assertCommunityReplyInvariants(reply, "https://give.vn/kiem-tra?url=https%3A%2F%2Fexample.org%2Fcharity-post")

    const partialDosafeVerdictsReport = {
      ...makeVerifiedSafeReport({ withFreshStatement: true }),
      signals: undefined,
      dosafe: { status: "ok", verdicts: undefined },
      ai: { status: "ok", scamIndicatorsVi: undefined, decree93Gaps: undefined },
    } as unknown as ScreeningReport

    const reply2 = buildCheckerCommunityReply({
      report: partialDosafeVerdictsReport,
      isVerifiedGiveCampaign: true,
    })
    assertCommunityReplyInvariants(reply2, "https://give.vn/kiem-tra")
    // Missing/corrupted dosafe.verdicts MUST fail closed to degraded neutral, never green verified.
    expect(reply2).toContain("nguồn đối chiếu cảnh báo tạm thời chưa phản hồi")
    expect(reply2).not.toContain("đã có hồ sơ công khai và sao kê minh bạch")

    // Non-array truthy signals / verdicts must be normalized via safeReport before
    // countObservableCheckPoints / hasPassingSignal / isIncompleteLinkSource run (#1468).
    const corruptedNonArrayReport = {
      ...makeVerifiedSafeReport({ withFreshStatement: true }),
      pillars: {
        ...makeVerifiedSafeReport({ withFreshStatement: true }).pillars,
        phone: { pillar: "phone", labelVi: "SĐT", score: 0, level: "low", checked: true, signals: {} },
      },
      signals: "not-an-array",
      dosafe: { status: "ok", verdicts: { bad: true } },
    } as unknown as ScreeningReport

    const reply3 = buildCheckerCommunityReply({
      report: corruptedNonArrayReport,
      isVerifiedGiveCampaign: true,
    })
    assertCommunityReplyInvariants(reply3, "https://give.vn/kiem-tra")
    expect(reply3).toContain("nguồn đối chiếu cảnh báo tạm thời chưa phản hồi")
    expect(reply3).not.toContain("đã có hồ sơ công khai và sao kê minh bạch")
  })
})
