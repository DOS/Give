import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"
import {
  buildStatementShareCaption,
  DOSSIER_SHARE_CAPTION_COPY_LABEL,
  DOSSIER_SHARE_CAPTION_TOAST_LABEL,
  STATEMENT_SHARE_CAPTION_CANONICAL_ORIGIN,
  STATEMENT_SHARE_CAPTION_COPY_LABEL,
  STATEMENT_SHARE_CAPTION_TOAST_LABEL,
  STATEMENT_SHARE_CAPTION_VERIFY_LINE,
} from "./statement-share-caption"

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
  /\b(?:supabase|vercel|payos|prisma|graphql)\b/i,
]

const TAX_CLAIM_PATTERNS: readonly RegExp[] = [
  /miễn thuế/i,
  /khấu trừ thuế/i,
  /giảm trừ thuế/i,
  /biên lai thuế/i,
  /chứng từ thuế/i,
  /hóa đơn thuế/i,
]

describe("statement-share-caption module boundaries (Give v110B, DOS/Give#1492)", () => {
  it("stays strictly client-safe with zero server-only, Node, Supabase, or AI SDK imports", () => {
    const source = readFileSync(resolve(__dirname, "./statement-share-caption.ts"), "utf8")
    expect(source).not.toMatch(
      /["']server-only["']|from\s+["']node:|from\s+["']@\/server\/|from\s+["']@\/lib\/supabase|from\s+["']ai["']/
    )
    expect(STATEMENT_SHARE_CAPTION_CANONICAL_ORIGIN).toBe("https://give.vn")
    expect(STATEMENT_SHARE_CAPTION_COPY_LABEL).toBe("Chép tóm tắt sao kê Zalo / FB")
    expect(STATEMENT_SHARE_CAPTION_TOAST_LABEL).toBe("tóm tắt sao kê gửi Zalo / Facebook")
    expect(DOSSIER_SHARE_CAPTION_COPY_LABEL).toBe("Chép tóm tắt hồ sơ NĐ 93")
    expect(DOSSIER_SHARE_CAPTION_TOAST_LABEL).toBe("tóm tắt hồ sơ NĐ 93 gửi Zalo / Facebook")
    expect(STATEMENT_SHARE_CAPTION_VERIFY_LINE).toBe("Kiểm tra độ tin cậy tại give.vn/kiem-tra")
  })
})

describe("buildStatementShareCaption (Give v110B, DOS/Give#1492)", () => {
  it("formats VND statement summary with exact BigInt totals, 100% explained when fully explained, canonical /sao-ke URL, and /kiem-tra loop", () => {
    const caption = buildStatementShareCaption({
      title: "Xây trường Bản Mây",
      slug: "xay-truong-ban-may",
      variant: "statement",
      asset: "VND",
      paidVnd: 120_000_000n,
      disbursedVnd: 80_000_000n,
      refundedVnd: 2_000_000n,
      remainingVnd: 38_000_000n,
      unexplainedOutCount: 0,
      unexplainedOutVnd: 0n,
      explainedPercent: 100,
      origin: "https://give.vn",
    })

    expect(caption).not.toBeNull()
    const lines = caption!.split("\n")
    expect(lines).toHaveLength(4)
    expect(lines[0]).toBe('Sao kê công khai: "Xây trường Bản Mây" trên Give')
    expect(lines[1]).toBe(
      "Đã nhận: 120.000.000 ₫ · Đã chi: 80.000.000 ₫ · Đã hoàn: 2.000.000 ₫ · Còn lại: 38.000.000 ₫ · Giải trình chi: 100%"
    )
    expect(lines[2]).toContain("0% phí nền tảng · Give không giữ tiền")
    expect(lines[2]).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(lines[3]).toBe(STATEMENT_SHARE_CAPTION_VERIFY_LINE)

    expect(caption).not.toContain("\u00a0")
    expect(caption).not.toContain("Lưu ý:")
    expect(detectTextPiiKinds(caption!)).toEqual([])
    expect(containsGvCode(caption!)).toBe(false)
    for (const pattern of [...BANNED_JARGON_PATTERNS, ...TAX_CLAIM_PATTERNS]) {
      expect(caption).not.toMatch(pattern)
    }
  })

  it("supports exact BigInt VND amounts above Number.MAX_SAFE_INTEGER via bigint and canonical digit strings", () => {
    const caption = buildStatementShareCaption({
      title: "Quỹ cứu trợ quy mô lớn",
      slug: "quy-cuu-tro-lon",
      variant: "statement",
      asset: "VND",
      paidVnd: "9007199254740993",
      disbursedVnd: 9_007_199_254_740_991n,
      refundedVnd: 0n,
      remainingVnd: 2n,
      unexplainedOutCount: 0,
      unexplainedOutVnd: 0n,
      explainedPercent: 100,
    })

    expect(caption).not.toBeNull()
    expect(caption).toContain("Đã nhận: 9.007.199.254.740.993 ₫")
    expect(caption).toContain("Đã chi: 9.007.199.254.740.991 ₫")
    expect(caption).toContain("Còn lại: 2 ₫")
    expect(caption).not.toContain("Đã hoàn:")
    expect(detectTextPiiKinds(caption!)).toEqual([])
    expect(containsGvCode(caption!)).toBe(false)
  })

  it("caps explained % at <= 99% and appends a neutral unexplained-outflow caveat whenever unexplainedOutCount > 0 or unexplainedOutVnd > 0n", () => {
    // Even if caller passes explainedPercent: 100, cap strictly to 99%.
    const withCountAndAmount = buildStatementShareCaption({
      title: "Xây cầu vùng cao",
      slug: "xay-cau-vung-cao",
      variant: "statement",
      asset: "VND",
      paidVnd: 100_000_000n,
      disbursedVnd: 100_000_000n,
      refundedVnd: 0n,
      remainingVnd: 0n,
      unexplainedOutCount: 2,
      unexplainedOutVnd: 10_000n,
      explainedPercent: 100,
    })

    expect(withCountAndAmount).not.toBeNull()
    expect(withCountAndAmount).toContain("Giải trình chi: 99%")
    expect(withCountAndAmount).not.toContain("100%")
    expect(withCountAndAmount).toContain("Lưu ý: còn 2 khoản chi chưa giải trình (10.000 ₫).")

    // Only unexplainedOutCount > 0 (unexplainedOutVnd === 0n) still caps at 99% and appends caveat.
    const countOnly = buildStatementShareCaption({
      title: "Xây cầu vùng cao",
      slug: "xay-cau-vung-cao",
      variant: "statement",
      asset: "VND",
      paidVnd: 50_000_000n,
      disbursedVnd: 50_000_000n,
      remainingVnd: 0n,
      unexplainedOutCount: 1,
      unexplainedOutVnd: 0n,
      explainedPercent: 100,
    })
    expect(countOnly).toContain("Giải trình chi: 99%")
    expect(countOnly).not.toContain("100%")
    expect(countOnly).toContain("Lưu ý: còn 1 khoản chi chưa giải trình công khai.")

    // Only unexplainedOutVnd > 0n (unexplainedOutCount === 0) still caps at 99% and appends caveat.
    const amountOnly = buildStatementShareCaption({
      title: "Xây cầu vùng cao",
      slug: "xay-cau-vung-cao",
      variant: "statement",
      asset: "VND",
      paidVnd: 50_000_000n,
      disbursedVnd: 50_000_000n,
      remainingVnd: 0n,
      unexplainedOutCount: 0,
      unexplainedOutVnd: 1n,
    })
    expect(amountOnly).toContain("Giải trình chi: 99%")
    expect(amountOnly).not.toContain("100%")
    expect(amountOnly).toContain("Lưu ý: còn 1 ₫ tiền chi chưa giải trình công khai.")

    // Lower actual explained % (e.g. 71%) stays 71% and includes neutral caveat.
    const partial = buildStatementShareCaption({
      title: "Xây trường Bản Mây",
      slug: "xay-truong-ban-may",
      variant: "statement",
      asset: "VND",
      paidVnd: 2_500_000n,
      disbursedVnd: 700_000n,
      refundedVnd: 100_000n,
      remainingVnd: 1_700_000n,
      unexplainedOutCount: 1,
      unexplainedOutVnd: 200_000n,
    })
    expect(partial).toContain("Giải trình chi: 71%")
    expect(partial).toContain("Lưu ý: còn 1 khoản chi chưa giải trình (200.000 ₫).")

    // Caller-inflated explainedPercent never overrides actual BigInt ledger share (20% actual, never 99%).
    const inflatedCaller = buildStatementShareCaption({
      title: "Xây cầu vùng cao",
      slug: "xay-cau-vung-cao",
      variant: "statement",
      asset: "VND",
      paidVnd: 1_000_000n,
      disbursedVnd: 1_000_000n,
      unexplainedOutCount: 1,
      unexplainedOutVnd: 800_000n,
      explainedPercent: 100,
    })
    expect(inflatedCaller).toContain("Giải trình chi: 20%")
    expect(inflatedCaller).not.toContain("99%")
    expect(inflatedCaller).not.toContain("100%")

    // Fractional unexplainedOutCount (0.5 -> 1) and oversized/malformed unexplainedOutVnd fail closed (never claim 100%).
    const fractionalCount = buildStatementShareCaption({
      title: "Xây cầu vùng cao",
      slug: "xay-cau-vung-cao",
      variant: "statement",
      asset: "VND",
      paidVnd: 1_000_000n,
      disbursedVnd: 1_000_000n,
      unexplainedOutCount: 0.5,
      explainedPercent: 100,
    })
    expect(fractionalCount).toContain("Giải trình chi: 99%")
    expect(fractionalCount).not.toContain("100%")
    expect(fractionalCount).toContain("Lưu ý: còn 1 khoản chi chưa giải trình công khai.")

    const oversizedUnexplained = buildStatementShareCaption({
      title: "Xây cầu vùng cao",
      slug: "xay-cau-vung-cao",
      variant: "statement",
      asset: "VND",
      paidVnd: 1_000_000n,
      disbursedVnd: 1_000_000n,
      unexplainedOutVnd: 2_000_000_000_000_000_000n,
      explainedPercent: 100,
    })
    expect(oversizedUnexplained).toContain("Giải trình chi: 99%")
    expect(oversizedUnexplained).not.toContain("100%")
    expect(oversizedUnexplained).toContain(
      "Lưu ý: có khoản chi chưa giải trình cần đối chiếu trực tiếp trên sao kê công khai."
    )
    expect(oversizedUnexplained).toContain("Lưu ý đối chiếu:")
  })

  it("omits VND sum fabrication for non-VND assets, states the asset explicitly, and links to the live ledger", () => {
    const usdStatement = buildStatementShareCaption({
      title: "Học bổng quốc tế",
      slug: "hoc-bong-quoc-te",
      variant: "statement",
      asset: "usd",
      paidVnd: 5_000n,
      disbursedVnd: 2_000n,
      remainingVnd: 3_000n,
      unexplainedOutCount: 1,
      unexplainedOutVnd: 500n,
      explainedPercent: 75,
      origin: "https://beta.give.vn",
    })

    expect(usdStatement).not.toBeNull()
    expect(usdStatement).toContain("đơn vị USD (ngoài VND)")
    expect(usdStatement).not.toContain("₫")
    expect(usdStatement).not.toContain("5.000")
    expect(usdStatement).not.toContain("75%")
    expect(usdStatement).toContain("Lưu ý: còn 1 khoản chi chưa giải trình công khai.")
    expect(usdStatement).toContain("https://beta.give.vn/chien-dich/hoc-bong-quoc-te/sao-ke")
    expect(usdStatement).toContain(STATEMENT_SHARE_CAPTION_VERIFY_LINE)
    expect(detectTextPiiKinds(usdStatement!)).toEqual([])
    expect(containsGvCode(usdStatement!)).toBe(false)

    // Non-VND dossier links BOTH /bao-cao and live /sao-ke ledger.
    const usdcDossier = buildStatementShareCaption({
      title: "Học bổng quốc tế",
      slug: "hoc-bong-quoc-te",
      variant: "dossier",
      asset: "USDC",
      paidVnd: 5_000n,
      isInterim: true,
      isReconciled: true,
    })
    expect(usdcDossier).not.toBeNull()
    expect(usdcDossier).toContain("Hồ sơ minh bạch (đang cập nhật)")
    expect(usdcDossier).toContain("đơn vị USDC (ngoài VND)")
    expect(usdcDossier).not.toContain("₫")
    expect(usdcDossier).toContain("https://give.vn/chien-dich/hoc-bong-quoc-te/bao-cao")
    expect(usdcDossier).toContain("https://give.vn/chien-dich/hoc-bong-quoc-te/sao-ke")
    expect(usdcDossier).toContain(STATEMENT_SHARE_CAPTION_VERIFY_LINE)

    // Unsafe / PII / glued-prefix / GV / vendor-jargon non-VND assets fall back to neutral "đơn vị ngoài VND".
    for (const dirtyAsset of [
      "0912345678",
      "U0912345678",
      "A19034567890",
      "GVABCDEFG",
      "XGVABCDEFG",
      "Tingee",
      "TINGEE2",
      "DOSCLAW",
      "GEMINI25",
      "USD<script>",
    ]) {
      const sanitized = buildStatementShareCaption({
        title: "Học bổng quốc tế",
        slug: "hoc-bong-quoc-te",
        variant: "statement",
        asset: dirtyAsset,
        paidVnd: 100_000n,
      })
      expect(sanitized, dirtyAsset).not.toBeNull()
      expect(sanitized, dirtyAsset).toContain("đơn vị ngoài VND")
      expect(sanitized, dirtyAsset).not.toContain(dirtyAsset)
      expect(sanitized, dirtyAsset).not.toContain("₫")
      expect(detectTextPiiKinds(sanitized!), dirtyAsset).toEqual([])
      expect(containsGvCode(sanitized!), dirtyAsset).toBe(false)
    }
  })

  it("distinguishes interim vs final Decree-93 dossiers on /bao-cao and appends a reconciliation caveat when !isReconciled", () => {
    const finalDossier = buildStatementShareCaption({
      title: "Xây trường Bản Mây",
      slug: "xay-truong-ban-may",
      variant: "dossier",
      asset: "VND",
      paidVnd: 120_000_000n,
      disbursedVnd: 80_000_000n,
      refundedVnd: 2_000_000n,
      remainingVnd: 38_000_000n,
      unexplainedOutCount: 0,
      unexplainedOutVnd: 0n,
      explainedPercent: 100,
      isInterim: false,
      isReconciled: true,
    })

    expect(finalDossier).not.toBeNull()
    expect(finalDossier!.split("\n")[0]).toBe('Hồ sơ quyết toán (NĐ 93): "Xây trường Bản Mây" trên Give')
    expect(finalDossier).not.toContain("Hồ sơ minh bạch (đang cập nhật)")
    expect(finalDossier).not.toContain("Lưu ý đối chiếu")
    expect(finalDossier).toContain("https://give.vn/chien-dich/xay-truong-ban-may/bao-cao")
    expect(finalDossier).toContain(STATEMENT_SHARE_CAPTION_VERIFY_LINE)

    const interimUnreconciled = buildStatementShareCaption({
      title: "Xây trường Bản Mây",
      slug: "xay-truong-ban-may",
      variant: "dossier",
      asset: "VND",
      paidVnd: 120_000_000n,
      disbursedVnd: 130_000_000n,
      refundedVnd: 0n,
      remainingVnd: 0n,
      unexplainedOutCount: 3,
      unexplainedOutVnd: 5_000_000n,
      explainedPercent: 96,
      isInterim: true,
      isReconciled: false,
    })

    expect(interimUnreconciled).not.toBeNull()
    expect(interimUnreconciled!.split("\n")[0]).toBe(
      'Hồ sơ minh bạch (đang cập nhật) (NĐ 93): "Xây trường Bản Mây" trên Give'
    )
    expect(interimUnreconciled).toContain("Giải trình chi: 96%")
    expect(interimUnreconciled).toContain("Lưu ý: còn 3 khoản chi chưa giải trình (5.000.000 ₫).")
    expect(interimUnreconciled).toContain(
      "Lưu ý đối chiếu: số liệu tổng hợp thu chi hiện cần đối chiếu bổ sung trên sao kê gốc."
    )
    expect(interimUnreconciled).toContain("https://give.vn/chien-dich/xay-truong-ban-may/bao-cao")
    expect(interimUnreconciled).toContain(STATEMENT_SHARE_CAPTION_VERIFY_LINE)
    expect(detectTextPiiKinds(interimUnreconciled!)).toEqual([])
    expect(containsGvCode(interimUnreconciled!)).toBe(false)
  })

  it("omits explained % when disbursedVnd === 0n and ignores malformed negative/float/NaN amounts", () => {
    const zeroDisbursed = buildStatementShareCaption({
      title: "Bữa cơm cho em",
      slug: "bua-com-cho-em",
      variant: "statement",
      asset: "VND",
      paidVnd: 10_000_000n,
      disbursedVnd: 0n,
      refundedVnd: 0n,
      remainingVnd: 10_000_000n,
      explainedPercent: 100,
    })
    expect(zeroDisbursed).not.toBeNull()
    expect(zeroDisbursed).toContain("Đã nhận: 10.000.000 ₫ · Đã chi: 0 ₫ · Còn lại: 10.000.000 ₫")
    expect(zeroDisbursed).not.toContain("Giải trình chi:")

    const malformed = buildStatementShareCaption({
      title: "Bữa cơm cho em",
      slug: "bua-com-cho-em",
      variant: "statement",
      asset: "VND",
      paidVnd: Number.NaN,
      disbursedVnd: -500,
      refundedVnd: 12.5,
      remainingVnd: "not-a-number",
      explainedPercent: 100,
    })
    expect(malformed).not.toBeNull()
    expect(malformed).not.toContain("₫")
    expect(malformed).not.toContain("Giải trình chi:")
    expect(malformed).toContain("Sao kê thu chi công khai từ tài khoản nhận, ẩn thông tin cá nhân theo NĐ 13.")
    expect(malformed).toContain("Lưu ý đối chiếu: số liệu tổng hợp thu chi hiện cần đối chiếu bổ sung trên sao kê gốc.")
  })

  it("never infers 100% explained when unexplainedOutVnd or unexplainedOutCount is omitted and flags malformed VND totals as unreconciled (DOS/Give#1502)", () => {
    const base = {
      title: "Xây trường Bản Mây",
      slug: "xay-truong-ban-may",
      variant: "statement" as const,
      asset: "VND",
      paidVnd: 10_000_000n,
      disbursedVnd: 5_000_000n,
      remainingVnd: 5_000_000n,
    }

    // Omitting both unexplained inputs must omit explained % rather than inferring 100%.
    const bothOmitted = buildStatementShareCaption(base)
    expect(bothOmitted).not.toBeNull()
    expect(bothOmitted).not.toContain("Giải trình chi:")
    expect(bothOmitted).not.toContain("100%")

    // Omitting either unexplained input (or passing null) also never infers explained %.
    for (const [label, partial] of [
      ["count-only", { unexplainedOutCount: 0 }],
      ["vnd-only", { unexplainedOutVnd: 0n }],
      ["both-null", { unexplainedOutCount: null, unexplainedOutVnd: null }],
      ["count-zero-vnd-null", { unexplainedOutCount: 0, unexplainedOutVnd: null }],
      ["count-null-vnd-zero", { unexplainedOutCount: null, unexplainedOutVnd: 0n }],
    ] as const) {
      const cap = buildStatementShareCaption({ ...base, ...partial })
      expect(cap, label).not.toBeNull()
      expect(cap, label).not.toContain("Giải trình chi:")
    }

    // Explicitly providing both unexplainedOutCount: 0 and unexplainedOutVnd: 0n allows computed 100%.
    const bothExplicitZero = buildStatementShareCaption({
      ...base,
      unexplainedOutCount: 0,
      unexplainedOutVnd: 0n,
    })
    expect(bothExplicitZero).toContain("Giải trình chi: 100%")

    // Malformed unexplainedOutVnd with omitted explainedPercent must omit explained % and warn.
    const malformedUnexplainedNoPct = buildStatementShareCaption({
      ...base,
      unexplainedOutCount: 0,
      unexplainedOutVnd: -1,
    })
    expect(malformedUnexplainedNoPct).not.toContain("Giải trình chi:")
    expect(malformedUnexplainedNoPct).toContain("Lưu ý đối chiếu:")

    // Every malformed non-nullish VND total propagates into isReconciled = false.
    const reconciliationCaveat = "Lưu ý đối chiếu: số liệu tổng hợp thu chi hiện cần đối chiếu bổ sung trên sao kê gốc."
    for (const [field, badValue] of [
      ["paidVnd", Number.NaN],
      ["disbursedVnd", -500],
      ["refundedVnd", 12.5],
      ["remainingVnd", "not-a-number"],
      ["paidVnd", 2_000_000_000_000_000_000n],
    ] as const) {
      const cap = buildStatementShareCaption({
        ...base,
        unexplainedOutCount: 0,
        unexplainedOutVnd: 0n,
        isReconciled: true,
        [field]: badValue,
      })
      expect(cap, `${field}=${String(badValue)}`).not.toBeNull()
      expect(cap, `${field}=${String(badValue)}`).toContain(reconciliationCaveat)
    }
  })

  it("accepts dated slugs across statement and dossier variants without false-positive URL drops (DOS/Give#1502)", () => {
    for (const slug of ["quyen-gop-05-09-2026-30-09-2026-ab1cd", "trao-qua-05-09-2026-10-suat-ab1cd"]) {
      for (const variant of ["statement", "dossier"] as const) {
        const cap = buildStatementShareCaption({
          title: "Quyên góp vùng cao - SĐT 0912345678",
          slug,
          variant,
          asset: "VND",
          paidVnd: 10_000_000n,
          disbursedVnd: 4_000_000n,
          remainingVnd: 6_000_000n,
          unexplainedOutCount: 0,
          unexplainedOutVnd: 0n,
          explainedPercent: 100,
          origin: "https://give.vn",
        })
        const expectedPath = variant === "dossier" ? `/chien-dich/${slug}/bao-cao` : `/chien-dich/${slug}/sao-ke`
        expect(cap, `${variant}:${slug}`).not.toBeNull()
        expect(cap, `${variant}:${slug}`).toContain(`https://give.vn${expectedPath}`)
        expect(cap, `${variant}:${slug}`).toContain('"Quyên góp vùng cao"')
        expect(cap, `${variant}:${slug}`).not.toContain("0912345678")

        const withoutValidatedUrls = cap!
          .replaceAll(`https://give.vn/chien-dich/${slug}/sao-ke`, "https://give.vn")
          .replaceAll(`https://give.vn/chien-dich/${slug}/bao-cao`, "https://give.vn")
        expect(detectTextPiiKinds(withoutValidatedUrls), `${variant}:${slug}`).toEqual([])
      }
    }
  })

  it("scrubs PII, GV codes, raw URLs, and vendor jargon from titles, sanitizes untrusted/preview origins, and fails closed on invalid/PII/GV slugs", () => {
    const scrubbed = buildStatementShareCaption({
      title:
        'Xây trường Bản Mây - SĐT 0912345678, donor@example.com, CCCD 001203045678, STK 19034567890123, GVABCDEFG, GV-DEMO-AB12, https://evil.example, T"in"gee NAPAS DOSafe',
      slug: "xay-truong-ban-may",
      variant: "statement",
      asset: "VND",
      paidVnd: 5_000_000n,
      disbursedVnd: 1_000_000n,
      remainingVnd: 4_000_000n,
      origin: "https://give-git-dev-metados.vercel.app",
    })

    expect(scrubbed).not.toBeNull()
    expect(scrubbed).toContain('Sao kê công khai: "Xây trường Bản Mây" trên Give')
    expect(scrubbed).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(scrubbed).not.toContain("vercel.app")
    expect(scrubbed).not.toContain("0912345678")
    expect(scrubbed).not.toContain("donor@example.com")
    expect(scrubbed).not.toContain("001203045678")
    expect(scrubbed).not.toContain("19034567890123")
    expect(scrubbed).not.toContain("GVABCDEFG")
    expect(scrubbed).not.toContain("GV-DEMO-AB12")
    expect(detectTextPiiKinds(scrubbed!)).toEqual([])
    expect(containsGvCode(scrubbed!)).toBe(false)
    for (const pattern of [...BANNED_JARGON_PATTERNS, ...TAX_CLAIM_PATTERNS]) {
      expect(scrubbed).not.toMatch(pattern)
    }

    // PII-only title falls back cleanly to generic wording without leaking any PII.
    const piiOnlyTitle = buildStatementShareCaption({
      title: "0912345678 donor@example.com GVABCDEFG",
      slug: "xay-truong-ban-may",
      variant: "dossier",
      isInterim: false,
      paidVnd: 1_000_000n,
    })
    expect(piiOnlyTitle).not.toBeNull()
    expect(piiOnlyTitle!.split("\n")[0]).toBe("Hồ sơ quyết toán (NĐ 93) chiến dịch trên Give")
    expect(detectTextPiiKinds(piiOnlyTitle!)).toEqual([])
    expect(containsGvCode(piiOnlyTitle!)).toBe(false)

    // Untrusted / PII / GV origins fall back strictly to https://give.vn.
    for (const badOrigin of [
      "http://give.vn",
      "https://evil.com",
      "https://0912345678.give.vn",
      "https://gvabcdefg.give.vn",
      "https://give-git-dev-metados.vercel.app",
    ]) {
      const cap = buildStatementShareCaption({
        title: "Xây cầu",
        slug: "xay-cau",
        variant: "statement",
        origin: badOrigin,
      })
      expect(cap, badOrigin).toContain("https://give.vn/chien-dich/xay-cau/sao-ke")
    }

    // Fail-closed (returns null) for blank title, bad variant, or malformed / PII / GV slugs.
    expect(buildStatementShareCaption({ title: "   ", slug: "xay-cau", variant: "statement" })).toBeNull()
    expect(
      buildStatementShareCaption({
        title: "Xây cầu",
        slug: "xay-cau",
        variant: "invalid" as unknown as "statement",
      })
    ).toBeNull()
    for (const badSlug of [
      "",
      "../admin",
      "Xay-Cau",
      "a".repeat(81),
      "ho-tro-0912345678",
      "ho-tro-001203045678",
      "ung-ho-19034567890123",
      "ung-ho-gvabcdefg",
      "gv-demo-ab12",
      "xay-cau-gv23456789",
    ]) {
      expect(buildStatementShareCaption({ title: "Xây cầu", slug: badSlug, variant: "statement" }), badSlug).toBeNull()
      expect(buildStatementShareCaption({ title: "Xây cầu", slug: badSlug, variant: "dossier" }), badSlug).toBeNull()
    }
  })
})
