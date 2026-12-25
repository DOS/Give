// @vitest-environment happy-dom
import { act, createElement, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import type { ClosingImpactAiResponse, ClosingImpactLedgerSnapshot } from "@/lib/closing-impact-assistant"
import type { ImpactHighlight } from "@/lib/transparency"

import { CLOSING_IMPACT_ASSISTANT_SECTION_ID, ClosingImpactAssistant } from "./ClosingImpactAssistant"

const CAMPAIGN_ID = "11111111-1111-4111-8111-111111111111"

function makeLedgerSnapshot(overrides?: Partial<ClosingImpactLedgerSnapshot>): ClosingImpactLedgerSnapshot {
  return {
    asset: "VND",
    paidVnd: "50000000",
    otherInVnd: "0",
    disbursedVnd: "45000000",
    unexplainedOutVnd: "0",
    unexplainedOutCount: 0,
    refundedVnd: "2000000",
    ...overrides,
  }
}

function makeValidAiResponse(overrides?: Partial<ClosingImpactAiResponse>): ClosingImpactAiResponse {
  return {
    ok: true,
    scope: "owner",
    local: {
      scope: "owner",
      score: 90,
      tier: "ready",
      checks: [
        {
          id: "financial_reconciliation",
          labelVi: "Đối soát thu–chi công khai (NĐ 93)",
          detailVi: "Sổ cái công khai khớp chính xác từng đồng.",
          status: "pass",
          points: 25,
          maxPoints: 25,
          articleRef: "Điều 19 NĐ 93/2021",
        },
        {
          id: "impact_metrics_highlights",
          labelVi: "Chỉ số tác động nổi bật (1–10 mục)",
          detailVi: "Đã có 3 chỉ số nổi bật định lượng.",
          status: "pass",
          points: 25,
          maxPoints: 25,
        },
        {
          id: "milestone_execution_proof",
          labelVi: "Hoàn thành mốc & minh chứng giải ngân",
          detailVi: "Đã dẫn chiếu chứng từ và mốc hoàn thành.",
          status: "pass",
          points: 20,
          maxPoints: 20,
        },
        {
          id: "narrative_and_gratitude",
          labelVi: "Nội dung tổng kết & lời tri ân (>= 150 ký tự)",
          detailVi: "Nội dung đầy đặn và có lời tri ân.",
          status: "warn",
          points: 10,
          maxPoints: 15,
        },
        {
          id: "privacy_decree13_cleanliness",
          labelVi: "An toàn dữ liệu cá nhân (NĐ 13/2023)",
          detailVi: "Không phát hiện dữ liệu cá nhân cần che.",
          status: "pass",
          points: 15,
          maxPoints: 15,
          articleRef: "NĐ 13/2023/NĐ-CP",
        },
      ],
      pii: {
        findings: [],
        hasHighSeverityPii: false,
        hasOffPlatformSolicitation: false,
        totalMatches: 0,
        redactableMatches: 0,
      },
      reconciliation: null,
    },
    coach: {
      provider: "dosclaw",
      model: "dosclaw-impact-coach-v1",
      coachSummaryVi: "Báo cáo tổng kết rõ ràng; bạn có thể áp dụng khung đề xuất để bổ sung đầy đủ lời tri ân.",
      suggestedOutlineVi:
        "## 1. Tổng hợp tài chính công khai\n- Tổng tiếp nhận: 50.000.000 đ.\n- Đã giải ngân: 45.000.000 đ (100% có chứng từ).\n\n## 2. Kết quả & lời tri ân\nChân thành cảm ơn quý nhà hảo tâm đã đồng hành xây dựng 3 phòng học cho 120 học sinh.",
      suggestedHighlights: [
        { label: "Tổng tiếp nhận công khai", value: "50.000.000 đ" },
        { label: "Học sinh thụ hưởng", value: "120 em" },
        { label: "Phòng học hoàn thành", value: "3 phòng" },
      ],
      topTipsVi: [
        "Gắn liên kết trang báo cáo NĐ 93 để người ủng hộ đối chiếu sao kê nhanh.",
        "Kiểm tra lại ảnh chứng từ bàn giao đã che CCCD trước khi công bố.",
      ],
      shareableThankYouVi:
        'Lời tri ân & Báo cáo tổng kết chiến dịch "Xây phòng học vùng cao"\nXem báo cáo: https://give.vn/chien-dich/xay-phong-hoc/bao-cao',
    },
    disclaimerVi: "Kết quả gợi ý chỉ mang tính tham khảo; người tổ chức chịu trách nhiệm trước khi công bố.",
    checkedAt: "2026-12-14T02:00:00.000Z",
    ...overrides,
  }
}

interface HarnessController {
  setSummary: (next: string) => void
  setHighlights: (next: ImpactHighlight[]) => void
  setComposing: (next: boolean) => void
  getSummary: () => string
  getHighlights: () => ImpactHighlight[]
}

function mountAssistant(options?: {
  initialSummary?: string
  initialHighlights?: ImpactHighlight[]
  isOwner?: boolean
  ledgerSnapshot?: ClosingImpactLedgerSnapshot | null
  campaignType?: "give" | "back"
  campaignTitle?: string
  campaignSlug?: string
  origin?: string
  milestones?: Array<{ title: string; targetAmountVnd?: string }>
  fetchImpl?: typeof fetch
}) {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const container = document.createElement("div")
  document.body.append(container)
  const root: Root = createRoot(container)

  const stateRef = {
    summary: options?.initialSummary ?? "",
    highlights: options?.initialHighlights ?? [{ label: "", value: "" }],
  }

  let controller!: HarnessController

  function Wrapper() {
    const [summary, setSummaryState] = useState(stateRef.summary)
    const [highlights, setHighlightsState] = useState<ImpactHighlight[]>(stateRef.highlights)
    const [isComposing, setIsComposing] = useState(false)

    stateRef.summary = summary
    stateRef.highlights = highlights

    controller = {
      setSummary: (next) => setSummaryState(next),
      setHighlights: (next) => setHighlightsState(next),
      setComposing: (next) => setIsComposing(next),
      getSummary: () => stateRef.summary,
      getHighlights: () => stateRef.highlights,
    }

    return createElement(ClosingImpactAssistant, {
      campaignId: CAMPAIGN_ID,
      campaignTitle: options?.campaignTitle ?? "Xây phòng học vùng cao",
      campaignSlug: options?.campaignSlug ?? "xay-phong-hoc",
      campaignType: options?.campaignType ?? "give",
      isOwner: options?.isOwner ?? true,
      ledgerSnapshot: options?.ledgerSnapshot ?? makeLedgerSnapshot(),
      milestones: options?.milestones ?? [{ title: "Bàn giao 3 phòng học tại Mường Tè", targetAmountVnd: "45000000" }],
      origin: options?.origin ?? "https://give.vn",
      summary,
      highlights,
      isComposing,
      onChangeSummary: (next) => setSummaryState(next),
      onChangeHighlights: (next) => setHighlightsState(next),
      fetchImpl: options?.fetchImpl,
    })
  }

  act(() => {
    root.render(createElement(Wrapper))
  })

  return {
    container,
    root,
    getController: () => controller,
    unmount: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
}

const cleanups: Array<() => void> = []

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.()
  }
  vi.restoreAllMocks()
})

