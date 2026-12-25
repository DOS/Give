// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { TingeeSlaMetrics } from "@/server/channels/tingee/sla-metrics"

const downloadState = vi.hoisted(() => ({
  calls: [] as Array<{ blob: Blob; filename: string }>,
}))

vi.mock("@/lib/client-download", () => ({
  triggerBlobDownload: (blob: Blob, filename: string) => {
    downloadState.calls.push({ blob, filename })
  },
}))

const { TingeeSlaPanel } = await import("./TingeeSlaPanel")

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  downloadState.calls.length = 0
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function makeMetrics(overrides: Partial<TingeeSlaMetrics> = {}): TingeeSlaMetrics {
  return {
    availability: "live",
    generatedAt: "2026-12-18T12:00:00.000Z",
    missingTables: [],
    errorCode: null,
    links: {
      total: 5,
      active: 3,
      pending: 1,
      failed: 0,
      paused: 1,
      byMode: {
        realAccount: { total: 3, active: 2, pending: 0, failed: 0, paused: 1 },
        va: { total: 2, active: 1, pending: 1, failed: 0, paused: 0 },
      },
      isTruncated: false,
    },
    alerts: {
      openCount: 2,
      errorCount: 1,
      warningCount: 1,
      isTruncated: false,
    },
    windows: {
      "7d": {
        windowDays: 7,
        since: "2026-12-11T12:00:00.000Z",
        until: "2026-12-18T12:00:00.000Z",
        incomingCount: 10,
        tingeeIncomingCount: 8,
        matchedCount: 9,
        autoMatchedCount: 8,
        manualMatchedCount: 1,
        unmatchedCount: 1,
        autoMatchRate: 0.8,
        autoShareOfMatchedRate: 0.8889,
        latency: {
          sampleCount: 8,
          p50Seconds: 12.5,
          p95Seconds: 45,
          withinSlaCount: 8,
          withinSlaRate: 1,
          targetSeconds: 60,
        },
        sourceCoverage: {
          tingeeOnly: 5,
          statementOnly: 2,
          crossPaired: 3,
          other: 0,
          tingeeViaWebhook: 7,
          tingeeViaReconcile: 1,
        },
        isTruncated: false,
      },
      "30d": {
        windowDays: 30,
        since: "2026-11-18T12:00:00.000Z",
        until: "2026-12-18T12:00:00.000Z",
        incomingCount: 40,
        tingeeIncomingCount: 30,
        matchedCount: 36,
        autoMatchedCount: 30,
        manualMatchedCount: 6,
        unmatchedCount: 4,
        autoMatchRate: 0.75,
        autoShareOfMatchedRate: 0.8333,
        latency: {
          sampleCount: 20,
          p50Seconds: 18,
          p95Seconds: 72.4,
          withinSlaCount: 17,
          withinSlaRate: 0.85,
          targetSeconds: 60,
        },
        sourceCoverage: {
          tingeeOnly: 18,
          statementOnly: 10,
          crossPaired: 12,
          other: 0,
          tingeeViaWebhook: 25,
          tingeeViaReconcile: 5,
        },
        isTruncated: false,
      },
    },
    ...overrides,
  }
}

function renderPanel(metrics: TingeeSlaMetrics) {
  act(() => {
    root.render(createElement(TingeeSlaPanel, { metrics }))
  })
}

