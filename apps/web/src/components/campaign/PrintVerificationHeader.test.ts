// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { PublicAccountChange } from "@/lib/account-swaps"

import {
  extractLatestDossierReceivingAccount,
  formatLatestPublicAccountTarget,
  maskDecree13Text,
  PRINT_HEADER_TITLE_REPORT,
  PRINT_HEADER_TITLE_STATEMENT,
  PRINT_QR_CAPTION_VI,
  PrintVerificationHeader,
} from "./PrintVerificationHeader"

const COMPONENT_PATH = join(dirname(fileURLToPath(import.meta.url)), "PrintVerificationHeader.tsx")

function parseDoc(html: string) {
  const win = new Window()
  win.document.body.innerHTML = html
  return win.document
}

describe("PrintVerificationHeader (DOS/Give#768)", () => {
  it("is a pure Server Component without 'use client' and uses zero raw Tailwind palette classes", () => {
    const source = readFileSync(COMPONENT_PATH, "utf8")
    expect(source).not.toMatch(/^\s*["']use client["']/m)
    expect(source).not.toMatch(
      /\b(bg|text|border)-(white|black|slate|gray|zinc|neutral|stone|emerald|amber|red)-?\d*\b/
    )
  })

  it("renders official statement Decree 93 header, crisp SVG QR, canonical give.vn URL, verified organizer, masked bank account, and tabular-nums totals", () => {
    const html = renderToStaticMarkup(
      createElement(PrintVerificationHeader, {
        variant: "statement",
        campaignSlug: "xay-truong-ban-may",
        campaignTitle: "Xây trường Bản Mây",
        organizerName: "Quỹ Bản Mây",
        organizerVerified: true,
        organizerMeta: "Tổ chức",
        receivingAccountMasked: "MBBank ****5678",
        printedAtText: "16/12/2026, 11:30",
        printedAtIso: "2026-12-16T04:30:00.000Z",
        contextNote: "Bộ lọc: Tiền ra · Trang 2/3 (50/120 giao dịch)",
        summaryItems: [
          { label: "Đã nhận", value: "2.500.000 ₫" },
          { label: "Đã chi", value: "700.000 ₫" },
          { label: "Còn lại", value: "1.700.000 ₫" },
          { label: "Chưa giải trình", value: "200.000 ₫ (1 khoản)", tone: "warning" },
        ],
      })
    )

    const doc = parseDoc(html)
    const root = doc.querySelector('[data-print-verification-header="statement"]')
    expect(root).not.toBeNull()
    const rootCls = root?.getAttribute("class") ?? ""
    expect(rootCls).toContain("print-only")
    expect(rootCls).toContain("hidden")
    expect(rootCls).toContain("print:block")
    expect(rootCls).toContain("print:break-inside-avoid")

    // Never adds a duplicate <h1> to the page
    expect(doc.querySelectorAll("h1")).toHaveLength(0)

    expect(doc.querySelector("[data-print-header-title]")?.textContent).toBe(PRINT_HEADER_TITLE_STATEMENT)
    expect(doc.querySelector("[data-print-header-campaign-title]")?.textContent).toBe("Xây trường Bản Mây")

    const organizer = doc.querySelector("[data-print-header-organizer]")
    expect(organizer?.textContent).toContain("Quỹ Bản Mây")
    expect(organizer?.textContent).toContain("Đã xác minh")
    expect(organizer?.textContent).toContain("(Tổ chức)")

    const account = doc.querySelector("[data-print-header-account]")
    expect(account?.textContent).toContain("xay-truong-ban-may")
    expect(account?.textContent).toContain("TK MBBank ••••5678")

    const timestamp = doc.querySelector("[data-print-header-timestamp]")
    expect(timestamp?.textContent).toBe("16/12/2026, 11:30")
    expect(timestamp?.querySelector("time")?.getAttribute("datetime")).toBe("2026-12-16T04:30:00.000Z")
    expect(timestamp?.closest(".tabular-nums")).not.toBeNull()

    const canonicalLink = doc.querySelector("[data-print-header-canonical-url]")
    expect(canonicalLink?.getAttribute("href")).toBe("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
    expect(canonicalLink?.textContent).toBe("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")

    // Crisp zero-network SVG QR + exact Vietnamese caption
    const qrSvg = doc.querySelector('[data-print-header-qr] svg[role="img"]')
    expect(qrSvg).not.toBeNull()
    expect(qrSvg?.getAttribute("shape-rendering")).toBe("crispEdges")
    expect(qrSvg?.getAttribute("viewBox")).toMatch(/^0 0 \d+ \d+$/)
    expect(qrSvg?.querySelector("rect")?.getAttribute("fill")).toBe("#ffffff")
    expect(qrSvg?.querySelector("path")?.getAttribute("fill")).toBe("#111318")
    expect((qrSvg?.querySelector("path")?.getAttribute("d") ?? "").length).toBeGreaterThan(20)
    expect(qrSvg?.outerHTML).not.toContain("currentColor")
    expect(qrSvg?.outerHTML).not.toContain("var(--")
    expect(doc.querySelector("[data-print-header-qr-caption]")?.textContent).toBe(PRINT_QR_CAPTION_VI)

    // Summary row with tabular-nums and warning tone on unexplained items
    const summary = doc.querySelector("[data-print-header-summary]")
    expect(summary?.getAttribute("class")).toContain("tabular-nums")
    expect(summary?.getAttribute("class")).toContain("print:break-inside-avoid")
    expect(summary?.textContent).toContain("2.500.000 ₫")
    expect(summary?.textContent).toContain("200.000 ₫ (1 khoản)")
  })

  it("renders official Decree 93 closing report variant with canonical /bao-cao URL and secondary statement URL", () => {
    const html = renderToStaticMarkup(
      createElement(PrintVerificationHeader, {
        variant: "report",
        campaignSlug: "xay-truong-ban-may",
        campaignTitle: "Xây trường Bản Mây",
        organizerName: "Quỹ Bản Mây",
        organizerVerified: true,
        printedAtText: "17:05 13/12/2026 (+07:00)",
        origin: "https://give.vn",
        secondaryVerificationLabel: "Sao kê đối chiếu",
        secondaryVerificationUrl: "https://give.vn/chien-dich/xay-truong-ban-may/sao-ke",
      })
    )

    const doc = parseDoc(html)
    expect(doc.querySelector("[data-print-header-title]")?.textContent).toBe(PRINT_HEADER_TITLE_REPORT)
    expect(doc.querySelector("[data-print-header-canonical-url]")?.getAttribute("href")).toBe(
      "https://give.vn/chien-dich/xay-truong-ban-may/bao-cao"
    )
    expect(doc.querySelector("[data-print-header-secondary-url]")?.textContent).toContain(
      "Sao kê đối chiếu: https://give.vn/chien-dich/xay-truong-ban-may/sao-ke"
    )
    expect(doc.querySelector('[data-print-header-qr] svg[role="img"]')).not.toBeNull()
  })

  it("strictly enforces Decree 13 PII masking on phone numbers, 12-digit CCCD, emails, and raw bank account numbers", () => {
    expect(maskDecree13Text("Liên hệ 0912 345 678 hoặc +84987654321")).not.toContain("0912 345 678")
    expect(maskDecree13Text("Liên hệ 0912 345 678 hoặc +84987654321")).not.toContain("987654321")
    expect(maskDecree13Text("CCCD 079203001234 · email donor@example.com")).not.toContain("079203001234")
    expect(maskDecree13Text("CCCD 079203001234 · email donor@example.com")).not.toContain("donor@example.com")
    expect(maskDecree13Text("Vietcombank 19036888999012")).toBe("Vietcombank ••••9012")

    const html = renderToStaticMarkup(
      createElement(PrintVerificationHeader, {
        variant: "statement",
        campaignSlug: "xay-truong-ban-may",
        campaignTitle: "Xây trường Bản Mây",
        organizerName: "Nguyễn Văn A 0912345678 donor@example.com",
        receivingAccountMasked: "MBBank 19036888999012",
        printedAtText: "16/12/2026, 11:30",
        contextNote: "CCCD 079203001234",
        canonicalUrl: "javascript:alert(1)",
      })
    )

    expect(html).not.toContain("0912345678")
    expect(html).not.toContain("donor@example.com")
    expect(html).not.toContain("19036888999012")
    expect(html).not.toContain("079203001234")
    expect(html).not.toContain("javascript:alert")
    expect(html).toContain("TK MBBank ••••9012")
    expect(html).toContain("https://give.vn/chien-dich/xay-truong-ban-may/sao-ke")
  })

  it("formats latest public account swap targets cleanly and safely", () => {
    const swaps: PublicAccountChange[] = [
      {
        id: "swap-1",
        campaign_id: "c-1",
        changed_at: "2026-10-15T04:00:00.000Z",
        old_channel: "bank_api",
        old_bank_bin: "970436",
        old_chain: null,
        old_account_masked: "****1234",
        new_channel: "bank_api",
        new_bank_bin: "970422",
        new_chain: null,
        new_account_masked: "****5678",
        public_note: null,
      },
    ]
    expect(formatLatestPublicAccountTarget([])).toBeNull()
    expect(formatLatestPublicAccountTarget(swaps)).toBe("MBBank ••••5678")

    expect(extractLatestDossierReceivingAccount([])).toBeNull()
    expect(
      extractLatestDossierReceivingAccount([
        {
          description:
            "Từ 15/10/2026, 11:00, chiến dịch nhận tiền vào tài khoản MBBank ••••5678 thay cho Vietcombank ••••1234.",
        },
      ])
    ).toBe("MBBank ••••5678")
  })
})
