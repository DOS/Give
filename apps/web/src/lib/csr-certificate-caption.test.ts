import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  buildCsrCertificateCaption,
  CSR_CERTIFICATE_CAPTION_CANONICAL_ORIGIN,
  CSR_CERTIFICATE_CAPTION_VERIFY_LINE,
  CSR_CERTIFICATE_LINKEDIN_COPY_LABEL,
  CSR_CERTIFICATE_SOCIAL_COPY_LABEL,
  scrubCsrCertificateCampaignTitle,
  scrubCsrCertificateEntityName,
  type CsrCertificateCaptionInput,
} from "./csr-certificate-caption"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

const BANNED_JARGON_PATTERNS: readonly RegExp[] = [
  /\bNAPAS\b/i,
  /\bBIN\s|\bBIN\b/,
  /DOSafe/i,
  /Tingee/i,
  /DOS\s*Claw/i,
  /\bAER\b/,
  /bốn mắt/i,
  /4 lớp/i,
  /gemini-/i,
  /Đăng nhập bằng DOS\.Me/i,
  /0%\s*giữ\s*(?:hộ\s*)?tiền/i,
]

const FORBIDDEN_1208_TAX_CLAIMS =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|96\/2015|thuế\s*TNDN|\bCIT\b|khấu trừ(?:\s+thuế)?|giảm\s*thuế|miễn\s*thuế|tiết kiệm\s*thuế|ưu\s*đãi\s*thuế/iu

function baseInput(overrides: Partial<CsrCertificateCaptionInput> = {}): CsrCertificateCaptionInput {
  return {
    campaignTitle: "Xây trường Bản Mây",
    slug: "xay-truong-ban-may",
    variant: "social",
    sponsorNames: ["Tập đoàn Mùa Xuân", "Công ty Cổ phần Ánh Dương"],
    organizerName: "Quỹ Bản Mây",
    organizerVerified: true,
    sharedRatioLabel: null,
    roundCount: 2,
    settledCount: 1,
    openAccruingCount: 0,
    scheduledCount: 0,
    awaitingTransferCount: 1,
    verifiedSettledVnd: 22_000_000n,
    pendingCommitmentVnd: 18_000_000n,
    totalCapVnd: 65_000_000n,
    origin: "https://give.vn",
    ...overrides,
  }
}

