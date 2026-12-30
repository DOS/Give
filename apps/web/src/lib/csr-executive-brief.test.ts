import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  buildCsrCorporateWebPageJsonLd,
  buildCsrExecutiveBrief,
  CSR_CORPORATE_DEFAULT_DESCRIPTION,
  CSR_CORPORATE_DEFAULT_TITLE,
  CSR_EXECUTIVE_BRIEF_CANONICAL_ORIGIN,
  CSR_EXECUTIVE_BRIEF_COPY_LABEL,
  CSR_EXECUTIVE_BRIEF_TOAST_LABEL,
  sanitizeCsrExecutiveBriefOrigin,
} from "./csr-executive-brief"
import { containsGvCode } from "./give-share-origin"
import { detectTextPiiKinds } from "./pii-guard"

const BANNED_JARGON =
  /\b(?:NAPAS|BIN|DOSafe|Tingee|DOS\s*Claw|AER|PayOS|Supabase|Vercel|RAM)\b|bốn mắt|4 lớp|gemini-|Đăng nhập bằng DOS\.Me|0%\s*giữ\s*(?:hộ\s*)?tiền|zero-custody|append-only|all-or-nothing/i

const FORBIDDEN_TAX_CLAIMS =
  /\b20\s*%|TT\s*96(?:\/2015)?|Thông tư\s*96|thuế\s*TNDN|\bCIT\b|khấu\s*trừ\s*thuế|giảm\s*thuế|miễn\s*thuế|ưu\s*đãi\s*thuế/i

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url))

