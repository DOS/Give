// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CarrierExportRowInput } from "@/lib/vietnam-carrier-export"

const downloads = vi.hoisted(() => [] as { blob: Blob; filename: string }[])

vi.mock("@/lib/client-download", () => ({
  triggerBlobDownload: (blob: Blob, filename: string) => {
    downloads.push({ blob, filename })
  },
}))

const { CarrierExportPanel } = await import("./CarrierExportPanel")

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const SAMPLE_ROWS: CarrierExportRowInput[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    referenceCode: "GVBK1001",
    backerName: "Trần Thu Hà",
    tierTitle: "Đèn gỗ bản chuẩn",
    requiresShipping: true,
    intendedAmount: 450_000,
    shippingAddress: {
      recipient: "Trần Thu Hà",
      phone: "0901234567",
      address: "12 Lê Lợi, Quận 1, TP.HCM",
    },
    fulfillmentStatus: "pending",
    fulfillmentNote: null,
    surveySummary: "Màu: Ấm",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    referenceCode: "GVBK1002",
    backerName: "Nguyễn Văn An",
    tierTitle: "Đèn gỗ bản sớm",
    requiresShipping: true,
    intendedAmount: 350_000,
    shippingAddress: {
      recipient: "Nguyễn Văn An",
      phone: "0987654321",
      address: "45 Cầu Giấy, Hà Nội",
    },
    fulfillmentStatus: "in_progress",
    fulfillmentNote: null,
    surveySummary: null,
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    referenceCode: "GVBK1003",
    backerName: "Lê Minh Quân",
    tierTitle: "Đèn gỗ bản chuẩn",
    requiresShipping: true,
    intendedAmount: 450_000,
    shippingAddress: null,
    fulfillmentStatus: null,
    fulfillmentNote: null,
    surveySummary: null,
  },
  {
    id: "44444444-4444-4444-8444-444444444444",
    referenceCode: "GVBK1004",
    backerName: "Phạm Bảo",
    tierTitle: "Không nhận quà",
    requiresShipping: false,
    intendedAmount: 100_000,
    shippingAddress: null,
    fulfillmentStatus: null,
    fulfillmentNote: null,
    surveySummary: null,
  },
  {
    id: "55555555-5555-4555-8555-555555555555",
    referenceCode: "GVBK1005",
    backerName: "Đỗ Lan",
    tierTitle: "Đèn gỗ bản chuẩn",
    requiresShipping: true,
    intendedAmount: 450_000,
    shippingAddress: {
      recipient: "Đỗ Lan",
      phone: "+84909999888",
      address: "99 Hai Bà Trưng, Đà Nẵng",
    },
    fulfillmentStatus: "shipped",
    fulfillmentNote: "GHN-DONE",
    surveySummary: null,
  },
]