describe("buildCsrCertificateCaption (Give v112B, DOS/Give#1514)", () => {
  it("builds honest partially-settled Facebook/Zalo (social) and LinkedIn/ESG (linkedin) captions strictly separating reconciled inflows from pending commitments", () => {
    const social = buildCsrCertificateCaption(baseInput({ variant: "social" }))
    const linkedin = buildCsrCertificateCaption(baseInput({ variant: "linkedin" }))

    expect(social).not.toBeNull()
    expect(linkedin).not.toBeNull()

    for (const caption of [social!, linkedin!]) {
      expect(caption).toContain("Xây trường Bản Mây")
      expect(caption).toContain("Tập đoàn Mùa Xuân, Công ty Cổ phần Ánh Dương")
      expect(caption).toContain("Quỹ Bản Mây (Đã xác minh)")
      // Reconciled settled (22M) strictly separated from pending (18M), never summed into 40M
      expect(caption).toContain("22.000.000 ₫")
      expect(caption).toContain("1/2 đợt đã ghi sổ ngân hàng")
      expect(caption).toContain("18.000.000 ₫")
      expect(caption).toContain("1 đợt chờ chuyển khoản")
      expect(caption).toContain("65.000.000 ₫")
      expect(caption).not.toContain("40.000.000 ₫")
      // Canonical /doi-ung + /sao-ke links + verify line
      expect(caption).toContain("https://give.vn/chien-dich/xay-truong-ban-may/doi-ung")
      expect(caption).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
      expect(caption).toContain(CSR_CERTIFICATE_CAPTION_VERIFY_LINE)
      // #1208 factual note + zero tax claims + zero banned jargon + Decree 13 zero-PII
      expect(caption).toContain("không thay thế hóa đơn tài chính hay chứng từ thuế")
      expect(caption).toContain("Give không giữ tiền")
      expect(caption).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
      for (const pattern of BANNED_JARGON_PATTERNS) {
        expect(caption).not.toMatch(pattern)
      }
      expect(detectTextPiiKinds(caption)).toEqual([])
      expect(containsGvCode(caption)).toBe(false)
    }

    expect(linkedin).toContain("đối soát một phần")
    expect(linkedin).toContain("#CSR #ESG #ThienNguyenMinhBach #DoiUngCSR #GiveVN")
    expect(social).not.toContain("#CSR")
  })

  it("builds all-settled captions with shared ratio (e.g. 1:1) and omits pending commitment lines", () => {
    const input = baseInput({
      sponsorNames: ["Tập đoàn Mùa Xuân"],
      sharedRatioLabel: "1:1",
      roundCount: 1,
      settledCount: 1,
      openAccruingCount: 0,
      scheduledCount: 0,
      awaitingTransferCount: 0,
      verifiedSettledVnd: 22_000_000n,
      pendingCommitmentVnd: 0n,
      totalCapVnd: 25_000_000n,
    })

    const social = buildCsrCertificateCaption({ ...input, variant: "social" })!
    const linkedin = buildCsrCertificateCaption({ ...input, variant: "linkedin" })!

    expect(social).toContain('Chứng nhận Tác động Tài trợ Đối ứng 1:1: "Xây trường Bản Mây" trên Give')
    expect(social).toContain("22.000.000 ₫ (1/1 đợt đã ghi sổ ngân hàng)")
    expect(social).toContain("25.000.000 ₫")
    expect(social).not.toContain("Cam kết đối ứng tạm tính")

    expect(linkedin).toContain('Bản tin Tác động CSR (Tài trợ Đối ứng 1:1): "Xây trường Bản Mây"')
    expect(linkedin).toContain("22.000.000 ₫ (1/1 đợt đã ghi sổ ngân hàng)")
    expect(linkedin).not.toContain("Cam kết đối ứng tạm tính")
    expect(linkedin).not.toContain("tạm tính")
  })

  it("builds honest interim captions when settledCount === 0 without presenting commitments as reconciled bank inflows", () => {
    const input = baseInput({
      sponsorNames: ["Công ty Cổ phần Ánh Dương"],
      sharedRatioLabel: "2:1",
      roundCount: 2,
      settledCount: 0,
      openAccruingCount: 1,
      scheduledCount: 1,
      awaitingTransferCount: 0,
      verifiedSettledVnd: "0",
      pendingCommitmentVnd: "18000000",
      totalCapVnd: "40000000",
    })

    const social = buildCsrCertificateCaption({ ...input, variant: "social" })!
    const linkedin = buildCsrCertificateCaption({ ...input, variant: "linkedin" })!

    expect(social).toContain("Chứng nhận tạm tính Tài trợ Đối ứng 2:1")
    expect(social).toContain("Thực chuyển đã đối soát sao kê: 0 ₫ (chưa có đợt nào về tài khoản nhận).")
    expect(social).toContain("18.000.000 ₫ (1 đợt đang mở · 1 đợt sắp mở)")

    expect(linkedin).toContain("Cập nhật tạm tính Tác động CSR (Tài trợ Đối ứng 2:1)")
    expect(linkedin).toContain("Thực chuyển đã đối soát sao kê ngân hàng: 0 ₫ (chưa có đợt nào về tài khoản nhận).")
    expect(linkedin).toContain("18.000.000 ₫ (1 đợt đang mở · 1 đợt sắp mở)")
  })

  it("preserves exact BigInt precision above Number.MAX_SAFE_INTEGER and accepts decimal string amounts", () => {
    const hugeSettled = 12_345_678_901_234_567n
    const hugeCap = 20_000_000_000_000_000n

    const social = buildCsrCertificateCaption(
      baseInput({
        variant: "social",
        roundCount: 1,
        settledCount: 1,
        awaitingTransferCount: 0,
        verifiedSettledVnd: hugeSettled.toString(),
        pendingCommitmentVnd: "0",
        totalCapVnd: hugeCap,
      })
    )!

    expect(social).toContain("12.345.678.901.234.567 ₫")
    expect(social).toContain("20.000.000.000.000.000 ₫")
  })

  it("deduplicates sponsors case-insensitively and summarizes > 3 sponsors cleanly", () => {
    const caption = buildCsrCertificateCaption(
      baseInput({
        sponsorNames: [
          "Tập đoàn Mùa Xuân",
          "tập đoàn mùa xuân",
          "Công ty Ánh Dương",
          "Quỹ Xanh Việt",
          "Ngân hàng Cộng Đồng",
          "Tập đoàn Phương Nam",
        ],
      })
    )!

    expect(caption).toContain("Tập đoàn Mùa Xuân, Công ty Ánh Dương, Quỹ Xanh Việt và 2 đơn vị khác")
  })

  it("strips spoofed verification claims from sponsor & organizer names and only adds (Đã xác minh) from trusted organizerVerified", () => {
    const spoofed = buildCsrCertificateCaption(
      baseInput({
        sponsorNames: ["Công ty ABC (Đã xác minh)", "Quỹ XYZ (Ðã được xác thực)"],
        organizerName: "Nhóm Thiện Nguyện (Đã xác minh)",
        organizerVerified: false,
      })
    )!

    expect(spoofed).toContain("Công ty ABC, Quỹ XYZ")
    expect(spoofed).toContain("Nhóm Thiện Nguyện")
    expect(spoofed).not.toMatch(/Đã xác minh|xác thực/i)
    expect(scrubCsrCertificateEntityName("Quỹ A (Đã xác minh)")).toBe("Quỹ A")
  })

  it("enforces strict Decree 13 zero-PII, strips maskDecree13Text placeholders, GV codes, URLs, and vendor jargon", () => {
    const leaky = buildCsrCertificateCaption(
      baseInput({
        campaignTitle:
          "Xây trường Bản Mây 0912345678 lienhe@example.com [đã ẩn email theo NĐ 13] ••••5678 GV7K2M9Q NAPAS Tingee https://evil.test",
        sponsorNames: ["Công ty Mùa Xuân STK 19036512345678 csr@muaxuan.vn DOSafe ••••1234"],
        organizerName: "Quỹ Bản Mây 0987.654.321 [đã ẩn email theo NĐ 13]",
        organizerVerified: true,
        sharedRatioLabel: "1:1 0912345678", // rejected by strict ratio regex
      })
    )!

    expect(leaky).toContain("Xây trường Bản Mây")
    expect(leaky).toContain("Công ty Mùa Xuân")
    expect(leaky).toContain("Quỹ Bản Mây (Đã xác minh)")
    expect(leaky).not.toMatch(/0912345678|0987\.654\.321|19036512345678|lienhe@example|csr@muaxuan|GV7K2M9Q/)
    expect(leaky).not.toContain("••••")
    expect(leaky).not.toContain("[đã ẩn")
    expect(leaky).not.toContain("evil.test")
    expect(leaky).not.toContain("1:1")
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(leaky).not.toMatch(pattern)
    }
    expect(detectTextPiiKinds(leaky)).toEqual([])
    expect(containsGvCode(leaky)).toBe(false)
    expect(scrubCsrCertificateCampaignTitle("Chiến dịch Email: [đã ẩn email theo NĐ 13] Hotline •••• 678")).toBe(
      "Chiến dịch"
    )
    expect(scrubCsrCertificateEntityName("Công ty Mùa Xuân STK ••••5678")).toBe("Công ty Mùa Xuân")
    expect(scrubCsrCertificateEntityName("Quỹ Bản Mây [đã ẩn SĐT theo NĐ 13]")).toBe("Quỹ Bản Mây")

    // Pre-masked leading-digit tokens (e.g. 0792****1234, 09****678, 0012••••5678,
    // spaced 0792 ****1234, 2-digit tails ••••12, and 5-6-digit tails 0912 **** 67890)
    // must strip whole without leaving dangling prefix or tail digits (Give v113A / v114A).
    expect(scrubCsrCertificateCampaignTitle("Xây trường Bản Mây 0792****1234")).toBe("Xây trường Bản Mây")
    expect(scrubCsrCertificateCampaignTitle("Xây trường Bản Mây 0792 ****1234")).toBe("Xây trường Bản Mây")
    expect(scrubCsrCertificateCampaignTitle("Xây trường Bản Mây 0912 **** 67890")).toBe("Xây trường Bản Mây")
    expect(scrubCsrCertificateCampaignTitle("Xây trường Bản Mây 0912 - **** - 67890")).toBe("Xây trường Bản Mây")
    expect(scrubCsrCertificateCampaignTitle("Xây trường Bản Mây 0912.****.12")).toBe("Xây trường Bản Mây")
    expect(scrubCsrCertificateCampaignTitle("Xây trường Bản Mây 0912–••••–123456")).toBe("Xây trường Bản Mây")
    expect(scrubCsrCertificateCampaignTitle("Xây trường Bản Mây ••••12")).toBe("Xây trường Bản Mây")
    expect(scrubCsrCertificateCampaignTitle("Xây trường 09****678 năm 2026")).toBe("Xây trường năm 2026")
    expect(scrubCsrCertificateEntityName("Công ty Mùa Xuân CCCD: 0792****1234")).toBe("Công ty Mùa Xuân")
    expect(scrubCsrCertificateEntityName("Công ty Mùa Xuân CCCD: 0792 **** 12")).toBe("Công ty Mùa Xuân")
    expect(scrubCsrCertificateEntityName("Quỹ Bản Mây 0012••••5678")).toBe("Quỹ Bản Mây")
    expect(scrubCsrCertificateEntityName("Quỹ Bản Mây STK 0792 **** 123456")).toBe("Quỹ Bản Mây")

    const preMaskedCaption = buildCsrCertificateCaption(
      baseInput({
        campaignTitle: "Xây trường Bản Mây 0792 ****1234",
        sponsorNames: ["Tập đoàn Mùa Xuân CCCD: 0792 **** 12"],
        organizerName: "Quỹ Bản Mây 0912 **** 67890",
      })
    )!
    expect(preMaskedCaption).toContain('Chứng nhận Tác động Tài trợ Đối ứng: "Xây trường Bản Mây" trên Give')
    expect(preMaskedCaption).toContain("Doanh nghiệp đồng hành: Tập đoàn Mùa Xuân")
    expect(preMaskedCaption).toContain("Đơn vị tổ chức: Quỹ Bản Mây (Đã xác minh)")
    expect(preMaskedCaption).not.toContain("0792")
    expect(preMaskedCaption).not.toContain("0912")
    expect(preMaskedCaption).not.toContain("67890")
    expect(preMaskedCaption).not.toContain("****")
    expect(detectTextPiiKinds(preMaskedCaption)).toEqual([])
  })

  it("handles zero-amount settled/pending rounds and falls back to neutral breakdown on invalid or oversized optional breakdown counts", () => {
    const zeroSettled = buildCsrCertificateCaption(
      baseInput({
        variant: "social",
        roundCount: 1,
        settledCount: 1,
        awaitingTransferCount: 0,
        verifiedSettledVnd: 0n,
        pendingCommitmentVnd: 0n,
        totalCapVnd: 20_000_000n,
      })
    )!
    expect(zeroSettled).toContain("0 ₫ (1/1 đợt đã hoàn tất đối soát, không phát sinh thực chuyển)")
    expect(zeroSettled).not.toContain("đã ghi sổ ngân hàng")

    const zeroSettledLinkedin = buildCsrCertificateCaption(
      baseInput({
        variant: "linkedin",
        roundCount: 1,
        settledCount: 1,
        awaitingTransferCount: 0,
        verifiedSettledVnd: 0n,
        pendingCommitmentVnd: 0n,
        totalCapVnd: 20_000_000n,
      })
    )!
    expect(zeroSettledLinkedin).toContain("0 ₫ (1/1 đợt đã hoàn tất đối soát, không phát sinh thực chuyển)")
    expect(zeroSettledLinkedin).not.toContain("đã ghi sổ ngân hàng")

    // Zero pending commitment on scheduled future round + oversized/negative optional breakdown counts
    const oversizedBreakdown = buildCsrCertificateCaption(
      baseInput({
        variant: "social",
        roundCount: 2,
        settledCount: 0,
        openAccruingCount: 5, // exceeds pendingCount=2; must NOT be clamped to "2 đợt đang mở"
        scheduledCount: 0,
        awaitingTransferCount: 0,
        verifiedSettledVnd: 0n,
        pendingCommitmentVnd: 0n,
        totalCapVnd: 50_000_000n,
      })
    )!
    expect(oversizedBreakdown).toContain("2 đợt đang mở hoặc chờ chuyển khoản")
    expect(oversizedBreakdown).not.toContain("2 đợt đang mở)")

    const negativeBreakdown = buildCsrCertificateCaption(
      baseInput({
        variant: "social",
        roundCount: 2,
        settledCount: 0,
        openAccruingCount: 1,
        scheduledCount: -1,
        awaitingTransferCount: 1,
        verifiedSettledVnd: 0n,
        pendingCommitmentVnd: 0n,
        totalCapVnd: 50_000_000n,
      })
    )!
    expect(negativeBreakdown).toContain("2 đợt đang mở hoặc chờ chuyển khoản")
  })

  it("handles benign dated slugs while failing closed on PII or GV-code slugs and sanitizing unsafe origins", () => {
    const dated = buildCsrCertificateCaption(
      baseInput({
        slug: "quyen-gop-05-09-2026-30-09-2026-ab1cd",
        origin: "https://beta.give.vn",
      })
    )
    expect(dated).not.toBeNull()
    expect(dated).toContain("https://beta.give.vn/chien-dich/quyen-gop-05-09-2026-30-09-2026-ab1cd/doi-ung")
    expect(dated).toContain("https://beta.give.vn/chien-dich/quyen-gop-05-09-2026-30-09-2026-ab1cd/sao-ke")

    // Unsafe origins fall back to canonical https://give.vn
    for (const badOrigin of [
      "http://give.vn",
      "https://evil.example.com",
      "https://give-preview.vercel.app",
      "https://0901234567.give.vn",
      "https://user:pass@give.vn",
    ]) {
      const cap = buildCsrCertificateCaption(baseInput({ origin: badOrigin }))!
      expect(cap).toContain(`${CSR_CERTIFICATE_CAPTION_CANONICAL_ORIGIN}/chien-dich/xay-truong-ban-may/doi-ung`)
      expect(cap).not.toContain("evil.example.com")
      expect(cap).not.toContain("vercel.app")
      expect(cap).not.toContain("0901234567")
    }

    // PII or GV-code slugs fail closed
    expect(buildCsrCertificateCaption(baseInput({ slug: "chien-dich-0912345678" }))).toBeNull()
    expect(buildCsrCertificateCaption(baseInput({ slug: "chien-dich-gv7k2m9q" }))).toBeNull()
    expect(buildCsrCertificateCaption(baseInput({ slug: "../etc/passwd" }))).toBeNull()
  })

  it("fails closed on blank titles, invalid variants, malformed/negative amounts, or contradictory money/round states", () => {
    expect(buildCsrCertificateCaption(baseInput({ campaignTitle: "   " }))).toBeNull()
    expect(
      buildCsrCertificateCaption(baseInput({ variant: "email" as unknown as CsrCertificateCaptionInput["variant"] }))
    ).toBeNull()
    expect(buildCsrCertificateCaption(baseInput({ roundCount: 0, settledCount: 0 }))).toBeNull()
    expect(buildCsrCertificateCaption(baseInput({ roundCount: 1, settledCount: 2 }))).toBeNull()
    expect(buildCsrCertificateCaption(baseInput({ settledCount: -1 }))).toBeNull()
    expect(buildCsrCertificateCaption(baseInput({ verifiedSettledVnd: -1n }))).toBeNull()
    expect(buildCsrCertificateCaption(baseInput({ pendingCommitmentVnd: "12.5" }))).toBeNull()
    expect(buildCsrCertificateCaption(baseInput({ totalCapVnd: Number.NaN }))).toBeNull()
    // Contradictory: 0 settled rounds CANNOT report positive reconciled settled VND
    expect(
      buildCsrCertificateCaption(baseInput({ roundCount: 2, settledCount: 0, verifiedSettledVnd: 1_000_000n }))
    ).toBeNull()
    // Contradictory: all rounds settled CANNOT report positive pending commitment VND
    expect(
      buildCsrCertificateCaption(baseInput({ roundCount: 2, settledCount: 2, pendingCommitmentVnd: 1_000_000n }))
    ).toBeNull()
  })

  it("exports plain-Vietnamese copy labels and stays strictly client-safe (zero server/supabase/node/ai/react imports)", () => {
    expect(CSR_CERTIFICATE_SOCIAL_COPY_LABEL).toBe("Chép bài đăng Facebook / Zalo")
    expect(CSR_CERTIFICATE_LINKEDIN_COPY_LABEL).toBe("Chép bản tin LinkedIn / ESG")

    const srcRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..")
    const entry = join(srcRoot, "lib", "csr-certificate-caption.ts")
    const serviceClient = join(srcRoot, "lib", "supabase.ts")
    const serverDir = join(srcRoot, "server") + sep
    const extensions = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]

    const visited = new Set<string>([entry])
    const queue = [entry]
    const offending: string[] = []

    const runtimeImportRe = /^\s*(?:import|export)\s+(type\s+)?[\w$*{},\s]*?from\s+["']([^"']+)["']/gm

    while (queue.length > 0) {
      const file = queue.shift()!
      const source = readFileSync(file, "utf8")
      for (const match of source.matchAll(runtimeImportRe)) {
        if (match[1]) continue // type-only
        const spec = match[2]!
        if (
          spec === "server-only" ||
          spec.startsWith("node:") ||
          spec === "ai" ||
          spec === "react" ||
          spec.startsWith("react-")
        ) {
          offending.push(`${relative(srcRoot, file)} -> ${spec}`)
          continue
        }
        let base: string | null = null
        if (spec.startsWith("@/")) base = join(srcRoot, spec.slice(2))
        else if (spec.startsWith(".")) base = resolve(dirname(file), spec)
        if (!base) continue
        const target = extensions.map((ext) => base + ext).find((p) => existsSync(p) && statSync(p).isFile())
        if (!target) continue
        if (target === serviceClient || target.startsWith(serverDir)) {
          offending.push(`${relative(srcRoot, file)} -> ${relative(srcRoot, target)}`)
        } else if (!visited.has(target)) {
          visited.add(target)
          queue.push(target)
        }
      }
    }

    expect(offending).toEqual([])

    const rawSource = readFileSync(entry, "utf8")
    const withoutComments = rawSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    for (const pattern of BANNED_JARGON_PATTERNS) {
      expect(withoutComments).not.toMatch(pattern)
    }
    expect(withoutComments).not.toMatch(FORBIDDEN_1208_TAX_CLAIMS)
  })
})
