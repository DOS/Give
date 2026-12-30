import { afterEach, describe, expect, it, vi } from "vitest"

import { PUBLIC_COVER_CACHE } from "@/lib/cover-route"
import { buildCsrProposalOgCardModel, OG_COLORS } from "@/lib/og-cards"
import { detectTextPiiKinds } from "@/lib/pii-guard"

import CsrProposalOpenGraphImage, { alt, contentType, size } from "./opengraph-image"

const FORBIDDEN_VENDOR_JARGON =
  /\b(?:AI Gateway|zero-custody|all-or-nothing|BigInt|RAM|PII|PKCE|Blob|localStorage|sessionStorage|DOSafe|NAPAS\d*|EMVCo|Supabase|Tingee|Vercel|Postgres)\b|DOS\s*Claw|4\s*lớp|0%\s*giữ\s*(?:hộ\s*)?tiền/i

const FORBIDDEN_TAX_CLAIM_RE = /20%|TT\s*96\/2015|Thông tư 96|thuế\s*TNDN|\bCIT\b|khấu trừ thuế/i

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("CsrProposalOpenGraphImage (/de-xuat-csr/opengraph-image, DOS/Give#553, Give v106E, DOS/Give#1450)", () => {
  it("declares standard 1200x630 PNG route metadata in plain Vietnamese without vendor jargon, #1208 tax claims, truncation, or PII", () => {
    expect(alt).toBe("Tạo đề xuất tài trợ đối ứng CSR 1:1 (1 trang A4) · Give")
    expect(alt).not.toMatch(FORBIDDEN_VENDOR_JARGON)
    expect(alt).not.toMatch(FORBIDDEN_TAX_CLAIM_RE)
    expect(size).toEqual({ width: 1200, height: 630 })
    expect(contentType).toBe("image/png")
    expect(OG_COLORS.primary).toBe("#047857")

    const model = buildCsrProposalOgCardModel()
    expect(model.headline).toBe("Tạo đề xuất tài trợ đối ứng CSR 1:1 (1 trang A4)")
    expect(model.footer).toBe("give.vn/de-xuat-csr")
    expect(model.stats).toHaveLength(3)
    const serialized = JSON.stringify(model)
    expect(serialized).not.toContain("…")
    expect(serialized).not.toMatch(FORBIDDEN_VENDOR_JARGON)
    expect(serialized).not.toMatch(FORBIDDEN_TAX_CLAIM_RE)
    expect(
      detectTextPiiKinds(
        [alt, model.eyebrow, model.headline, model.subtitle, ...model.stats, model.footerNote].join(" ")
      )
    ).toEqual([])
  })

  it("renders a valid PNG with public cache headers and zero outbound network fetches", async () => {
    const externalFetchUrls: string[] = []
    const fetchSpy = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
      if (!/^data:/i.test(url)) externalFetchUrls.push(url)
      throw new Error(`Blocked fetch in /de-xuat-csr OG card test: ${url}`)
    })
    vi.stubGlobal("fetch", fetchSpy)

    const response = await CsrProposalOpenGraphImage()
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toContain("image/png")
    expect(response.headers.get("cache-control")).toBe(PUBLIC_COVER_CACHE)
    expect(response.headers.get("x-content-type-options")).toBe("nosniff")

    const bytes = new Uint8Array(await response.arrayBuffer())
    expect(externalFetchUrls).toEqual([])
    expect(bytes.length).toBeGreaterThan(1000)
    expect(Array.from(bytes.slice(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  })
})