describe("ClosingImpactAssistant (DOS/Give#664)", () => {
  it("runs Layer 1 100% locally (zero network), enforces DOM/DESIGN.md contracts, masks PII across summary & highlights with oversized-tail preservation, and performs per-field manual-edit-safe Undo", async () => {
    const fetchSpy = vi.fn<typeof fetch>()
    const rawPhone1 = "0912345678"
    const rawPhone2 = "0987654321"
    const rawCccd = "079095001234"
    const rawEmail = "nguyenvana@gmail.com"

    const initialSummary = [
      "## Kết quả ngày 13/12/2026",
      "Đã giải ngân 45.000.000 đ hoàn thành 3 phòng học.",
      `Liên hệ phụ trách ${rawPhone1}, CCCD ${rawCccd}, email ${rawEmail}.`,
      "Xem sao kê tại https://give.vn/chien-dich/0912345678 và liên hệ hi@give.vn.",
    ].join("\n")

    const initialHighlights: ImpactHighlight[] = [
      { label: "Đầu mối bàn giao", value: `Anh Nam - ${rawPhone2}` },
      { label: `Phụ trách ${rawEmail}`, value: "120 học sinh" },
    ]

    const harness = mountAssistant({
      initialSummary,
      initialHighlights,
      fetchImpl: fetchSpy,
    })
    cleanups.push(harness.unmount)

    const assistant = harness.container.querySelector<HTMLElement>(`#${CLOSING_IMPACT_ASSISTANT_SECTION_ID}`)!
    expect(assistant).not.toBeNull()
    expect(assistant.getAttribute("data-impact-assistant-scope")).toBe("owner")

    // Zero network calls in Layer 1
    expect(fetchSpy).not.toHaveBeenCalled()

    // Strict DOM & DESIGN.md invariants
    expect(assistant.querySelectorAll('button[type="submit"]')).toHaveLength(0)
    expect(assistant.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(assistant.querySelectorAll("textarea")).toHaveLength(0)
    expect(assistant.querySelectorAll("ol")).toHaveLength(0)
    expect(assistant.querySelectorAll("details")).toHaveLength(0)
    expect(assistant.querySelectorAll("fieldset")).toHaveLength(0)
    expect(assistant.querySelectorAll(".card")).toHaveLength(0)
    expect(assistant.innerHTML).not.toContain("rounded-full")
    expect(assistant.textContent).not.toContain("Lưu bản nháp")

    // PII banner renders masked samples ONLY across summary & highlights (never raw PII)
    const piiBanner = assistant.querySelector("[data-impact-pii-banner]")!
    expect(piiBanner).not.toBeNull()
    expect(piiBanner.textContent).not.toContain(rawPhone1)
    expect(piiBanner.textContent).not.toContain(rawPhone2)
    expect(piiBanner.textContent).not.toContain(rawCccd)
    expect(piiBanner.textContent).not.toContain(rawEmail)
    expect(piiBanner.textContent).toContain("****5678")
    expect(piiBanner.textContent).toContain("****4321")
    expect(piiBanner.textContent).toContain("[đã che CCCD/CMND]")
    expect(piiBanner.textContent).toContain("[đã che email]")
    expect(piiBanner.textContent).toContain("Nội dung báo cáo")
    expect(piiBanner.textContent).toContain("Giá trị chỉ số #1")
    expect(piiBanner.textContent).toContain("Tiêu đề chỉ số #2")

    // 1-click browser-local PII mask
    await act(async () => {
      assistant.querySelector<HTMLButtonElement>("[data-impact-mask-pii]")!.click()
    })

    expect(fetchSpy).not.toHaveBeenCalled()
    const maskedSummary = harness.getController().getSummary()
    const maskedHighlights = harness.getController().getHighlights()

    expect(maskedSummary).toContain("45.000.000 đ")
    expect(maskedSummary).toContain("13/12/2026")
    expect(maskedSummary).toContain("https://give.vn/chien-dich/0912345678")
    expect(maskedSummary).toContain("hi@give.vn")
    expect(maskedSummary).toContain("Liên hệ phụ trách ****5678")
    expect(maskedSummary).not.toContain(`Liên hệ phụ trách ${rawPhone1}`)
    expect(maskedSummary).not.toContain(rawCccd)
    expect(maskedSummary).not.toContain(rawEmail)
    expect(maskedHighlights[0]?.value).toContain("****4321")
    expect(maskedHighlights[0]?.value).not.toContain(rawPhone2)
    expect(maskedHighlights[1]?.label).toContain("[đã che email]")
    expect(maskedHighlights[1]?.label).not.toContain(rawEmail)
    expect(assistant.querySelector("[data-impact-pii-banner]")).toBeNull()
    expect(assistant.querySelector("[data-impact-undo-pii]")).not.toBeNull()

    // Per-field manual-edit-safe Undo: manually edit `summary` ONLY -> Undo MUST restore
    // unchanged masked highlights WITHOUT clobbering the manually edited `summary`!
    const manuallyEditedSummary = `${maskedSummary}\nGhi chú chỉnh tay của người tổ chức.`
    await act(async () => {
      harness.getController().setSummary(manuallyEditedSummary)
    })
    const undoBtnAfterSummaryEdit = assistant.querySelector<HTMLButtonElement>("[data-impact-undo-pii]")
    expect(undoBtnAfterSummaryEdit).not.toBeNull()

    await act(async () => {
      undoBtnAfterSummaryEdit!.click()
    })
    expect(harness.getController().getSummary()).toBe(manuallyEditedSummary)
    expect(harness.getController().getHighlights()[0]?.value).toBe(`Anh Nam - ${rawPhone2}`)
    expect(harness.getController().getHighlights()[1]?.label).toBe(`Phụ trách ${rawEmail}`)
    expect(assistant.querySelector("[data-impact-undo-pii]")).toBeNull()

    // Mask again, then manually edit ALL masked fields -> Undo banner MUST disappear cleanly
    await act(async () => {
      harness.getController().setSummary(`Liên hệ ${rawPhone1}`)
      harness.getController().setHighlights([{ label: "Đầu mối", value: rawPhone2 }])
    })
    await act(async () => {
      assistant.querySelector<HTMLButtonElement>("[data-impact-mask-pii]")!.click()
    })
    expect(assistant.querySelector("[data-impact-undo-pii]")).not.toBeNull()
    await act(async () => {
      harness.getController().setSummary("Nội dung tự sửa hoàn toàn")
      harness.getController().setHighlights([{ label: "Đầu mối", value: "Ban điều phối" }])
    })
    expect(assistant.querySelector("[data-impact-undo-pii]")).toBeNull()

    // Oversized tail preservation (>20,000 chars summary & >120 chars highlight value)
    const summaryTail = "DUOI-SUMMARY-KHONG-BI-CAT-2026"
    const oversizedSummary = `Liên hệ ${rawPhone1} ${"a".repeat(20_010)} ${summaryTail}`
    const highlightTail = "DUOI-HIGHLIGHT-2026"
    const oversizedHighlightValue = `SĐT ${rawPhone2} ${"b".repeat(120)} ${highlightTail}`

    await act(async () => {
      harness.getController().setSummary(oversizedSummary)
      harness.getController().setHighlights([{ label: "Liên hệ", value: oversizedHighlightValue }])
    })
    await act(async () => {
      assistant.querySelector<HTMLButtonElement>("[data-impact-mask-pii]")!.click()
    })
    expect(harness.getController().getSummary()).toContain("****5678")
    expect(harness.getController().getSummary()).not.toContain(rawPhone1)
    expect(harness.getController().getSummary().endsWith(summaryTail)).toBe(true)
    expect(harness.getController().getHighlights()[0]?.value).toContain("****4321")
    expect(harness.getController().getHighlights()[0]?.value).not.toContain(rawPhone2)
    expect(harness.getController().getHighlights()[0]?.value.endsWith(highlightTail)).toBe(true)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("defers live PII scanning during Vietnamese Telex/VNI IME composition and resumes immediately on compositionend", async () => {
    const harness = mountAssistant({
      initialSummary: "Báo cáo tổng kết sạch sẽ.",
      initialHighlights: [{ label: "Phòng học", value: "3 phòng" }],
    })
    cleanups.push(harness.unmount)

    const assistant = harness.container.querySelector<HTMLElement>(`#${CLOSING_IMPACT_ASSISTANT_SECTION_ID}`)!
    expect(assistant.querySelector("[data-impact-pii-banner]")).toBeNull()

    // Start IME composition & type raw phone mid-composition -> deferred!
    await act(async () => {
      harness.getController().setComposing(true)
      harness.getController().setSummary("Báo cáo tổng kết liên hệ 0912345678")
    })
    expect(assistant.querySelector("[data-impact-pii-banner]")).toBeNull()

    // End IME composition -> scanned immediately!
    await act(async () => {
      harness.getController().setComposing(false)
    })
    expect(assistant.querySelector("[data-impact-pii-banner]")).not.toBeNull()
    expect(assistant.querySelector("[data-impact-pii-banner]")?.textContent).toContain("****5678")
  })

  it("renders exact BigInt reconciliation strip for owner (including > MAX_SAFE_INTEGER & unexplained warning) and strictly isolates #264 content_only editor", async () => {
    // 1. Owner with large BigInt values (> Number.MAX_SAFE_INTEGER)
    const ownerHarness = mountAssistant({
      isOwner: true,
      ledgerSnapshot: makeLedgerSnapshot({
        paidVnd: "10000000000000000", // 10^16 > Number.MAX_SAFE_INTEGER
        disbursedVnd: "8500000000000000",
        refundedVnd: "500000000000000",
        unexplainedOutVnd: "0",
        unexplainedOutCount: 0,
      }),
    })
    cleanups.push(ownerHarness.unmount)

    const ownerEl = ownerHarness.container.querySelector<HTMLElement>(`#${CLOSING_IMPACT_ASSISTANT_SECTION_ID}`)!
    expect(ownerEl.getAttribute("data-impact-assistant-scope")).toBe("owner")
    expect(ownerEl.querySelector("[data-impact-editor-badge]")).toBeNull()
    expect(ownerEl.querySelector("[data-impact-editor-notice]")).toBeNull()

    const strip = ownerEl.querySelector("[data-impact-reconciliation-strip]")!
    expect(strip).not.toBeNull()
    expect(strip.querySelector("[data-impact-reconciliation-status='reconciled']")).not.toBeNull()
    expect(strip.querySelector("[data-impact-rec-paid]")?.textContent).toBe("10.000.000.000.000.000\u00a0₫")
    expect(strip.querySelector("[data-impact-rec-disbursed]")?.textContent).toBe("8.500.000.000.000.000\u00a0₫")
    expect(strip.querySelector("[data-impact-rec-refunded]")?.textContent).toBe("500.000.000.000.000\u00a0₫")
    expect(strip.querySelector("[data-impact-rec-remaining]")?.textContent).toBe("1.000.000.000.000.000\u00a0₫")
    expect(strip.querySelector("[data-impact-rec-explained]")?.textContent).toBe("100%")
    expect(strip.querySelector<HTMLAnchorElement>("[data-impact-report-public-link]")?.getAttribute("href")).toBe(
      "/chien-dich/xay-phong-hoc/bao-cao"
    )

    // Collapsible 5-check breakdown via button[aria-expanded]
    const toggleBtn = ownerEl.querySelector<HTMLButtonElement>("[data-impact-checklist-toggle]")!
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false")
    await act(async () => {
      toggleBtn.click()
    })
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true")
    expect(ownerEl.querySelectorAll("[data-impact-checklist] > li")).toHaveLength(5)

    // 2. Owner with unexplained disbursements -> capped <= 99% & warning note
    const unexplainedHarness = mountAssistant({
      isOwner: true,
      ledgerSnapshot: makeLedgerSnapshot({
        paidVnd: "100000000",
        disbursedVnd: "100000000",
        refundedVnd: "0",
        unexplainedOutVnd: "100000",
        unexplainedOutCount: 2,
      }),
    })
    cleanups.push(unexplainedHarness.unmount)
    const unexplainedStrip = unexplainedHarness.container.querySelector("[data-impact-reconciliation-strip]")!
    expect(unexplainedStrip.querySelector("[data-impact-reconciliation-status='unexplained']")).not.toBeNull()
    expect(unexplainedStrip.querySelector("[data-impact-rec-explained]")?.textContent).toBe("99%")
    expect(unexplainedStrip.querySelector("[data-impact-rec-unexplained-note]")?.textContent).toContain("2")

    // 3. #264 Co-organizer editor -> strictly content_only even if ledgerSnapshot prop were passed
    const editorHarness = mountAssistant({
      isOwner: false,
      ledgerSnapshot: makeLedgerSnapshot({ paidVnd: "77777777", disbursedVnd: "66666666" }),
    })
    cleanups.push(editorHarness.unmount)

    const editorEl = editorHarness.container.querySelector<HTMLElement>(`#${CLOSING_IMPACT_ASSISTANT_SECTION_ID}`)!
    expect(editorEl.getAttribute("data-impact-assistant-scope")).toBe("content_only")
    expect(editorEl.querySelector("[data-impact-editor-badge]")?.textContent).toBe("Đồng tổ chức")
    expect(editorEl.querySelector("[data-impact-editor-notice]")?.textContent).toContain("người tổ chức chính")
    expect(editorEl.querySelector("[data-impact-reconciliation-strip]")).toBeNull()
    expect(editorEl.textContent).not.toContain("77.777.777")
    expect(editorEl.textContent).not.toContain("66.666.666")

    // Editor shareable thank-you summary ALSO omits financial totals
    await act(async () => {
      editorEl.querySelector<HTMLButtonElement>("[data-impact-shareable-toggle]")!.click()
    })
    const editorPreview = editorEl.querySelector("[data-impact-shareable-preview]")!.textContent ?? ""
    expect(editorPreview).not.toContain("77.777.777")
    expect(editorPreview).not.toContain("Tổng hợp tài chính")
    expect(editorPreview).toContain("https://give.vn/chien-dich/xay-phong-hoc")
    expect(editorPreview).toContain("https://give.vn/chien-dich/xay-phong-hoc/bao-cao")
  })

  it("supports explicit opt-in AI Coach with tone selector, schema validation, independent manual-edit-safe Apply/Undo for summary & highlights, AbortController cancel, and HTTP 401/403/413/429 handling", async () => {
    let resolveFirst!: (resp: Response) => void
    let firstSignal: AbortSignal | undefined
    const aiResp = makeValidAiResponse()

    const fetchSpy = vi
      .fn<typeof fetch>()
      // 1st call: pending promise aborted via Cancel button
      .mockImplementationOnce((_url, init) => {
        firstSignal = init?.signal ?? undefined
        return new Promise<Response>((resolve) => {
          resolveFirst = resolve
        })
      })
      // 2nd call: valid 200 response
      .mockResolvedValueOnce(
        new Response(JSON.stringify(aiResp), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      // 3rd call: 401
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: false, code: "UNAUTHORIZED", error: "Cần đăng nhập lại." }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        })
      )
      // 4th call: 403
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: false, code: "FORBIDDEN", error: "Không có quyền." }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        })
      )
      // 5th call: 413
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: false, code: "PAYLOAD_TOO_LARGE", error: "Vượt quá 16 KB." }), {
          status: 413,
          headers: { "Content-Type": "application/json" },
        })
      )
      // 6th call: 429 without server message falls back to Retry-After header
      .mockResolvedValueOnce(
        new Response(JSON.stringify({}), {
          status: 429,
          headers: { "Content-Type": "application/json", "Retry-After": "42" },
        })
      )
      // 7th call: 429 global daily cap prefers server Vietnamese message over raw seconds
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            code: "RATE_LIMITED",
            error: "Hệ thống đã đạt hạn mức kiểm tra báo cáo tác động AI trong ngày. Vui lòng thử lại vào ngày mai.",
          }),
          {
            status: 429,
            headers: { "Content-Type": "application/json", "Retry-After": "43200" },
          }
        )
      )
      // 8th call: malformed 200 JSON schema
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true, scope: "invalid_scope" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )

    const harness = mountAssistant({
      initialSummary: "Bản nháp tổng kết ban đầu.",
      initialHighlights: [{ label: "Phòng học", value: "2 phòng" }],
      fetchImpl: fetchSpy,
    })
    cleanups.push(harness.unmount)

    const assistant = harness.container.querySelector<HTMLElement>(`#${CLOSING_IMPACT_ASSISTANT_SECTION_ID}`)!
    expect(fetchSpy).not.toHaveBeenCalled()

    const toneSelect = assistant.querySelector<HTMLSelectElement>("[data-impact-ai-tone]")!
    const runBtn = assistant.querySelector<HTMLButtonElement>("[data-impact-ai-run]")!

    // Switch tone to "formal"
    await act(async () => {
      toneSelect.value = "formal"
      toneSelect.dispatchEvent(new Event("change", { bubbles: true }))
    })

    // 1. Start and cancel via Hủy button; late resolution MUST be ignored
    await act(async () => {
      runBtn.click()
    })
    const cancelBtn = assistant.querySelector<HTMLButtonElement>("[data-impact-ai-cancel]")!
    expect(cancelBtn).not.toBeNull()
    await act(async () => {
      cancelBtn.click()
    })
    expect(firstSignal?.aborted).toBe(true)
    await act(async () => {
      resolveFirst(
        new Response(JSON.stringify(aiResp), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      await Promise.resolve()
    })
    expect(assistant.querySelector("[data-impact-ai-results]")).toBeNull()

    // 2. Successful opt-in AI Coach call
    await act(async () => {
      runBtn.click()
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    const [url, init] = fetchSpy.mock.calls[1]!
    expect(url).toBe("/api/campaigns/impact-report-ai-check")
    expect(init?.method).toBe("POST")
    expect(init?.credentials).toBe("same-origin")
    expect(JSON.parse(String(init?.body))).toEqual({
      campaignId: CAMPAIGN_ID,
      summary: "Bản nháp tổng kết ban đầu.",
      highlights: [{ label: "Phòng học", value: "2 phòng" }],
      tone: "formal",
    })

    expect(assistant.querySelector("[data-impact-ai-results]")).not.toBeNull()
    const providerBadge = assistant.querySelector("[data-impact-ai-provider]")!
    expect(providerBadge.textContent).toBe("Trợ lý AI Give")
    expect(providerBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(providerBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    const tierBadge = assistant.querySelector("[data-impact-tier]")!
    expect(tierBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(tierBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    const recBadge = assistant.querySelector("[data-impact-reconciliation-status]")!
    expect(recBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(recBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(assistant.textContent).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b/i)

    // Never auto-overwrites user inputs before explicit Apply click
    expect(harness.getController().getSummary()).toBe("Bản nháp tổng kết ban đầu.")
    expect(harness.getController().getHighlights()).toEqual([{ label: "Phòng học", value: "2 phòng" }])

    // Independent Apply for summary & highlights
    await act(async () => {
      assistant.querySelector<HTMLButtonElement>('[data-apply-impact="summary"]')!.click()
      assistant.querySelector<HTMLButtonElement>('[data-apply-impact="highlights"]')!.click()
    })
    expect(harness.getController().getSummary()).toBe(aiResp.coach.suggestedOutlineVi)
    expect(harness.getController().getHighlights()).toEqual(aiResp.coach.suggestedHighlights)

    // Manual edit to summary clears ONLY summary Undo while keeping highlights Undo intact!
    await act(async () => {
      harness.getController().setSummary("Nội dung người tổ chức tự sửa lại.")
    })
    expect(assistant.querySelector('[data-undo-impact="summary"]')).toBeNull()
    expect(assistant.querySelector('[data-undo-impact="highlights"]')).not.toBeNull()

    // Undo highlights restores previous highlights while preserving manually edited summary!
    await act(async () => {
      assistant.querySelector<HTMLButtonElement>('[data-undo-impact="highlights"]')!.click()
    })
    expect(harness.getController().getHighlights()).toEqual([{ label: "Phòng học", value: "2 phòng" }])
    expect(harness.getController().getSummary()).toBe("Nội dung người tổ chức tự sửa lại.")

    // 3-7. HTTP 401, 403, 413, 429 Retry-After, malformed 200 schema
    await act(async () => {
      runBtn.click()
    })
    expect(assistant.querySelector("[data-impact-ai-error]")?.textContent).toContain("Cần đăng nhập lại.")

    await act(async () => {
      runBtn.click()
    })
    expect(assistant.querySelector("[data-impact-ai-error]")?.textContent).toContain("Không có quyền.")

    await act(async () => {
      runBtn.click()
    })
    expect(assistant.querySelector("[data-impact-ai-error]")?.textContent).toContain("Vượt quá 16 KB.")

    await act(async () => {
      runBtn.click()
    })
    expect(assistant.querySelector("[data-impact-ai-error]")?.textContent).toContain("42 giây")

    await act(async () => {
      runBtn.click()
    })
    const dailyCapError = assistant.querySelector("[data-impact-ai-error]")?.textContent ?? ""
    expect(dailyCapError).toContain("hạn mức")
    expect(dailyCapError).not.toContain("43200 giây")

    await act(async () => {
      runBtn.click()
    })
    expect(assistant.querySelector("[data-impact-ai-error]")?.textContent).toContain("không đúng định dạng")
    expect(assistant.querySelector('[aria-live="polite"]')?.textContent).toContain("không đúng định dạng")
  })

  it("generates PII-safe Shareable Thank-You Summary with verified BigInt totals and 1-click clipboard Copy + aria-live confirmation", async () => {
    const writeTextSpy = vi.fn(async (_text: string) => {})
    const prevClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard")
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: writeTextSpy },
    })

    try {
      const fetchSpy = vi.fn<typeof fetch>()
      const harness = mountAssistant({
        isOwner: true,
        initialHighlights: [{ label: "Liên hệ 0912345678", value: "120 học sinh" }],
        ledgerSnapshot: makeLedgerSnapshot({
          paidVnd: "50000000",
          disbursedVnd: "45000000",
          refundedVnd: "2000000",
        }),
        fetchImpl: fetchSpy,
      })
      cleanups.push(harness.unmount)

      const assistant = harness.container.querySelector<HTMLElement>(`#${CLOSING_IMPACT_ASSISTANT_SECTION_ID}`)!

      // Toggle preview
      const previewToggle = assistant.querySelector<HTMLButtonElement>("[data-impact-shareable-toggle]")!
      expect(previewToggle.getAttribute("aria-expanded")).toBe("false")
      await act(async () => {
        previewToggle.click()
      })
      expect(previewToggle.getAttribute("aria-expanded")).toBe("true")

      const previewText = assistant.querySelector("[data-impact-shareable-preview]")!.textContent ?? ""
      expect(previewText).toContain("50.000.000\u00a0₫")
      expect(previewText).toContain("45.000.000\u00a0₫")
      expect(previewText).toContain("120 học sinh")
      expect(previewText).not.toContain("0912345678")
      expect(previewText).toContain("https://give.vn/chien-dich/xay-phong-hoc")
      expect(previewText).toContain("https://give.vn/chien-dich/xay-phong-hoc/bao-cao")

      // 1-click Copy
      const copyBtn = assistant.querySelector<HTMLButtonElement>("[data-impact-copy-thankyou]")!
      await act(async () => {
        copyBtn.click()
      })
      expect(writeTextSpy).toHaveBeenCalledTimes(1)
      expect(writeTextSpy).toHaveBeenCalledWith(previewText)
      expect(copyBtn.textContent).toContain("Đã sao chép")
      expect(assistant.querySelector('[aria-live="polite"]')?.textContent).toContain("Đã sao chép")
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      if (prevClipboard) {
        Object.defineProperty(navigator, "clipboard", prevClipboard)
      }
    }
  })
})
