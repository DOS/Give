import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import type { CampaignStatus } from "./campaigns"
import {
  buildOrganizerFaqReplyKit,
  isOrganizerFaqReplyEligible,
  ORGANIZER_FAQ_REPLY_CANONICAL_ORIGIN,
  ORGANIZER_FAQ_REPLY_CHECKER_URL,
  ORGANIZER_FAQ_REPLY_ELIGIBLE_STATUSES,
  sanitizeFaqReplyOrigin,
  sanitizeFaqReplySlug,
  scrubFaqReplyCampaignTitle,
} from "./organizer-faq-replies"
import { detectTextPiiKinds } from "./pii-guard"
import { uniqueSlug } from "./slug"

const BANNED_JARGON_PATTERNS: readonly RegExp[] = [
  /\bNAPAS\b/i,
  /\bBIN\b/,
  /DOSafe/i,
  /Tingee/i,
  /DOS\s*Claw/i,
  /\bAER\b/,
  /bốn mắt/i,
  /4 lớp/i,
  /gemini-/i,
  /Đăng nhập bằng DOS\.Me/i,
  /0%\s*giữ\s*(?:hộ\s*)?tiền/i,
  /\b(?:supabase|vercel|payos)\b/i,
]

describe("organizer-faq-replies (Give v106D, DOS/Give#1449)", () => {
  it("stays strictly client-safe with zero server-only, Node, Supabase, or AI SDK imports", () => {
    const source = readFileSync(resolve(__dirname, "./organizer-faq-replies.ts"), "utf8")
    expect(source).not.toMatch(
      /["']server-only["']|from\s+["']node:|from\s+["']@\/server\/|from\s+["']@\/lib\/supabase|from\s+["']ai["']/
    )
  })

  it("builds all 4 plain-Vietnamese donor trust reply templates with canonical public links and honest disbursement wording", () => {
    const kit = buildOrganizerFaqReplyKit({
      slug: "xay-truong-ban-may",
      campaignTitle: "Xây điểm trường mầm non Bản Mây",
      campaignType: "give",
      status: "live",
      origin: "https://give.vn",
    })

    expect(kit).not.toBeNull()
    expect(kit?.slug).toBe("xay-truong-ban-may")
    expect(kit?.campaignTitle).toBe("Xây điểm trường mầm non Bản Mây")
    expect(kit?.origin).toBe("https://give.vn")
    expect(kit?.campaignUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(kit?.statementUrl).toBe("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(kit?.checkerUrl).toBe(ORGANIZER_FAQ_REPLY_CHECKER_URL)
    expect(kit?.items).toHaveLength(4)

    const [noMiddleman, publicStatement, missingRef, disbursement] = kit!.items

    expect(noMiddleman.id).toBe("no-middleman")
    expect(noMiddleman.question).toBe("Tiền ủng hộ có qua trung gian không?")
    expect(noMiddleman.reply).toContain("0% phí nền tảng")
    expect(noMiddleman.reply).toContain("không giữ tiền")
    expect(noMiddleman.reply).toContain("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(noMiddleman.reply).toContain("https://give.vn/kiem-tra")

    expect(publicStatement.id).toBe("public-statement")
    expect(publicStatement.question).toBe("Xem sao kê thu chi công khai ở đâu?")
    expect(publicStatement.reply).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(publicStatement.reply).toContain("https://give.vn/kiem-tra")

    expect(missingRef.id).toBe("missing-reference")
    expect(missingRef.question).toBe("Chuyển khoản quên ghi mã tham chiếu thì sao?")
    expect(missingRef.reply).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(missingRef.reply).toContain("đối chiếu")
    expect(missingRef.reply).toContain("CCCD")
    expect(missingRef.reply).toContain("không đăng ảnh biên lai")

    expect(disbursement.id).toBe("disbursement-proof")
    expect(disbursement.question).toBe("Khi nào giải ngân và xem chứng từ ở đâu?")
    expect(disbursement.reply).toContain("chứng từ")
    expect(disbursement.reply).toContain("Chưa giải trình")
    expect(disbursement.reply).not.toContain("kèm chứng từ")
    expect(disbursement.reply).toContain("https://give.vn/chien-dich/xay-truong-ban-may")
    expect(disbursement.reply).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(disbursement.reply).toContain("https://give.vn/kiem-tra")

    for (const item of kit!.items) {
      expect(detectTextPiiKinds(item.reply)).toEqual([])
      expect(item.reply).not.toContain("\u2014")
      for (const pattern of BANNED_JARGON_PATTERNS) {
        expect(item.reply).not.toMatch(pattern)
      }
    }
  })

  it("adapts wording accurately for back (all-or-nothing) campaigns and falls back gracefully when campaignTitle is absent", () => {
    const kit = buildOrganizerFaqReplyKit({
      slug: "sach-thieu-nhi-2026",
      campaignTitle: null,
      campaignType: "back",
    })
    expect(kit).not.toBeNull()
    expect(kit?.campaignTitle).toBe("")
    expect(kit?.items[0].reply).toContain("Khi dự án đạt mục tiêu và mở thanh toán")
    expect(kit?.items[0].reply).toContain("dự án này")
    expect(kit?.items[3].reply).toContain("trang dự án")
    for (const item of kit!.items) {
      expect(detectTextPiiKinds(item.reply)).toEqual([])
    }
  })

  it("enforces public eligibility statuses consistent with v104E", () => {
    const eligible: CampaignStatus[] = [...ORGANIZER_FAQ_REPLY_ELIGIBLE_STATUSES]
    expect(eligible).toEqual(["live", "settling", "succeeded", "closed"])
    for (const status of eligible) {
      expect(isOrganizerFaqReplyEligible(status, "xay-truong-ban-may")).toBe(true)
      expect(buildOrganizerFaqReplyKit({ slug: "xay-truong-ban-may", status })).not.toBeNull()
    }

    const hidden: CampaignStatus[] = [
      "draft",
      "in_review",
      "changes_requested",
      "approved",
      "failed",
      "suspended",
      "cancelled",
    ]
    for (const status of hidden) {
      expect(isOrganizerFaqReplyEligible(status, "xay-truong-ban-may")).toBe(false)
      expect(buildOrganizerFaqReplyKit({ slug: "xay-truong-ban-may", status })).toBeNull()
    }
  })

  it.each([
    { input: undefined, expected: "https://give.vn" },
    { input: null, expected: "https://give.vn" },
    { input: "", expected: "https://give.vn" },
    { input: "https://give.vn", expected: "https://give.vn" },
    { input: "https://give.vn/foo?bar=1#baz", expected: "https://give.vn" },
    { input: "https://www.give.vn", expected: "https://give.vn" },
    { input: "https://beta.give.vn", expected: "https://beta.give.vn" },
    { input: "https://staging.give.vn/", expected: "https://staging.give.vn" },
    { input: "https://v2.beta.give.vn", expected: "https://v2.beta.give.vn" },
    { input: "http://give.vn", expected: "https://give.vn" },
    { input: "http://beta.give.vn", expected: "https://give.vn" },
    { input: "http://localhost:3000", expected: "https://give.vn" },
    { input: "https://give-git-pr-metados.vercel.app", expected: "https://give.vn" },
    { input: "https://evil.com", expected: "https://give.vn" },
    { input: "https://give.vn.evil.com", expected: "https://give.vn" },
    { input: "https://evil-give.vn", expected: "https://give.vn" },
    { input: "https://user:pass@beta.give.vn", expected: "https://give.vn" },
    { input: "https://beta.give.vn:8443", expected: "https://give.vn" },
    { input: "https://0901234567.give.vn", expected: "https://give.vn" },
    { input: "https://001203045678.give.vn", expected: "https://give.vn" },
    { input: "https://19034567890123.give.vn", expected: "https://give.vn" },
    { input: "https://090-123-4567.give.vn", expected: "https://give.vn" },
    { input: "https://090.123.4567.give.vn", expected: "https://give.vn" },
    { input: "https://sub-001203045678.give.vn", expected: "https://give.vn" },
    { input: "https://sub123456789.give.vn", expected: "https://give.vn" },
    { input: "https://gva7k3m9p.give.vn", expected: "https://give.vn" },
    { input: "https://gv-demo-2026.give.vn", expected: "https://give.vn" },
    { input: "https://xn--bta-9ma.give.vn", expected: "https://give.vn" },
    { input: "https://béta.give.vn", expected: "https://give.vn" },
    { input: "javascript:alert(1)", expected: "https://give.vn" },
    { input: "data:text/html,<script>alert(1)</script>", expected: "https://give.vn" },
  ])("sanitizes origin $input strictly to $expected (rejecting numeric PII subdomains)", ({ input, expected }) => {
    expect(sanitizeFaqReplyOrigin(input)).toBe(expected)
    expect(ORGANIZER_FAQ_REPLY_CANONICAL_ORIGIN).toBe("https://give.vn")
  })

  it("scrubs typographic-dash GV–DEMO– codes from campaign titles (DOS/Give#1491)", () => {
    for (const code of ["GV-DEMO-204", "GV–DEMO–204", "GV\u2014DEMO\u2014204", "GV−DEMO−204"]) {
      const cleaned = scrubFaqReplyCampaignTitle(`Xây trường ${code} Bản Mây`)
      expect(cleaned, code).toBe("Xây trường Bản Mây")
    }
  })

  it("allows benign year/date/amount slugs (including uniqueSlug base36 suffixes) while rejecting malformed and long-digit or letter-glued PII slugs", () => {
    expect(sanitizeFaqReplySlug("xay-truong-ban-may")).toBe("xay-truong-ban-may")
    expect(sanitizeFaqReplySlug("hoc-bong-2025-2026")).toBe("hoc-bong-2025-2026")
    expect(sanitizeFaqReplySlug("hoc-bong-2025-2026-7k3mz")).toBe("hoc-bong-2025-2026-7k3mz")
    expect(sanitizeFaqReplySlug("hoc-bong-2025-2026-100-suat-ab1cd")).toBe("hoc-bong-2025-2026-100-suat-ab1cd")
    expect(sanitizeFaqReplySlug("dot-1-2026-3-2026-100-suat-ab1cd")).toBe("dot-1-2026-3-2026-100-suat-ab1cd")
    expect(sanitizeFaqReplySlug("hoc-bong-2026-7890a")).toBe("hoc-bong-2026-7890a")
    expect(sanitizeFaqReplySlug("hoc-bong-2026-78901")).toBe("hoc-bong-2026-78901")
    expect(sanitizeFaqReplySlug("hoc-bong-khoa-15-2025-2026-ab1cd")).toBe("hoc-bong-khoa-15-2025-2026-ab1cd")
    expect(sanitizeFaqReplySlug("khoa-15-2026-789ab")).toBe("khoa-15-2026-789ab")
    expect(sanitizeFaqReplySlug("trao-qua-thang-12-2026-78abc")).toBe("trao-qua-thang-12-2026-78abc")
    expect(sanitizeFaqReplySlug("trao-qua-thang-9-2026-789ab")).toBe("trao-qua-thang-9-2026-789ab")
    expect(sanitizeFaqReplySlug("trao-qua-tet-2026-1000-phan-qua-ab1cd")).toBe("trao-qua-tet-2026-1000-phan-qua-ab1cd")
    expect(sanitizeFaqReplySlug("trao-qua-tet-2026-10000-phan-qua-ab1cd")).toBe(
      "trao-qua-tet-2026-10000-phan-qua-ab1cd"
    )
    expect(sanitizeFaqReplySlug("quyen-gop-01-12-31-12-ab1cd")).toBe("quyen-gop-01-12-31-12-ab1cd")
    expect(sanitizeFaqReplySlug("quyen-gop-01-12-31-12-7k3mz")).toBe("quyen-gop-01-12-31-12-7k3mz")
    expect(sanitizeFaqReplySlug("quy-150000000d-xay-truong-ab1cd")).toBe("quy-150000000d-xay-truong-ab1cd")
    expect(sanitizeFaqReplySlug("trao-qua-tet-2026-1-000-phan-qua-ab1cd")).toBe(
      "trao-qua-tet-2026-1-000-phan-qua-ab1cd"
    )
    expect(sanitizeFaqReplySlug("hoc-bong-9-2026-5-2027-ab1cd")).toBe("hoc-bong-9-2026-5-2027-ab1cd")
    expect(sanitizeFaqReplySlug("hoc-bong-9-2026-5-2027-7k3mz")).toBe("hoc-bong-9-2026-5-2027-7k3mz")
    expect(sanitizeFaqReplySlug("trao-qua-thang-3-2026-100-suat-ab1cd")).toBe("trao-qua-thang-3-2026-100-suat-ab1cd")
    expect(sanitizeFaqReplySlug("su-kien-2026-12-30")).toBe("su-kien-2026-12-30")
    expect(sanitizeFaqReplySlug("su-kien-30-12-2026-7k3mz")).toBe("su-kien-30-12-2026-7k3mz")
    expect(sanitizeFaqReplySlug("quyen-gop-05-09-2026-30-09-2026-ab1cd")).toBe("quyen-gop-05-09-2026-30-09-2026-ab1cd")
    expect(sanitizeFaqReplySlug("trao-qua-05-09-2026-10-suat-ab1cd")).toBe("trao-qua-05-09-2026-10-suat-ab1cd")
    expect(
      buildOrganizerFaqReplyKit({
        slug: "quyen-gop-05-09-2026-30-09-2026-ab1cd",
        campaignTitle: "Quyên góp 05/09/2026 - 30/09/2026",
        status: "live",
      })?.items
    ).toHaveLength(4)
    expect(
      buildOrganizerFaqReplyKit({
        slug: "trao-qua-05-09-2026-10-suat-ab1cd",
        campaignTitle: "Trao quà 05/09/2026 - 10 suất",
        status: "live",
      })?.items
    ).toHaveLength(4)
    expect(sanitizeFaqReplySlug("quy-150-000-000-d-xay-truong-ab1cd")).toBe("quy-150-000-000-d-xay-truong-ab1cd")
    expect(sanitizeFaqReplySlug("quy-150-000-000d-xay-truong-ab1cd")).toBe("quy-150-000-000d-xay-truong-ab1cd")
    expect(sanitizeFaqReplySlug("quy-150-000-000vnd-xay-truong-ab1cd")).toBe("quy-150-000-000vnd-xay-truong-ab1cd")
    expect(sanitizeFaqReplySlug("quy-12-500-000d-xay-truong-ab1cd")).toBe("quy-12-500-000d-xay-truong-ab1cd")
    expect(sanitizeFaqReplySlug("quy-12-500-000-vnd-xay-truong-ab1cd")).toBe("quy-12-500-000-vnd-xay-truong-ab1cd")

    const badSlugs = [
      null,
      undefined,
      "",
      "   ",
      "a".repeat(81),
      "Xay-Truong",
      "xay truong",
      "xay_truong",
      "xay--truong",
      "-xay-truong",
      "xay-truong-",
      "../admin",
      "xay-truong?ref=1",
      "xay-truong#top",
      "xay-truong/sao-ke",
      "0901234567",
      "001203045678",
      "chien-dich-0901234567",
      "chien-dich0901234567",
      "chien-dich-001203045678",
      "chien-dich-19034567890123",
      "1903-4567-8901-23",
      "quy-090-123-4567",
      "quy-02438123456",
      "zalo090-123-4567",
      "quy090-123-4567",
      "090-123-4567a",
      "quy-090-1234-567x",
      "a1903456-7890123b",
      "001-203-045678x",
      "vcb19034-567-8901",
      "quy-1903-4567-2026-789ab",
      "quy-1903-2026-1234-56-ab1cd",
      "stk-150000000d-ab1cd",
      "stk-2012-34567-ab1cd",
      "vcb-150000000d-ab1cd",
      "quy-84912345678d-ab1cd",
      "ma-gva7k3m9p",
      "ma-gv-demo-2026",
    ]
    for (const bad of badSlugs) {
      expect(sanitizeFaqReplySlug(bad), String(bad)).toBeNull()
      expect(buildOrganizerFaqReplyKit({ slug: bad, campaignTitle: "Chiến dịch" }), String(bad)).toBeNull()
      expect(isOrganizerFaqReplyEligible("live", bad), String(bad)).toBe(false)
    }
  })

  it("preserves benign year ranges (unspaced and spaced), dates, date/month-year ranges, adjacent phase numbers, and formatted VND figures in campaignTitle", () => {
    expect(scrubFaqReplyCampaignTitle("Học bổng vùng cao (2025-2026)")).toBe("Học bổng vùng cao (2025-2026)")
    expect(scrubFaqReplyCampaignTitle("Học bổng năm học 2025 - 2026")).toBe("Học bổng năm học 2025 - 2026")
    expect(scrubFaqReplyCampaignTitle("Học bổng năm học 2025/2026")).toBe("Học bổng năm học 2025/2026")
    expect(scrubFaqReplyCampaignTitle("Học bổng 2025-2026 100 suất")).toBe("Học bổng 2025-2026 100 suất")
    expect(scrubFaqReplyCampaignTitle("Học bổng 2025 \u2013 2026")).toBe("Học bổng 2025 \u2013 2026")
    expect(scrubFaqReplyCampaignTitle("Học bổng (2025 - 2026)")).toBe("Học bổng (2025 - 2026)")
    expect(scrubFaqReplyCampaignTitle("Học bổng khóa 15 2025-2026")).toBe("Học bổng khóa 15 2025-2026")
    expect(scrubFaqReplyCampaignTitle("Học bổng 9/2026 - 5/2027")).toBe("Học bổng 9/2026 - 5/2027")
    expect(scrubFaqReplyCampaignTitle("Trao quà ngày 30/12/2026")).toBe("Trao quà ngày 30/12/2026")
    expect(scrubFaqReplyCampaignTitle("Trao quà đợt 2 - 30/12/2026")).toBe("Trao quà đợt 2 - 30/12/2026")
    expect(scrubFaqReplyCampaignTitle("Đợt quyên góp 01/12/2026 - 31/12/2026")).toBe(
      "Đợt quyên góp 01/12/2026 - 31/12/2026"
    )
    expect(scrubFaqReplyCampaignTitle("Trao quà Tết 2026 - 1000 phần quà")).toBe("Trao quà Tết 2026 - 1000 phần quà")
    expect(scrubFaqReplyCampaignTitle("Trao quà Tết 2026 - 10000 phần quà")).toBe("Trao quà Tết 2026 - 10000 phần quà")
    expect(scrubFaqReplyCampaignTitle("Trao quà Tết 2026 - 1.000 phần quà")).toBe("Trao quà Tết 2026 - 1.000 phần quà")
    expect(scrubFaqReplyCampaignTitle("Trao quà tháng 3/2026 - 100 suất")).toBe("Trao quà tháng 3/2026 - 100 suất")
    expect(scrubFaqReplyCampaignTitle("Quyên góp 01/12 - 31/12")).toBe("Quyên góp 01/12 - 31/12")
    expect(scrubFaqReplyCampaignTitle("Học bổng 2026 (1000 suất)")).toBe("Học bổng 2026 (1000 suất)")
    expect(scrubFaqReplyCampaignTitle("Quỹ 150.000.000 đ xây trường")).toBe("Quỹ 150.000.000 đ xây trường")
    expect(scrubFaqReplyCampaignTitle("Quỹ 150000000đ xây trường")).toBe("Quỹ 150000000đ xây trường")
    expect(scrubFaqReplyCampaignTitle("Quỹ 150.000.000đ đợt 2 - 090 (123) 4567")).toBe("Quỹ 150.000.000đ đợt 2")

    // End-to-end parity: every benign title paired with uniqueSlug(title) builds all 4 replies.
    for (const benignTitle of [
      "Quyên góp 01/12 - 31/12",
      "Học bổng 2025-2026: 100 suất",
      "Học bổng khóa 15 2025-2026",
      "Quỹ 150000000đ xây trường",
      "Trao quà Tết 2026 - 10000 phần quà",
    ]) {
      const generatedSlug = uniqueSlug(benignTitle, () => 0.21)
      const built = buildOrganizerFaqReplyKit({
        slug: generatedSlug,
        campaignTitle: benignTitle,
        status: "live",
      })
      expect(built, `${benignTitle} -> ${generatedSlug}`).not.toBeNull()
      expect(built?.campaignTitle).toBe(benignTitle)
      expect(built?.items).toHaveLength(4)
    }
  })

  it.each([
    { label: "VN mobile phone", raw: "Xây điểm trường - 0901234567", expected: "Xây điểm trường" },
    { label: "Hotline + phone", raw: "Xây điểm trường Hotline: 0912 345 678", expected: "Xây điểm trường" },
    { label: "Zalo + phone", raw: "Xây điểm trường (Zalo 0987.654.321)", expected: "Xây điểm trường" },
    { label: "parenthesized mobile", raw: "Xây điểm trường (090) 123 4567", expected: "Xây điểm trường" },
    { label: "parenthesized 4-digit mobile", raw: "Xây điểm trường (0901) 234 567", expected: "Xây điểm trường" },
    { label: "parenthesized 5-digit mobile", raw: "Xây điểm trường (09012) 34567", expected: "Xây điểm trường" },
    { label: "split middle-bracket mobile", raw: "Xây điểm trường 090 (123) 4567", expected: "Xây điểm trường" },
    { label: "double-bracketed +84 mobile", raw: "Xây điểm trường (+84) (90) 123 4567", expected: "Xây điểm trường" },
    { label: "nested brackets mobile", raw: "Xây điểm trường ((0901234567))", expected: "Xây điểm trường" },
    { label: "square-bracketed mobile", raw: "Xây điểm trường [090] 123-4567", expected: "Xây điểm trường" },
    { label: "bracketed +84 mobile", raw: "Xây điểm trường (+84) 901 234 567", expected: "Xây điểm trường" },
    { label: "bracketed +84 90 mobile", raw: "Xây điểm trường (+84 90) 123 4567", expected: "Xây điểm trường" },
    { label: "bracketed landline", raw: "Xây điểm trường (024) 3812 3456", expected: "Xây điểm trường" },
    { label: "6-digit prefix landline", raw: "Xây điểm trường (024381) 23456", expected: "Xây điểm trường" },
    { label: "en-dash separated mobile", raw: "Xây điểm trường 090\u2013123\u20134567", expected: "Xây điểm trường" },
    { label: "em-dash separated mobile", raw: "Xây điểm trường 090\u2014123\u20144567", expected: "Xây điểm trường" },
    { label: "slash separated mobile", raw: "Xây điểm trường 090/123/4567", expected: "Xây điểm trường" },
    { label: "underscore separated mobile", raw: "Xây điểm trường 090_123_4567", expected: "Xây điểm trường" },
    { label: "middot separated mobile", raw: "Xây điểm trường 090·123·4567", expected: "Xây điểm trường" },
    { label: "comma separated mobile", raw: "Xây điểm trường 090,123,4567", expected: "Xây điểm trường" },
    { label: "fullwidth digits mobile", raw: "Xây điểm trường ０９０１２３４５６７", expected: "Xây điểm trường" },
    { label: "math bold digits mobile", raw: "Xây điểm trường 𝟎𝟗𝟎𝟏𝟐𝟑𝟒𝟓𝟔𝟕", expected: "Xây điểm trường" },
    { label: "fullwidth bracket mobile", raw: "Xây điểm trường （090） 123 4567", expected: "Xây điểm trường" },
    { label: "fullwidth email", raw: "Xây điểm trường user＠gmail．com", expected: "Xây điểm trường" },
    { label: "Unicode IDN email", raw: "Xây điểm trường liên.hệ@bảnmây.vn", expected: "Xây điểm trường" },
    { label: "middle-bracketed CCCD", raw: "Xây điểm trường 0012 (0304) 5678", expected: "Xây điểm trường" },
    {
      label: "zero-width obfuscated mobile",
      raw: "Xây điểm trường 090\u200b123\u200c4567",
      expected: "Xây điểm trường",
    },
    {
      label: "soft-hyphen & BOM obfuscated CCCD",
      raw: "Xây điểm trường 0012\u00ad0304\ufeff5678",
      expected: "Xây điểm trường",
    },
    {
      label: "bidi-obfuscated bank account",
      raw: "Xây điểm trường \u202e19034567890123\u202c",
      expected: "Xây điểm trường",
    },
    { label: "email address", raw: "Xây điểm trường · lienhe@banmay.vn", expected: "Xây điểm trường" },
    { label: "angle-bracketed email", raw: "Xây điểm trường <org@example.vn>", expected: "Xây điểm trường" },
    { label: "CCCD 12-digit", raw: "Xây điểm trường CCCD 001203045678", expected: "Xây điểm trường" },
    { label: "bank account", raw: "Xây điểm trường STK 19034567890123", expected: "Xây điểm trường" },
    { label: "space-grouped 14-digit bank account with 1903 2026", raw: "Quỹ 1903 2026 1234 56", expected: "Quỹ" },
    {
      label: "grouped 20-digit bank account",
      raw: "Xây điểm trường 1903 4567 8901 2345 6789",
      expected: "Xây điểm trường",
    },
    { label: "raw URL", raw: "Xây điểm trường https://evil.example/a?token=secret", expected: "Xây điểm trường" },
    { label: "internal jargon", raw: "Xây điểm trường Tingee NAPAS DOSafe", expected: "Xây điểm trường" },
    { label: "pure PII title", raw: "0901234567", expected: "" },
  ])("scrubs accidental PII & obfuscation ($label) from campaignTitle across all 4 replies", ({ raw, expected }) => {
    expect(scrubFaqReplyCampaignTitle(raw)).toBe(expected)

    const kit = buildOrganizerFaqReplyKit({
      slug: "xay-truong-ban-may",
      campaignTitle: raw,
    })

    expect(kit).not.toBeNull()
    expect(kit?.campaignTitle).toBe(expected)
    for (const item of kit!.items) {
      expect(detectTextPiiKinds(item.reply)).toEqual([])
      expect(item.reply).not.toContain("[đã ẩn]")
      expect(item.reply).not.toContain("0901234567")
      expect(item.reply).not.toContain("123 4567")
      expect(item.reply).not.toContain("234 567")
      expect(item.reply).not.toContain("34567")
      expect(item.reply).not.toContain("3812 3456")
      expect(item.reply).not.toContain("001203045678")
      expect(item.reply).not.toContain("19034567890123")
      expect(item.reply).not.toContain("lienhe@banmay.vn")
      expect(item.reply).not.toContain("bảnmây.vn")
      expect(item.reply).not.toContain("gmail.com")
      expect(item.reply).not.toContain("org@example.vn")
      expect(item.reply).not.toContain("evil.example")
      for (const pattern of BANNED_JARGON_PATTERNS) {
        expect(item.reply).not.toMatch(pattern)
      }
    }
  })

  it("never reconstructs visible [đã ẩn] markers and scrubs PII BEFORE truncation near boundary or after long URLs", () => {
    const reconstructed = scrubFaqReplyCampaignTitle("Xây điểm trường [đã 0901234567 ẩn]")
    expect(reconstructed).not.toContain("0901234567")
    expect(reconstructed).not.toContain("[đã ẩn]")

    const longWithZeroWidthPhone =
      "Xây dựng điểm trường mầm non vùng cao cho các em nhỏ xã Bản Mây tỉnh Lào Cai năm học 2026 - 090\u200b123\u200b4567"
    const scrubbed = scrubFaqReplyCampaignTitle(longWithZeroWidthPhone)
    expect(scrubbed).not.toContain("090")
    expect(scrubbed).not.toContain("4567")
    expect(scrubbed).not.toContain("[đã")
    expect(detectTextPiiKinds(scrubbed)).toEqual([])

    const longUrlThenPhone = `Xây điểm trường ${"https://a.co/".padEnd(480, "x")} 0901234567`
    const scrubbedLongUrl = scrubFaqReplyCampaignTitle(longUrlThenPhone)
    expect(scrubbedLongUrl).toBe("Xây điểm trường")
    expect(scrubbedLongUrl).not.toContain("090")
    expect(detectTextPiiKinds(scrubbedLongUrl)).toEqual([])
  })

  it("scrubs bracketed mobile phones before currency sheltering without leaving cosmetic fragments, preserves ZWJ emoji, blocks ZWJ+emoji-split phones, and scrubs GV receipt codes (#1457)", () => {
    // Bracketed mobile before currency word "đồng hành" must NOT leave "(+84)".
    expect(scrubFaqReplyCampaignTitle("Quỹ (+84) 912345678 đồng hành")).toBe("Quỹ đồng hành")
    expect(scrubFaqReplyCampaignTitle("Quỹ (+84) 912345678 đồng hành cùng em")).toBe("Quỹ đồng hành cùng em")
    expect(scrubFaqReplyCampaignTitle("Quỹ (84) 912345678 đ")).not.toMatch(/\(84\)|912345678/)

    // Preserves legitimate ZWJ family/couple emoji via shared INVISIBLE_CHARS_RE
    // while failing closed on ZWJ + emoji wedged inside a phone number.
    expect(scrubFaqReplyCampaignTitle("Quỹ 👨‍👩‍👧 An Vui")).toBe("Quỹ 👨‍👩‍👧 An Vui")
    expect(scrubFaqReplyCampaignTitle("Quỹ 👩‍❤️‍👨 An Vui")).toBe("Quỹ 👩‍❤️‍👨 An Vui")
    const smuggled = scrubFaqReplyCampaignTitle("Quỹ 0912\u200d🌱345678")
    expect(smuggled).not.toContain("345678")
    expect(detectTextPiiKinds(smuggled)).toEqual([])

    // Scrubs GV… receipt codes & demo codes cleanly across title & rendered templates.
    expect(scrubFaqReplyCampaignTitle("Xây trường Bản Mây - GVA7K3M9P")).toBe("Xây trường Bản Mây")
    expect(scrubFaqReplyCampaignTitle("Xây trường Bản Mây (GV-DEMO-2026)")).toBe("Xây trường Bản Mây")
    const kit = buildOrganizerFaqReplyKit({
      slug: "xay-truong-ban-may",
      campaignTitle: "Xây trường Bản Mây (GVA7K3M9P) (+84) 912345678 đồng hành",
      status: "live",
    })
    expect(kit).not.toBeNull()
    expect(kit?.campaignTitle).toBe("Xây trường Bản Mây đồng hành")
    for (const item of kit!.items) {
      expect(item.reply).not.toContain("GVA7K3M9P")
      expect(item.reply).not.toContain("(+84)")
      expect(item.reply).not.toContain("912345678")
      expect(detectTextPiiKinds(item.reply)).toEqual([])
    }
  })
})
