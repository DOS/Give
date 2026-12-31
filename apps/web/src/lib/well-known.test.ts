import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match"
import { describe, expect, it } from "vitest"

import { GIVE_CONTACT_EMAIL } from "@/lib/contact"
import { detectTextPiiKinds } from "@/lib/pii-guard"
import {
  buildOpenSearchXml,
  buildSecurityTxt,
  OPENSEARCH_DESCRIPTION,
  OPENSEARCH_PATH,
  OPENSEARCH_SHORT_NAME,
  resolveSecurityTxtExpires,
  SECURITY_TXT_EXPIRES_DAYS,
  SECURITY_TXT_PATH,
} from "@/lib/well-known"

import nextConfig from "../../next.config"

async function resolveHeadersForPath(pathname: string): Promise<Map<string, string>> {
  const rules = (await nextConfig.headers?.()) ?? []
  const resolved = new Map<string, string>()
  for (const rule of rules) {
    const matcher = getPathMatch(rule.source)
    if (matcher(pathname)) {
      for (const header of rule.headers) {
        resolved.set(header.key.toLowerCase(), header.value)
      }
    }
  }
  return resolved
}

describe("well-known security.txt & opensearch.xml builders (Give v119C, DOS/Give#1590)", () => {
  it("builds valid RFC 9116 security.txt reusing GIVE_CONTACT_EMAIL with zero fabricated PGP keys and non-expired Expires <= 365 days", () => {
    const now = new Date("2026-12-31T10:45:00.000Z")
    const txt = buildSecurityTxt("https://give.vn", now)

    expect(txt).toContain(`Contact: mailto:${GIVE_CONTACT_EMAIL}`)
    expect(txt).toContain("Contact: https://give.vn/lien-he#bao-cao-vi-pham")
    expect(txt).toContain("Preferred-Languages: vi, en")
    expect(txt).toContain(`Canonical: https://give.vn${SECURITY_TXT_PATH}`)
    expect(txt).not.toMatch(/^Encryption:/m)
    expect(txt).not.toMatch(/^Policy:/m)
    expect(txt.endsWith("\n")).toBe(true)

    const expiresMatch = txt.match(/^Expires: (.+)$/m)
    expect(expiresMatch).not.toBeNull()
    const expiresRaw = expiresMatch![1]
    expect(expiresRaw).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00Z$/)
    const expiresDate = new Date(expiresRaw)
    const diffDays = (expiresDate.getTime() - now.getTime()) / 86_400_000
    expect(diffDays).toBeGreaterThan(0)
    expect(diffDays).toBeLessThanOrEqual(365)
    expect(SECURITY_TXT_EXPIRES_DAYS).toBeLessThanOrEqual(365)

    // No personal PII beyond the intentional public hi@give.vn role address.
    const withoutPublicEmail = txt.replaceAll(GIVE_CONTACT_EMAIL, "")
    expect(detectTextPiiKinds(withoutPublicEmail)).toEqual([])
  })

  it("handles end-of-day UTC and invalid Date inputs cleanly in resolveSecurityTxtExpires", () => {
    const endOfDay = new Date("2026-12-31T23:59:59.999Z")
    const expires = new Date(resolveSecurityTxtExpires(endOfDay))
    const diffDays = (expires.getTime() - endOfDay.getTime()) / 86_400_000
    expect(diffDays).toBeGreaterThan(0)
    expect(diffDays).toBeLessThanOrEqual(365)

    const before = Date.now()
    const fallbackExpires = new Date(resolveSecurityTxtExpires(new Date("invalid")))
    const fallbackDiffDays = (fallbackExpires.getTime() - before) / 86_400_000
    expect(fallbackDiffDays).toBeGreaterThan(0)
    expect(fallbackDiffDays).toBeLessThanOrEqual(365)
  })

  it("sanitizes origins strictly via sanitizeGiveShareOrigin for both security.txt and opensearch.xml", () => {
    const now = new Date("2026-12-31T00:00:00.000Z")

    const betaTxt = buildSecurityTxt("https://beta.give.vn", now)
    expect(betaTxt).toContain("Contact: https://beta.give.vn/lien-he#bao-cao-vi-pham")
    expect(betaTxt).toContain("Canonical: https://beta.give.vn/.well-known/security.txt")

    const betaXml = buildOpenSearchXml("https://beta.give.vn")
    expect(betaXml).toContain('template="https://beta.give.vn/chien-dich?q={searchTerms}"')
    expect(betaXml).toContain('template="https://beta.give.vn/opensearch.xml"')
    expect(betaXml).toContain(">https://beta.give.vn/icon</Image>")

    for (const unsafeOrigin of [
      "https://give-git-feat-metados.vercel.app",
      "https://evil.example",
      "http://give.vn",
      "https://give.vn:8443",
      "https://user:pass@give.vn",
      "https://0901234567.give.vn",
      "",
      null,
      undefined,
    ]) {
      const txt = buildSecurityTxt(unsafeOrigin, now)
      expect(txt, String(unsafeOrigin)).toContain("Canonical: https://give.vn/.well-known/security.txt")
      expect(txt, String(unsafeOrigin)).toContain("Contact: https://give.vn/lien-he#bao-cao-vi-pham")

      const xml = buildOpenSearchXml(unsafeOrigin)
      expect(xml, String(unsafeOrigin)).toContain('template="https://give.vn/chien-dich?q={searchTerms}"')
      expect(xml, String(unsafeOrigin)).toContain(`template="https://give.vn${OPENSEARCH_PATH}"`)
      expect(xml, String(unsafeOrigin)).toContain(">https://give.vn/icon</Image>")
    }
  })

  it("builds valid OpenSearch 1.1 XML targeting /chien-dich?q={searchTerms} with Give metadata", () => {
    const xml = buildOpenSearchXml("https://give.vn")
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>')
    expect(xml).toContain('<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/">')
    expect(xml).toContain(`<ShortName>${OPENSEARCH_SHORT_NAME}</ShortName>`)
    expect(OPENSEARCH_SHORT_NAME.length).toBeLessThanOrEqual(16)
    expect(xml).toContain(`<Description>${OPENSEARCH_DESCRIPTION}</Description>`)
    expect(xml).toContain(`<Contact>${GIVE_CONTACT_EMAIL}</Contact>`)
    expect(xml).toContain("<InputEncoding>UTF-8</InputEncoding>")
    expect(xml).toContain("<OutputEncoding>UTF-8</OutputEncoding>")
    expect(xml).toContain("<Language>vi-VN</Language>")
    expect(xml).toContain('<Image width="192" height="192" type="image/png">https://give.vn/icon</Image>')
    expect(xml).toContain('<Url type="text/html" method="get" template="https://give.vn/chien-dich?q={searchTerms}" />')
    expect(xml).toContain(
      '<Url type="application/opensearchdescription+xml" rel="self" template="https://give.vn/opensearch.xml" />'
    )
    expect(xml).toContain("</OpenSearchDescription>")
    expect(xml.endsWith("\n")).toBe(true)

    // Verify well-formed XML via strict DOMParser check is not needed without XML dep,
    // assert no unescaped ampersands or illegal control characters exist.
    expect(xml).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/)
    expect(xml).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/)
  })

  it("excludes /.well-known/security.txt and /opensearch.xml from Speculation-Rules while preserving global security headers in next.config.ts", async () => {
    for (const path of [
      "/.well-known/security.txt",
      "/.well-known/security.txt/",
      "/opensearch.xml",
      "/opensearch.xml/",
    ]) {
      const headers = await resolveHeadersForPath(path)
      expect(headers.get("speculation-rules"), path).toBeUndefined()
      expect(headers.get("x-content-type-options"), path).toBe("nosniff")
      expect(headers.get("x-frame-options"), path).toBe("DENY")
      expect(headers.get("content-security-policy"), path).toBe("frame-ancestors 'none'")
    }
  })
})