describe("TingeeSlaPanel (/admin/inbound, DOS/Give#892)", () => {
  it("renders live SLA metrics, toggles 7d/30d windows, and exports formula-safe UTF-8 BOM CSV", async () => {
    renderPanel(makeMetrics())

    const text7d = container.textContent ?? ""
    expect(text7d).toContain("Sức khỏe đối soát Tingee (M2)")
    expect(text7d).toContain("Cần kiểm tra")
    expect(text7d).toContain("TK thực: 2 · VA: 1")
    expect(text7d).toContain("Chờ: 1 · Lỗi: 0 · Tạm dừng / đã ngắt: 1")
    expect(text7d).toContain("Cảnh báo mở: 2")
    expect(text7d).toContain("80%")
    expect(text7d).toContain("100%")
    expect(text7d).toContain("Đạt SLA")
    expect(text7d).toContain("p50: 12,5 giây · p95: 45 giây")
    expect(text7d).toContain("Chỉ Tingee: 5 · Chỉ sao kê: 2 · Ghép chéo: 3")
    expect(text7d).toContain("Webhook: 7 · Đối soát bù: 1")
    expect(container.querySelector('a[href="#tingee-reconcile-alerts"]')).not.toBeNull()
    expect(container.querySelectorAll('[data-slot="infotip"]').length).toBeGreaterThanOrEqual(5)

    // Link mode breakdown table is present inside <details> with semantic scope attributes
    const details = container.querySelector("details")
    expect(details).not.toBeNull()
    expect(details?.querySelectorAll('th[scope="row"]').length).toBe(3)
    expect(details?.querySelectorAll('th[scope="col"]').length).toBe(6)

    // Toggle to 30d window
    const buttons = [...container.querySelectorAll<HTMLButtonElement>("button")]
    const btn7d = buttons.find((b) => b.textContent?.trim() === "7 ngày")!
    const btn30d = buttons.find((b) => b.textContent?.trim() === "30 ngày")!
    expect(btn7d.getAttribute("aria-pressed")).toBe("true")
    expect(btn30d.getAttribute("aria-pressed")).toBe("false")

    act(() => {
      btn30d.click()
    })

    expect(btn7d.getAttribute("aria-pressed")).toBe("false")
    expect(btn30d.getAttribute("aria-pressed")).toBe("true")
    const text30d = container.textContent ?? ""
    expect(text30d).toContain("75%")
    expect(text30d).toContain("85%")
    expect(text30d).toContain("Cần theo dõi")
    expect(text30d).toContain("p50: 18 giây · p95: 72,4 giây")
    expect(text30d).toContain("Chỉ Tingee: 18 · Chỉ sao kê: 10 · Ghép chéo: 12")
    expect(text30d).toContain("Tải CSV SLA (30 ngày)")

    // Trigger CSV export
    const exportBtn = buttons.find((b) => b.textContent?.includes("Tải CSV SLA"))!
    act(() => {
      exportBtn.click()
    })

    expect(downloadState.calls).toHaveLength(1)
    const { blob, filename } = downloadState.calls[0]
    expect(filename).toBe("give-tingee-sla-30d-2026-12-18.csv")
    expect(blob.type).toContain("text/csv")

    const csvText = await blob.text()
    expect(csvText.startsWith("\uFEFF")).toBe(true)
    expect(csvText).toContain("auto_match_rate_pct,Tỷ lệ khớp tự động trên tổng tiền vào,30d,75,percent")
    expect(csvText).toContain("latency_p95_seconds,Độ trễ phân vị 95 (p95),30d,72.4,seconds")
    expect(csvText).toContain("source_cross_paired,Ghép chéo (Tingee + sao kê),30d,12,transactions")
  })

  it("renders Safe Mode with honest 'Chưa có giao dịch' empty states when n=0", () => {
    const emptyWin = {
      windowDays: 7 as const,
      since: "2026-12-11T12:00:00.000Z",
      until: "2026-12-18T12:00:00.000Z",
      incomingCount: 0,
      tingeeIncomingCount: 0,
      matchedCount: 0,
      autoMatchedCount: 0,
      manualMatchedCount: 0,
      unmatchedCount: 0,
      autoMatchRate: null,
      autoShareOfMatchedRate: null,
      latency: {
        sampleCount: 0,
        p50Seconds: null,
        p95Seconds: null,
        withinSlaCount: 0,
        withinSlaRate: null,
        targetSeconds: 60,
      },
      sourceCoverage: {
        tingeeOnly: 0,
        statementOnly: 0,
        crossPaired: 0,
        other: 0,
        tingeeViaWebhook: 0,
        tingeeViaReconcile: 0,
      },
      isTruncated: false,
    }
    renderPanel(
      makeMetrics({
        availability: "safe_mode",
        links: {
          total: 0,
          active: 0,
          pending: 0,
          failed: 0,
          paused: 0,
          byMode: {
            realAccount: { total: 0, active: 0, pending: 0, failed: 0, paused: 0 },
            va: { total: 0, active: 0, pending: 0, failed: 0, paused: 0 },
          },
          isTruncated: false,
        },
        alerts: { openCount: 0, errorCount: 0, warningCount: 0, isTruncated: false },
        windows: { "7d": emptyWin, "30d": { ...emptyWin, windowDays: 30 } },
      })
    )

    const text = container.textContent ?? ""
    expect(text).toContain("Chế độ an toàn")
    expect(text).toContain("Tingee đang ở chế độ an toàn")
    expect(text).toContain("Chưa có giao dịch")
    expect(text).not.toContain("NaN")
    expect(container.querySelector("details")).toBeNull()
  })

  it("fails closed visually on error state without fabricating zeroes or exposing raw DB error codes", () => {
    renderPanel(
      makeMetrics({
        availability: "error",
        errorCode: "57014",
      })
    )

    const text = container.textContent ?? ""
    expect(text).toContain("Tạm gián đoạn")
    expect(text).toContain("Không thể tải chỉ số SLA Tingee")
    expect(text).toContain("—")
    expect(text).not.toContain("57014")
    expect(container.querySelector("details")).toBeNull()
  })

  it("shows truncation callout when live metrics hit scan cap and renders schema_unavailable missing tables as '—'", () => {
    const base = makeMetrics()
    renderPanel({
      ...base,
      windows: {
        ...base.windows,
        "7d": { ...base.windows["7d"], isTruncated: true },
      },
    })

    expect(container.textContent).toContain("Chỉ số tính trên tập mẫu giới hạn gần nhất")

    renderPanel({
      ...base,
      availability: "schema_unavailable",
      missingTables: ["tingee_links", "tingee_reconcile_alerts"],
    })
    const partialText = container.textContent ?? ""
    expect(partialText).toContain("Chưa sẵn sàng bảng M2")
    expect(partialText).toContain("Cảnh báo mở: —")
    expect(container.querySelector("details")).toBeNull()
  })

  it("displays non-Tingee other source coverage on the source line even when tingeeIncomingCount is 0", () => {
    const base = makeMetrics()
    renderPanel({
      ...base,
      windows: {
        ...base.windows,
        "7d": {
          ...base.windows["7d"],
          incomingCount: 12,
          tingeeIncomingCount: 0,
          sourceCoverage: {
            tingeeOnly: 0,
            statementOnly: 0,
            crossPaired: 0,
            other: 12,
            tingeeViaWebhook: 0,
            tingeeViaReconcile: 0,
          },
        },
      },
    })

    const text = container.textContent ?? ""
    expect(text).toContain("Chỉ Tingee: 0 · Chỉ sao kê: 0 · Ghép chéo: 0 · Khác: 12")
    expect(text).not.toContain("Webhook:")
  })

  it("wraps status and latency SLA badges inside min-w-0 containers (Give v98E, DOS/Give#1338)", () => {
    renderPanel(
      makeMetrics({
        availability: "schema_unavailable",
        missingTables: [],
      })
    )
    const spans = Array.from(container.querySelectorAll("span"))
    for (const label of ["Chưa sẵn sàng bảng M2", "Đạt SLA"]) {
      const badge = spans.find((el) => el.textContent?.trim() === label)
      expect(badge).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
  })
})
