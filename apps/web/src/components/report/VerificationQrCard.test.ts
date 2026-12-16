// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { Window } from "happy-dom"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import { buildDecree93VerificationQrs, buildVerificationQrSvgData } from "@/lib/decree-93-report"

import { VerificationQrCard } from "./VerificationQrCard"

const COMPONENT_PATH = join(dirname(fileURLToPath(import.meta.url)), "VerificationQrCard.tsx")

describe("VerificationQrCard (DOS/Give#648)", () => {
  it("is an SSR-safe server/shared component without 'use client'", () => {
    const source = readFileSync(COMPONENT_PATH, "utf8")
    expect(source).not.toMatch(/^\s*["']use client["']/m)
  })

  it("renders dual crisp vector QR SVGs with hardcoded #ffffff/#111318 contrast fills, canonical URLs, +07:00 timestamp, and non-payment notice", () => {
    const qrs = buildDecree93VerificationQrs("https://give.vn", "xay-truong-ban-may")!
    expect(qrs).not.toBeNull()

    const html = renderToStaticMarkup(
      createElement(VerificationQrCard, {
        campaignTitle: "Xây trường Bản Mây",
        reportQr: qrs.report,
        statementQr: qrs.statement,
        generatedAtText: "17:05 13/12/2026",
        generatedAtIso: "2026-12-13T10:05:00.000Z",
      })
    )

    const win = new Window()
    win.document.body.innerHTML = html
    const doc = win.document

    const root = doc.querySelector("[data-verification-qr-card]")
    expect(root).not.toBeNull()
    expect(root?.getAttribute("class")).toContain("decree93-keep-together")

    // Exact heading & server-formatted +07:00 snapshot timestamp
    expect(doc.querySelector("#verification-qr-heading")?.textContent).toBe("Mã QR đối chiếu trực tiếp")
    const timestamp = doc.querySelector("[data-verification-qr-timestamp]")
    expect(timestamp?.textContent).toContain("17:05 13/12/2026 (+07:00)")
    expect(timestamp?.querySelector("time")?.getAttribute("datetime")).toBe("2026-12-13T10:05:00.000Z")

    // Dual vector QR SVGs (statement + report)
    const statementFigure = doc.querySelector('[data-verification-qr="statement"]')
    const reportFigure = doc.querySelector('[data-verification-qr="report"]')
    expect(statementFigure).not.toBeNull()
    expect(reportFigure).not.toBeNull()

    expect(statementFigure?.textContent).toContain("Quét để xem sao kê gốc trực tiếp")
    expect(reportFigure?.textContent).toContain("Quét để mở báo cáo chuẩn trên Give.vn")
    expect(doc.querySelector('[data-verification-qr-url="statement"]')?.textContent).toBe(
      "https://give.vn/chien-dich/xay-truong-ban-may/sao-ke"
    )
    expect(doc.querySelector('[data-verification-qr-url="report"]')?.textContent).toBe(
      "https://give.vn/chien-dich/xay-truong-ban-may/bao-cao"
    )

    const qrSvgs = [...doc.querySelectorAll('figure[data-verification-qr] svg[role="img"]')]
    expect(qrSvgs).toHaveLength(2)

    for (const svg of qrSvgs) {
      expect(svg.getAttribute("shape-rendering")).toBe("crispEdges")
      expect(svg.getAttribute("aria-label")).toContain("Xây trường Bản Mây")
      expect(svg.getAttribute("viewBox")).toMatch(/^0 0 \d+ \d+$/)

      const rect = svg.querySelector("rect")
      const path = svg.querySelector("path")
      expect(rect?.getAttribute("fill")).toBe("#ffffff")
      expect(path?.getAttribute("fill")).toBe("#111318")
      expect(path?.getAttribute("d")?.length).toBeGreaterThan(20)
      // Never currentColor or CSS variables inside the scannable QR SVG
      expect(svg.outerHTML).not.toContain("currentColor")
      expect(svg.outerHTML).not.toContain("var(--")
    }

    // Explicit non-payment notice
    expect(doc.querySelector("[data-verification-qr-non-payment]")?.textContent).toContain(
      "Chỉ dùng để xác thực đường dẫn công khai trên Give.vn — không phải mã QR chuyển tiền"
    )
  })

  it("supports single-QR independent checker mode with custom title, SHA-256 self-verification note, and SSR non-numeric timestamp without (+07:00) suffix (DOS/Give#807)", () => {
    const checkerQr = buildVerificationQrSvgData("https://give.vn/kiem-tra-sao-ke")!
    expect(checkerQr).not.toBeNull()

    const html = renderToStaticMarkup(
      createElement(VerificationQrCard, {
        campaignTitle: "Công cụ kiểm tra sao kê độc lập (MB Bank)",
        statementQr: checkerQr,
        generatedAtText: "Theo thời điểm in trên trình duyệt",
        heading: "Mã QR tự kiểm chứng độc lập trên trình duyệt",
        description: "Thả lại tệp gốc trên trình duyệt để tự đối chiếu mã băm SHA-256.",
        timestampLabel: "Thời điểm in",
        statementQrMeta: {
          title: "Công cụ kiểm tra sao kê độc lập (give.vn/kiem-tra-sao-ke)",
          subtitle: "Quét để mở công cụ đối soát cục bộ 100% trên trình duyệt",
          ariaLabel: "Mã QR mở công cụ kiểm tra sao kê độc lập tại give.vn/kiem-tra-sao-ke",
        },
        noteText:
          "Chỉ dùng để mở công cụ tự kiểm chứng SHA-256 cục bộ tại give.vn/kiem-tra-sao-ke (0 tải tệp lên máy chủ) — không phải mã QR chuyển tiền.",
      })
    )

    const win = new Window()
    win.document.body.innerHTML = html
    const doc = win.document

    expect(doc.querySelector("#verification-qr-heading")?.textContent).toBe(
      "Mã QR tự kiểm chứng độc lập trên trình duyệt"
    )
    const timestampText = doc.querySelector("[data-verification-qr-timestamp]")?.textContent ?? ""
    expect(timestampText).toContain("Thời điểm in: Theo thời điểm in trên trình duyệt")
    expect(timestampText).not.toContain("(+07:00)")

    const statementFigure = doc.querySelector('[data-verification-qr="statement"]')
    const reportFigure = doc.querySelector('[data-verification-qr="report"]')
    expect(statementFigure).not.toBeNull()
    expect(reportFigure).toBeNull()
    expect(statementFigure?.textContent).toContain("Công cụ kiểm tra sao kê độc lập (give.vn/kiem-tra-sao-ke)")
    expect(doc.querySelector('[data-verification-qr-url="statement"]')?.textContent).toBe(
      "https://give.vn/kiem-tra-sao-ke"
    )

    const qrSvgs = [...doc.querySelectorAll('figure[data-verification-qr] svg[role="img"]')]
    expect(qrSvgs).toHaveLength(1)
    expect(qrSvgs[0].getAttribute("aria-label")).toBe(
      "Mã QR mở công cụ kiểm tra sao kê độc lập tại give.vn/kiem-tra-sao-ke"
    )
    expect(doc.querySelector("[data-verification-qr-non-payment]")?.textContent).toContain("SHA-256")
  })
})