describe("CarrierExportPanel (DOS/Give#1811)", () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    downloads.length = 0
    container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it("renders readiness chips, region/province breakdown, and zero <ul>/<li> elements", () => {
    act(() => {
      root.render(
        createElement(CarrierExportPanel, {
          campaignSlug: "den-go-thu-cong",
          rows: SAMPLE_ROWS,
          totalInQuery: 4,
        })
      )
    })

    expect(container.querySelector("ul")).toBeNull()
    expect(container.querySelector("li")).toBeNull()

    const panel = container.querySelector("[data-fulfillment-carrier-export]")!
    expect(panel.className).toContain("print:hidden")

    expect(panel.textContent).toContain("Dữ liệu đã chuẩn hóa sẵn (CSV mở bằng Excel)")
    expect(panel.textContent).toContain("sao chép hoặc ghép cột vào mẫu Excel chính thức")
    expect(panel.textContent).not.toContain("tải thẳng file lên cổng")
    expect(container.querySelector('[data-readiness-chip="all"]')?.textContent).toContain("(5)")
    expect(container.querySelector('[data-readiness-chip="ready"]')?.textContent).toContain("(2)")
    expect(container.querySelector('[data-readiness-chip="missing_address"]')?.textContent).toContain("(1)")
    expect(panel.textContent).toContain("Đã gửi/giao: 1 lượt")
    expect(panel.textContent).toContain("Không cần vận chuyển: 1 lượt")
    // Empty live region stays sr-only before any download click.
    expect(container.querySelector('[role="status"]')?.className).toContain("sr-only")

    expect(container.querySelector('[data-region-stat="Miền Bắc"]')?.textContent).toContain("1")
    expect(container.querySelector('[data-region-stat="Miền Nam"]')?.textContent).toContain("1")
    expect(container.querySelector('[data-province-stat="TP. Hồ Chí Minh"]')?.textContent).toContain("1 đơn")
    expect(container.querySelector('[data-province-stat="Hà Nội"]')?.textContent).toContain("1 đơn")
  })

  it("filters preview rows via quick chips with in-page anchors and zero PII in hrefs", () => {
    act(() => {
      root.render(
        createElement(CarrierExportPanel, {
          campaignSlug: "den-go-thu-cong",
          rows: SAMPLE_ROWS,
          totalInQuery: 4,
        })
      )
    })

    const missingChip = container.querySelector<HTMLButtonElement>('[data-readiness-chip="missing_address"]')!
    act(() => {
      missingChip.click()
    })

    expect(missingChip.getAttribute("aria-pressed")).toBe("true")
    const missingRows = container.querySelectorAll("[data-readiness-preview-row]")
    expect(missingRows).toHaveLength(1)
    expect(missingRows[0].textContent).toContain("GVBK1003")
    expect(missingRows[0].textContent).toContain("Thiếu tên người nhận")
    expect(missingRows[0].querySelector("a")?.getAttribute("href")).toBe(
      "#pledge-row-33333333-3333-4333-8333-333333333333"
    )

    const readyChip = container.querySelector<HTMLButtonElement>('[data-readiness-chip="ready"]')!
    act(() => {
      readyChip.click()
    })
    expect(readyChip.getAttribute("aria-pressed")).toBe("true")
    const readyRows = container.querySelectorAll("[data-readiness-preview-row]")
    expect(readyRows).toHaveLength(2)
    for (const row of readyRows) {
      const href = row.querySelector("a")?.getAttribute("href") ?? ""
      expect(href).toMatch(/^#pledge-row-/)
      expect(href).not.toContain("0901234567")
      expect(href).not.toContain("Le Loi")
    }
  })

  it("triggers 1-click GHTK, GHN, and Viettel Post browser-local CSV downloads with UTF-8 BOM and honest status text", async () => {
    act(() => {
      root.render(
        createElement(CarrierExportPanel, {
          campaignSlug: "den-go-thu-cong",
          rows: SAMPLE_ROWS,
          totalInQuery: 12,
          scanTruncated: true,
        })
      )
    })

    // Multi-page scope note appends '+' when scanTruncated is true
    expect(container.textContent).toContain("Phạm vi: 5 lượt của trang hiện tại (trong tổng 12+ lượt khớp bộ lọc).")

    // Survey opt-in defaults unchecked (privacy default: omit survey answers from carrier CSV)
    const surveyOptIn = container.querySelector<HTMLInputElement>("[data-include-survey-checkbox]")!
    expect(surveyOptIn.checked).toBe(false)
    const weightInput = container.querySelector<HTMLInputElement>("#carrier_weight_grams")!
    expect(weightInput.value).toBe("500")

    for (const [carrier, label] of [
      ["ghtk", "GHTK"],
      ["ghn", "GHN"],
      ["vtp", "Viettel Post"],
    ] as const) {
      const button = container.querySelector<HTMLButtonElement>(`[data-carrier-export-button="${carrier}"]`)!
      expect(button.disabled).toBe(false)
      expect(button.className).toContain("min-h-11")
      expect(button.className).toContain("print:hidden")

      act(() => {
        button.click()
      })

      const latest = downloads.at(-1)!
      expect(latest.filename).toMatch(new RegExp(`^van-don-${carrier}-den-go-thu-cong-\\d{4}-\\d{2}-\\d{2}\\.csv$`))
      expect(latest.blob.type).toContain("text/csv")
      const content = await latest.blob.text()
      // UTF-8 BOM check (note Blob.text() strips BOM in some runtimes, verify raw bytes instead)
      const bytes = new Uint8Array(await latest.blob.arrayBuffer())
      expect(bytes[0]).toBe(0xef)
      expect(bytes[1]).toBe(0xbb)
      expect(bytes[2]).toBe(0xbf)
      expect(content).toContain("GVBK1001")
      expect(content).toContain("GVBK1002")
      expect(content).not.toContain("Màu: Ấm")
      expect(content).not.toContain("GVBK1003")
      expect(content).not.toContain("GVBK1004")
      expect(content).not.toContain("GVBK1005")

      const statusEl = container.querySelector('[role="status"]')!
      expect(statusEl.className).not.toContain("sr-only")
      const statusText = statusEl.textContent ?? ""
      expect(statusText).toContain(`Đã tạo file CSV ${label} gồm 2 đơn sẵn sàng giao`)
      expect(statusText).toContain("đã bỏ qua 1 lượt thiếu địa chỉ")
      expect(statusText).toContain("1 lượt đã gửi/giao")
      expect(statusText).toContain("1 lượt không cần vận chuyển")
      expect(statusText).toContain("Mở bằng Excel để sao chép hoặc ghép cột vào mẫu Excel chính thức của hãng.")
    }

    expect(downloads).toHaveLength(3)
  })

  it("disables all 3 carrier export buttons when zero rows have complete shipping details", () => {
    act(() => {
      root.render(
        createElement(CarrierExportPanel, {
          campaignSlug: "den-go-thu-cong",
          rows: [SAMPLE_ROWS[2], SAMPLE_ROWS[3]],
          totalInQuery: 2,
        })
      )
    })

    for (const carrier of ["ghtk", "ghn", "vtp"] as const) {
      const button = container.querySelector<HTMLButtonElement>(`[data-carrier-export-button="${carrier}"]`)!
      expect(button.disabled).toBe(true)
    }
    expect(container.textContent).toContain("Cần ít nhất 1 lượt đủ tên, số điện thoại và địa chỉ giao hàng")
  })

  it("follows DESIGN.md semantic token rules (zero raw palette classes, rounded-full, transition-[width], font-mono, or em-dashes)", () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const src = readFileSync(resolve(dir, "CarrierExportPanel.tsx"), "utf8")
    expect(src).not.toMatch(
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/
    )
    expect(src).not.toMatch(/\brounded-full\b/)
    expect(src).not.toContain("transition-[width]")
    expect(src).not.toContain("font-mono")
    expect(src).not.toContain("\u2014")
    expect(src).not.toContain("tải thẳng file lên cổng")
    expect(src).toContain("print:hidden")
    expect(src).toContain("min-h-11")
  })
})
