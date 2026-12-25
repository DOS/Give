// @vitest-environment happy-dom
/**
 * Unit and interaction tests for BackerSurveyBanner (DOS/Give#453, #1311):
 * trimmed <RefCode>, screen-only min-h-11 px-3 text-sm print:hidden <CopyButton>,
 * blank reference_code guard, and accessible disambiguation across multiple surveys.
 */
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { clearToasts } from "@/components/ui/Toast"
import type { BackerPledgeItem } from "@/lib/backer-pledges-hub"

import { BackerSurveyBanner } from "./BackerSurveyBanner"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

function makePendingSurveyItem(overrides: {
  id?: string
  referenceCode?: string
  campaignTitle?: string
  openSurveyTitle?: string | null
  tierTitle?: string | null
  surveyHref?: string | null
}): BackerPledgeItem {
  const id = overrides.id ?? "pledge-1"
  const referenceCode = overrides.referenceCode ?? "GVPAID001"
  return {
    pledge: {
      id,
      kind: "pledge",
      campaign_id: `camp-${id}`,
      reference_code: referenceCode,
      intended_amount: 500_000,
      received_amount: 500_000,
      status: "paid",
      is_anonymous: false,
      payment_due_at: null,
      refund_due_at: null,
      fulfillment_status: "pending",
      fulfillment_note: null,
      fulfillment_updated_at: null,
      reward_tier_id: overrides.tierTitle === null ? null : "tier-1",
      created_at: "2026-12-01T00:00:00.000Z",
      campaign: null,
    },
    tier:
      overrides.tierTitle === null
        ? null
        : {
            id: "tier-1",
            title: overrides.tierTitle ?? "Bộ Boardgame Bản Sớm",
            estimated_delivery: "2027-03-01",
            requires_shipping: true,
          },
    campaignTitle: overrides.campaignTitle ?? "Boardgame Việt",
    campaignHref: "/chien-dich/boardgame-viet",
    statementHref: "/chien-dich/boardgame-viet/sao-ke",
    statementVerifyHref: `/chien-dich/boardgame-viet/sao-ke?q=${encodeURIComponent(referenceCode.trim())}`,
    detailHref: `/quan-ly/ung-ho/${encodeURIComponent(referenceCode.trim())}`,
    surveyHref:
      overrides.surveyHref !== undefined
        ? overrides.surveyHref
        : `/quan-ly/ung-ho/${encodeURIComponent(referenceCode.trim())}#khao-sat`,
    openSurveyTitle: overrides.openSurveyTitle !== undefined ? overrides.openSurveyTitle : "Chọn ngôn ngữ hộp game",
    surveyStatus: "pending",
    isPaymentsStopped: false,
    isPaymentWindowClosed: false,
    canPayNow: false,
    isConfirmedPaid: true,
    confirmedVnd: 500_000,
    asset: "VND",
    isVnd: true,
    fulfillmentBucket: "pending",
  }
}

let container: HTMLDivElement | null = null
let root: Root | null = null

afterEach(() => {
  if (root) {
    act(() => root?.unmount())
    root = null
  }
  if (container) {
    container.remove()
    container = null
  }
  clearToasts()
})

describe("BackerSurveyBanner (DOS/Give#453, #1311)", () => {
  it("returns null when there are no pending surveys", () => {
    const html = renderToStaticMarkup(
      createElement(BackerSurveyBanner, { pendingSurveys: [], activeSurveyFilter: "all" })
    )
    expect(html).toBe("")
  })

  it("renders trimmed RefCode + min-h-11 px-3 text-sm print:hidden CopyButton and writes trimmed code to clipboard", async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
    const writeText = vi.fn(async (_value: string) => {})
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    })

    const items = [
      makePendingSurveyItem({
        id: "p-padded",
        referenceCode: "  GVPAD001  ",
        campaignTitle: "Boardgame Việt",
        tierTitle: "Bộ Bản Sớm",
      }),
      makePendingSurveyItem({
        id: "p-second",
        referenceCode: "GVPAID002",
        campaignTitle: "Sách Thiếu Nhi",
        tierTitle: null,
      }),
    ]

    try {
      container = document.createElement("div")
      document.body.append(container)
      root = createRoot(container)
      act(() => {
        root!.render(createElement(BackerSurveyBanner, { pendingSurveys: items, activeSurveyFilter: "all" }))
      })

      const rows = [...container.querySelectorAll("ul > li")]
      expect(rows).toHaveLength(2)

      const firstCode = rows[0]!.querySelector('span[translate="no"]')
      expect(firstCode?.textContent).toBe("GVPAD001")
      expect(firstCode?.parentElement?.className).toContain("min-w-0")
      expect(firstCode?.parentElement?.className).toContain("flex-wrap")

      const firstBtn = rows[0]!.querySelector<HTMLButtonElement>('button[type="button"]')!
      expect(firstBtn).not.toBeNull()
      for (const token of ["min-h-11", "px-3", "text-sm", "print:hidden"]) {
        expect(firstBtn.className).toContain(token)
      }
      expect(firstBtn.querySelector(".sr-only")?.textContent).toBe(" mã cam kết GVPAD001")
      expect(rows[0]!.textContent).toContain("· Bộ Bản Sớm")

      const secondBtn = rows[1]!.querySelector<HTMLButtonElement>('button[type="button"]')!
      expect(secondBtn.querySelector(".sr-only")?.textContent).toBe(" mã cam kết GVPAID002")

      await act(async () => {
        firstBtn.click()
        await Promise.resolve()
      })

      expect(writeText).toHaveBeenCalledTimes(1)
      expect(writeText).toHaveBeenCalledWith("GVPAD001")
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, "clipboard", originalClipboard)
      } else {
        Reflect.deleteProperty(navigator, "clipboard")
      }
    }
  })

  it("omits RefCode and CopyButton cleanly when reference_code is blank without leaving an orphaned separator", () => {
    const html = renderToStaticMarkup(
      createElement(BackerSurveyBanner, {
        pendingSurveys: [
          makePendingSurveyItem({
            id: "p-blank-with-tier",
            referenceCode: "   ",
            campaignTitle: "Dự án A",
            tierTitle: "Gói Tri Ân",
          }),
          makePendingSurveyItem({
            id: "p-blank-no-tier",
            referenceCode: "   ",
            campaignTitle: "Dự án B",
            tierTitle: null,
          }),
        ],
        activeSurveyFilter: "pending",
      })
    )
    const doc = new DOMParser().parseFromString(html, "text/html")
    const rows = [...doc.querySelectorAll("ul > li")]
    expect(rows).toHaveLength(2)

    expect(rows[0]!.querySelector('span[translate="no"]')).toBeNull()
    expect(rows[0]!.querySelector("button")).toBeNull()
    expect(rows[0]!.textContent).toContain("Gói Tri Ân")
    expect(rows[0]!.textContent).not.toContain("· Gói Tri Ân")

    expect(rows[1]!.querySelector('span[translate="no"]')).toBeNull()
    expect(rows[1]!.querySelector("button")).toBeNull()
    expect(rows[1]!.textContent).not.toContain("·")
  })
})