describe("csr-executive-brief client boundary & plain-language invariants (Give v112C, DOS/Give#1515)", () => {
  it("contains zero server-only, Node, Supabase, or AI SDK runtime imports", () => {
    const source = readFileSync(join(CURRENT_DIR, "csr-executive-brief.ts"), "utf8")
    const imports = [
      ...source.matchAll(/^\s*(?:import|export)\s+(?!type\b)[\w$*{},\s]*?from\s+["']([^"']+)["']/gm),
    ].map((m) => m[1])
    const bareImports = [...source.matchAll(/^\s*import\s+["']([^"']+)["']/gm)].map((m) => m[1])
    const allImports = [...imports, ...bareImports]

    expect(allImports.length).toBeGreaterThan(0)
    for (const specifier of allImports) {
      expect(specifier).not.toBe("server-only")
      expect(specifier).not.toBe("ai")
      expect(specifier.startsWith("node:")).toBe(false)
      expect(specifier).not.toContain("/server/")
      expect(specifier).not.toContain("supabase")
    }
  })

  it("contains zero banned jargon or forbidden tax claims anywhere in source string literals", () => {
    const source = readFileSync(join(CURRENT_DIR, "csr-executive-brief.ts"), "utf8")
    const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
    const literals = [...withoutComments.matchAll(/(?:"([^"\\]*(?:\\.[^"\\]*)*)"|`([^`\\]*(?:\\.[^`\\]*)*)`)/g)].map(
      (m) => m[1] ?? m[2] ?? ""
    )
    expect(literals.length).toBeGreaterThan(0)
    for (const text of literals) {
      expect(text).not.toMatch(BANNED_JARGON)
      expect(text).not.toMatch(FORBIDDEN_TAX_CLAIMS)
    }
  })

  it("exports exact plain-Vietnamese button and toast labels", () => {
    expect(CSR_EXECUTIVE_BRIEF_COPY_LABEL).toBe("Chép tóm tắt gửi Ban Lãnh đạo / CSR")
    expect(CSR_EXECUTIVE_BRIEF_TOAST_LABEL).toBe("tóm tắt gửi Ban Lãnh đạo / CSR")
    expect(CSR_EXECUTIVE_BRIEF_COPY_LABEL).not.toMatch(BANNED_JARGON)
    expect(CSR_EXECUTIVE_BRIEF_TOAST_LABEL).not.toMatch(BANNED_JARGON)
  })
})

describe("sanitizeCsrExecutiveBriefOrigin (Give v112C, DOS/Give#1515)", () => {
  it("accepts canonical https://give.vn, canonicalizes https://www.give.vn, and permits clean https://*.give.vn hosts", () => {
    expect(sanitizeCsrExecutiveBriefOrigin()).toBe(CSR_EXECUTIVE_BRIEF_CANONICAL_ORIGIN)
    expect(sanitizeCsrExecutiveBriefOrigin(null)).toBe(CSR_EXECUTIVE_BRIEF_CANONICAL_ORIGIN)
    expect(sanitizeCsrExecutiveBriefOrigin("")).toBe(CSR_EXECUTIVE_BRIEF_CANONICAL_ORIGIN)
    expect(sanitizeCsrExecutiveBriefOrigin("   ")).toBe(CSR_EXECUTIVE_BRIEF_CANONICAL_ORIGIN)
    expect(sanitizeCsrExecutiveBriefOrigin("https://give.vn")).toBe("https://give.vn")
    expect(sanitizeCsrExecutiveBriefOrigin("https://give.vn/doanh-nghiep?ref=1#top")).toBe("https://give.vn")
    expect(sanitizeCsrExecutiveBriefOrigin("https://WWW.GIVE.VN/")).toBe("https://give.vn")
    expect(sanitizeCsrExecutiveBriefOrigin("https://beta.give.vn")).toBe("https://beta.give.vn")
  })

  it("rejects HTTP, credentials, custom ports, localhost, Vercel previews, third-party hosts, numeric PII subdomains, and GV code subdomains", () => {
    const rejectedOrigins = [
      "http://give.vn",
      "http://beta.give.vn",
      "http://localhost:3000",
      "https://localhost:3000",
      "https://give.vn:8443",
      "https://user:pass@give.vn",
      "https://give-git-dev-metados.vercel.app",
      "https://evil.com",
      "https://give.vn.evil.com",
      "javascript:alert(1)",
      "https://0901234567.give.vn",
      "https://090.123.4567.give.vn",
      "https://gva7k3m9p.give.vn",
      "https://gv-demo-ab12.give.vn",
    ]

    for (const candidate of rejectedOrigins) {
      expect(sanitizeCsrExecutiveBriefOrigin(candidate), candidate).toBe(CSR_EXECUTIVE_BRIEF_CANONICAL_ORIGIN)
    }
  })
})

describe("buildCsrExecutiveBrief (Give v112C, DOS/Give#1515)", () => {
  it("builds a crisp 6-line evergreen brief when showcase is empty/null with zero fabricated metrics, strict #1208 neutrality, zero PII, and zero jargon", () => {
    const brief = buildCsrExecutiveBrief()
    const lines = brief.split("\n")

    expect(lines).toHaveLength(6)
    expect(brief).toContain("Ban Lãnh đạo")
    expect(brief).toContain("0% phí nền tảng")
    expect(brief).toContain("không giữ tiền trung gian")
    expect(brief).toContain("gói phần mềm hỗ trợ vận hành CSR nếu dùng được tính riêng, tách khỏi tiền từ thiện")
    expect(brief).toContain("Đối soát sao kê ngân hàng công khai")
    expect(brief).toContain("Nghị định 93/2021")
    expect(brief).toContain("5–7 ngày làm việc")
    expect(brief).toContain("https://give.vn/doanh-nghiep")
    expect(brief).toContain("https://give.vn/de-xuat-csr")
    expect(brief).toContain("bộ phận kế toán hoặc đơn vị tư vấn thuế của doanh nghiệp")
    expect(brief).toContain("không kèm dữ liệu cá nhân")
    expect(brief).not.toContain("0 ₫")
    expect(brief).not.toContain("\u2014")
    expect(brief).not.toMatch(/[<>](?=\w)/)

    expect(detectTextPiiKinds(brief)).toEqual([])
    expect(containsGvCode(brief)).toBe(false)
    expect(brief).not.toMatch(BANNED_JARGON)
    expect(brief).not.toMatch(FORBIDDEN_TAX_CLAIMS)
  })

  it("embeds live public CSR showcase aggregates cleanly when matched campaigns exist", () => {
    const brief = buildCsrExecutiveBrief({
      origin: "https://beta.give.vn",
      stats: {
        matchedCampaignCount: 2,
        activeCampaignCount: 1,
        distinctSponsorCount: 2,
        totalMatchCapVnd: 90_000_000,
        totalVerifiedMatchedVnd: 35_000_000,
        isTruncated: false,
      },
    })
    const lines = brief.split("\n")

    expect(lines).toHaveLength(6)
    expect(lines[3]).toContain("Sổ cái CSR công khai:")
    expect(lines[3]).toContain("2 chiến dịch đối ứng 1:1")
    expect(lines[3]).toContain("1 đang mở")
    expect(lines[3]).toContain("2 doanh nghiệp đồng hành")
    expect(lines[3]).toContain("90.000.000 ₫")
    expect(lines[3]).toContain("35.000.000 ₫")
    expect(lines[4]).toContain("https://beta.give.vn/doanh-nghiep")
    expect(lines[4]).toContain("https://beta.give.vn/de-xuat-csr")

    expect(detectTextPiiKinds(brief)).toEqual([])
    expect(containsGvCode(brief)).toBe(false)
    expect(brief).not.toMatch(BANNED_JARGON)
    expect(brief).not.toMatch(FORBIDDEN_TAX_CLAIMS)
  })

  it("discloses scan cap truthfully when isTruncated is true and omits zero/malformed counters cleanly", () => {
    const brief = buildCsrExecutiveBrief({
      stats: {
        matchedCampaignCount: 6,
        activeCampaignCount: 0,
        distinctSponsorCount: 5,
        totalMatchCapVnd: "300000000",
        totalVerifiedMatchedVnd: 0,
        isTruncated: true,
        scanLimit: 24,
      },
    })
    const lines = brief.split("\n")

    expect(lines).toHaveLength(6)
    expect(lines[3]).toContain("24 chiến dịch mới nhất")
    expect(lines[3]).toContain("6 chiến dịch đối ứng 1:1")
    expect(lines[3]).toContain("5 doanh nghiệp đồng hành")
    expect(lines[3]).toContain("300.000.000 ₫")
    expect(lines[3]).not.toContain("0 đang mở")
    expect(lines[3]).not.toContain("đã đối soát sao kê")
    expect(lines[3]).not.toMatch(/(?<![\d.])0 ₫/)
    expect(detectTextPiiKinds(brief)).toEqual([])
    expect(brief).not.toMatch(FORBIDDEN_TAX_CLAIMS)
  })

  it("falls back to evergreen copy when matchedCampaignCount is 0 or malformed and rejects unsafe origins", () => {
    const zeroStatsBrief = buildCsrExecutiveBrief({
      origin: "https://0901234567.give.vn",
      stats: {
        matchedCampaignCount: 0,
        activeCampaignCount: 0,
        distinctSponsorCount: 0,
        totalMatchCapVnd: 0,
        totalVerifiedMatchedVnd: 0,
      },
    })
    expect(zeroStatsBrief.split("\n")).toHaveLength(6)
    expect(zeroStatsBrief).toContain("5–7 ngày làm việc")
    expect(zeroStatsBrief).not.toContain("0901234567")
    expect(zeroStatsBrief).toContain("https://give.vn/doanh-nghiep")
    expect(zeroStatsBrief).toContain("https://give.vn/de-xuat-csr")
    expect(detectTextPiiKinds(zeroStatsBrief)).toEqual([])

    const nanStatsBrief = buildCsrExecutiveBrief({
      stats: {
        matchedCampaignCount: Number.NaN,
        totalMatchCapVnd: -100,
      },
    })
    expect(nanStatsBrief).toContain("5–7 ngày làm việc")
    expect(detectTextPiiKinds(nanStatsBrief)).toEqual([])

    const fractionalStatsBrief = buildCsrExecutiveBrief({
      stats: {
        matchedCampaignCount: 0.5,
        distinctSponsorCount: 0.5,
        isTruncated: true,
        scanLimit: 0.5,
      },
    })
    expect(fractionalStatsBrief).toContain("5–7 ngày làm việc")
    expect(fractionalStatsBrief).not.toContain("0 chiến dịch")
    expect(detectTextPiiKinds(fractionalStatsBrief)).toEqual([])
  })
})

describe("buildCsrCorporateWebPageJsonLd (Give v112C, DOS/Give#1515)", () => {
  it("builds valid WebPage + Service Schema.org JSON-LD with canonical https://give.vn URLs, zero PII, zero jargon, and #1208 neutrality", () => {
    const jsonLd = buildCsrCorporateWebPageJsonLd({ origin: "https://www.give.vn/" })

    expect(jsonLd["@context"]).toBe("https://schema.org")
    expect(jsonLd["@type"]).toBe("WebPage")
    expect(jsonLd["@id"]).toBe("https://give.vn/doanh-nghiep#webpage")
    expect(jsonLd.url).toBe("https://give.vn/doanh-nghiep")
    expect(jsonLd.name).toBe(CSR_CORPORATE_DEFAULT_TITLE)
    expect(jsonLd.description).toBe(CSR_CORPORATE_DEFAULT_DESCRIPTION)
    expect(jsonLd.inLanguage).toBe("vi")
    expect(jsonLd.image).toBe("https://give.vn/doanh-nghiep/opengraph-image")
    expect(jsonLd.mainEntity["@type"]).toBe("Service")
    expect(jsonLd.mainEntity["@id"]).toBe("https://give.vn/doanh-nghiep#service")
    expect(jsonLd.mainEntity.url).toBe("https://give.vn/doanh-nghiep")
    expect(jsonLd.mainEntity.provider).toEqual({
      "@type": "Organization",
      name: "Give",
      url: "https://give.vn",
    })
    expect(jsonLd.mainEntity.areaServed).toEqual({ "@type": "Country", name: "Vietnam" })

    const serialized = JSON.stringify(jsonLd)
    expect(detectTextPiiKinds(serialized)).toEqual([])
    expect(containsGvCode(serialized)).toBe(false)
    expect(serialized).not.toMatch(BANNED_JARGON)
    expect(serialized).not.toMatch(FORBIDDEN_TAX_CLAIMS)
  })

  it("fails closed to safe defaults if custom name/description contains PII or GV codes, and rejects unsafe origins", () => {
    const jsonLd = buildCsrCorporateWebPageJsonLd({
      origin: "https://evil.com",
      name: "Liên hệ 0901234567 hoặc csr@evil.com",
      description: "Mã đối chiếu GVA7K3M9P cho doanh nghiệp",
    })

    expect(jsonLd.url).toBe("https://give.vn/doanh-nghiep")
    expect(jsonLd.name).toBe(CSR_CORPORATE_DEFAULT_TITLE)
    expect(jsonLd.description).toBe(CSR_CORPORATE_DEFAULT_DESCRIPTION)
    const serialized = JSON.stringify(jsonLd)
    expect(serialized).not.toContain("0901234567")
    expect(serialized).not.toContain("csr@evil.com")
    expect(serialized).not.toContain("GVA7K3M9P")
    expect(detectTextPiiKinds(serialized)).toEqual([])
    expect(containsGvCode(serialized)).toBe(false)

    // Invisible/zero-width characters inside a GV code cannot bypass detection
    const hiddenGvJsonLd = buildCsrCorporateWebPageJsonLd({
      name: "Mã đối chiếu GV\u200bA7K3M9P",
      description: "Thử nghiệm GV\u2060-DEMO-204",
    })
    expect(hiddenGvJsonLd.name).toBe(CSR_CORPORATE_DEFAULT_TITLE)
    expect(hiddenGvJsonLd.description).toBe(CSR_CORPORATE_DEFAULT_DESCRIPTION)
    expect(JSON.stringify(hiddenGvJsonLd)).not.toMatch(/[\u200b\u2060]/)
  })
})
