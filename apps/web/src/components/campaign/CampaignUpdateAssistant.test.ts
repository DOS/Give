// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import { MarkdownEditorField } from "@/components/MarkdownEditorField"
import type { CampaignUpdateAiResponse } from "@/lib/campaign-update-assistant"

import { CAMPAIGN_UPDATE_ASSISTANT_SECTION_ID, CampaignUpdateAssistant } from "./CampaignUpdateAssistant"

const CAMPAIGN_ID = "11111111-1111-4111-8111-111111111111"

function makeValidAiResponse(overrides?: Partial<CampaignUpdateAiResponse>): CampaignUpdateAiResponse {
  return {
    ok: true,
    scope: "content_only",
    local: {
      score: 88,
      tier: "ready",
      checks: [
        {
          id: "title_clarity",
          labelVi: "Tiêu đề rõ ràng (5–200 ký tự)",
          detailVi: "Tiêu đề rõ ràng.",
          status: "pass",
          points: 15,
          maxPoints: 15,
        },
        {
          id: "body_substance",
          labelVi: "Nội dung chi tiết & cấu trúc dễ đọc",
          detailVi: "Nội dung đầy đặn.",
          status: "pass",
          points: 25,
          maxPoints: 25,
        },
        {
          id: "concrete_progress",
          labelVi: "Số liệu, ngày tháng hoặc kết quả cụ thể",
          detailVi: "Có số liệu cụ thể.",
          status: "pass",
          points: 20,
          maxPoints: 20,
        },
        {
          id: "milestone_or_next_step",
          labelVi: "Gắn mốc tiến độ & bước tiếp theo",
          detailVi: "Có kế hoạch bước tiếp theo.",
          status: "warn",
          points: 12,
          maxPoints: 20,
        },
        {
          id: "visibility_and_privacy",
          labelVi: "Bảo vệ dữ liệu cá nhân (NĐ 13) & phạm vi hiển thị",
          detailVi: "An toàn dữ liệu cá nhân.",
          status: "pass",
          points: 16,
          maxPoints: 20,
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
      visibilityHonestyNudgeVi: null,
      recommendedVisibility: "public",
    },
    coach: {
      provider: "dosclaw",
      model: "dosclaw-update-coach-v1",
      coachSummaryVi: "Bản cập nhật khá rõ ràng; nên bổ sung mốc thời gian dự kiến cho đợt bàn giao kế tiếp.",
      polishedTitle: "Báo cáo đợt 1: Đã trao 50 phần quà ngày 13/12/2026 tại xã Mường Tè",
      polishedBody:
        "## 1. Kết quả đã thực hiện\n- Ngày 13/12/2026: Đã trao 50 phần quà trị giá 15.000.000 đ tại Trường Tiểu học xã Mường Tè.\n\n## 2. Bước tiếp theo\n- Dự kiến tuần tới tiếp tục bàn giao đợt 2 và cập nhật chứng từ công khai.",
      recommendedVisibility: "public",
      topTipsVi: [
        "Ghi rõ ngày dự kiến thực hiện đợt 2 để người ủng hộ tiện theo dõi.",
        "Kiểm tra ảnh chứng từ đính kèm đã che số CCCD trước khi đăng.",
      ],
    },
    disclaimerVi: "Gợi ý biên tập chỉ mang tính tham khảo; người tổ chức chịu trách nhiệm nội dung trước khi đăng.",
    checkedAt: "2026-12-14T01:00:00.000Z",
    ...overrides,
  }
}

function setInputAndFire(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
  if (setter) setter.call(el, value)
  else el.value = value
  el.dispatchEvent(new Event("input", { bubbles: true }))
  el.dispatchEvent(new Event("change", { bubbles: true }))
}

function createHarness(options?: {
  canPublish?: boolean
  isOwner?: boolean
  campaignType?: "give" | "back"
  defaultVisibility?: "public" | "backers"
  fetchImpl?: typeof fetch
  milestones?: Array<{ title: string; targetAmountVnd?: string }>
}) {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const container = document.createElement("div")
  document.body.append(container)
  const root: Root = createRoot(container)
  const defaultVis = options?.defaultVisibility ?? "public"

  const element = createElement(
    "section",
    { id: "updates" },
    createElement(
      "div",
      null,
      createElement(CampaignUpdateAssistant, {
        campaignId: CAMPAIGN_ID,
        campaignType: options?.campaignType ?? "give",
        canPublish: options?.canPublish ?? true,
        isOwner: options?.isOwner ?? true,
        milestones: options?.milestones ?? [{ title: "Trao quà đợt 1 tại Mường Tè", targetAmountVnd: "15000000" }],
        fetchImpl: options?.fetchImpl,
      }),
      createElement(
        "form",
        { id: "update-create-form" },
        createElement("input", { id: "update_title", name: "title", defaultValue: "" }),
        createElement("input", {
          type: "radio",
          name: "visibility",
          value: "public",
          defaultChecked: defaultVis === "public",
        }),
        createElement("input", {
          type: "radio",
          name: "visibility",
          value: "backers",
          defaultChecked: defaultVis === "backers",
        }),
        createElement(MarkdownEditorField, {
          id: "update_body",
          name: "body",
          label: "Nội dung",
          defaultValue: "",
        })
      )
    )
  )

  return { container, root, element }
}

const cleanups: Array<() => void> = []

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.()
  }
  vi.restoreAllMocks()
})

describe("CampaignUpdateAssistant (DOS/Give#656)", () => {
  it("runs Layer 1 100% locally (zero network), shows masked-only PII, masks locally with VND/date/URL preservation, syncs MarkdownEditorField preview, and supports manual-edit-safe Undo", async () => {
    const fetchSpy = vi.fn<typeof fetch>()
    const { container, root, element } = createHarness({ fetchImpl: fetchSpy })
    cleanups.push(() => {
      act(() => root.unmount())
      container.remove()
    })

    await act(async () => {
      root.render(element)
    })

    const assistant = container.querySelector<HTMLElement>(`#${CAMPAIGN_UPDATE_ASSISTANT_SECTION_ID}`)!
    expect(assistant).not.toBeNull()

    // Strict DOM & DESIGN.md contracts inside #updates
    expect(assistant.querySelectorAll('button[type="submit"]')).toHaveLength(0)
    expect(assistant.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(assistant.querySelectorAll("ol")).toHaveLength(0)
    expect(assistant.querySelectorAll("details")).toHaveLength(0)
    expect(assistant.querySelectorAll("fieldset")).toHaveLength(0)
    expect(assistant.querySelectorAll(".card")).toHaveLength(0)
    expect(assistant.innerHTML).not.toContain("rounded-full")

    const titleEl = container.querySelector<HTMLInputElement>("#update_title")!
    const bodyEl = container.querySelector<HTMLTextAreaElement>("#update_body")!

    const rawPhone = "0912345678"
    const rawCccd = "079095001234"
    const rawEmail = "nguyenvana@gmail.com"
    const bodyWithPii = [
      "## Kết quả ngày 13/12/2026",
      "Đã chi 15.000.000 đ mua 50 phần quà cho học sinh xã Mường Tè.",
      `Liên hệ ${rawPhone}, CCCD ${rawCccd}, email ${rawEmail}.`,
      "Xem công khai tại https://give.vn/chien-dich/0912345678 và liên hệ hi@give.vn.",
    ].join("\n")

    await act(async () => {
      setInputAndFire(titleEl, `Trao quà đợt 1 liên hệ ${rawPhone}`)
      setInputAndFire(bodyEl, bodyWithPii)
    })

    // Zero network requests while typing
    expect(fetchSpy).not.toHaveBeenCalled()

    // PII banner renders masked samples ONLY (never raw phone/CCCD/email)
    const piiBanner = assistant.querySelector("[data-update-pii-banner]")!
    expect(piiBanner).not.toBeNull()
    expect(piiBanner.textContent).not.toContain(rawPhone)
    expect(piiBanner.textContent).not.toContain(rawCccd)
    expect(piiBanner.textContent).not.toContain(rawEmail)
    expect(piiBanner.textContent).toContain("****5678")
    expect(piiBanner.textContent).toContain("[đã che CCCD/CMND]")
    expect(piiBanner.textContent).toContain("[đã che email]")

    // Switch MarkdownEditorField to Preview tab first so we verify programmatic input syncs Preview live!
    const previewTab = container.querySelector<HTMLButtonElement>("#update_body_tab_preview")!
    await act(async () => {
      previewTab.click()
    })
    const previewPanel = container.querySelector<HTMLDivElement>("#update_body_panel_preview")!
    while (previewPanel.querySelector("[data-markdown-loading]")) {
      await act(async () => {
        await new Promise((resolveFn) => setTimeout(resolveFn, 10))
      })
    }
    expect(previewPanel.textContent).toContain(rawPhone)

    // 1-click browser-local PII mask
    const maskBtn = assistant.querySelector<HTMLButtonElement>("[data-update-mask-pii]")!
    expect(maskBtn).not.toBeNull()
    await act(async () => {
      maskBtn.click()
    })

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(titleEl.value).toContain("****5678")
    expect(titleEl.value).not.toContain(rawPhone)
    expect(bodyEl.value).toContain("15.000.000 đ")
    expect(bodyEl.value).toContain("13/12/2026")
    expect(bodyEl.value).toContain("https://give.vn/chien-dich/0912345678")
    expect(bodyEl.value).toContain("hi@give.vn")
    expect(bodyEl.value).not.toContain(rawCccd)
    expect(bodyEl.value).not.toContain(rawEmail)

    // Preview tab stayed 100% synced!
    expect(previewPanel.textContent).toContain("15.000.000 đ")
    expect(previewPanel.textContent).not.toContain(rawCccd)

    // PII warning disappears and Undo banner appears
    expect(assistant.querySelector("[data-update-pii-banner]")).toBeNull()
    const undoPiiBtn = assistant.querySelector<HTMLButtonElement>("[data-update-undo-pii]")!
    expect(undoPiiBtn).not.toBeNull()

    // Click Undo restores exact original text
    await act(async () => {
      undoPiiBtn.click()
    })
    expect(titleEl.value).toContain(rawPhone)
    expect(bodyEl.value).toContain(rawCccd)
    expect(assistant.querySelector("[data-update-pii-banner]")).not.toBeNull()

    // Mask again, then manually edit body -> Undo MUST clear immediately so manual edits are never clobbered
    await act(async () => {
      assistant.querySelector<HTMLButtonElement>("[data-update-mask-pii]")!.click()
    })
    expect(assistant.querySelector("[data-update-undo-pii]")).not.toBeNull()
    await act(async () => {
      setInputAndFire(bodyEl, `${bodyEl.value}\nGhi chú chỉnh tay của người tổ chức.`)
    })
    expect(assistant.querySelector("[data-update-undo-pii]")).toBeNull()
  })

  it("guards Vietnamese IME compositionstart/compositionend, expands checklist with button[aria-expanded], and never renders 'Đăng công khai' when !canPublish", async () => {
    const fetchSpy = vi.fn<typeof fetch>()
    const { container, root, element } = createHarness({
      canPublish: false,
      defaultVisibility: "backers",
      fetchImpl: fetchSpy,
    })
    cleanups.push(() => {
      act(() => root.unmount())
      container.remove()
    })

    await act(async () => {
      root.render(element)
    })

    const assistant = container.querySelector<HTMLElement>(`#${CAMPAIGN_UPDATE_ASSISTANT_SECTION_ID}`)!
    const titleEl = container.querySelector<HTMLInputElement>("#update_title")!
    const bodyEl = container.querySelector<HTMLTextAreaElement>("#update_body")!

    // Start IME composition — typing mid-composition must NOT trigger premature evaluation
    await act(async () => {
      titleEl.dispatchEvent(new Event("compositionstart", { bubbles: true }))
      titleEl.value = "Trao qua 0912345678"
      titleEl.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(assistant.querySelector("[data-update-pii-banner]")).toBeNull()

    // End IME composition — evaluation runs immediately
    await act(async () => {
      titleEl.dispatchEvent(new Event("compositionend", { bubbles: true }))
    })
    expect(assistant.querySelector("[data-update-pii-banner]")).not.toBeNull()

    // Trigger Decree 93 Art. 19 visibility honesty nudge under !canPublish
    await act(async () => {
      setInputAndFire(bodyEl, "Báo cáo giải ngân và sao kê đợt 1 ngày 13/12/2026 số tiền 10.000.000 đ.")
    })
    expect(assistant.querySelector("[data-update-visibility-nudge]")).not.toBeNull()

    // Expand checklist via button[aria-expanded]
    const toggleBtn = assistant.querySelector<HTMLButtonElement>("[data-update-checklist-toggle]")!
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false")
    await act(async () => {
      toggleBtn.click()
    })
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true")
    expect(assistant.querySelectorAll("[data-update-checklist] > li")).toHaveLength(5)

    // CRITICAL #updates contract when !canPublish: zero literal "Đăng công khai"
    expect(assistant.textContent).not.toContain("Đăng công khai")

    // Clicking local nudge switches visibility radio to public & offers manual-edit-safe Undo
    const publicRadio = container.querySelector<HTMLInputElement>('input[name="visibility"][value="public"]')!
    const backersRadio = container.querySelector<HTMLInputElement>('input[name="visibility"][value="backers"]')!
    expect(backersRadio.checked).toBe(true)

    await act(async () => {
      assistant.querySelector<HTMLButtonElement>("[data-update-nudge-apply-public]")!.click()
    })
    expect(publicRadio.checked).toBe(true)
    expect(assistant.querySelector("[data-update-nudge-undo-visibility]")).not.toBeNull()

    await act(async () => {
      assistant.querySelector<HTMLButtonElement>("[data-update-nudge-undo-visibility]")!.click()
    })
    expect(backersRadio.checked).toBe(true)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("supports explicit opt-in AI Coach with schema validation, independent Apply/Undo for title/body/visibility, and form reset cleanup", async () => {
    const aiResp = makeValidAiResponse()
    const fetchSpy = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(aiResp), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    )

    const { container, root, element } = createHarness({
      defaultVisibility: "backers",
      fetchImpl: fetchSpy,
    })
    cleanups.push(() => {
      act(() => root.unmount())
      container.remove()
    })

    await act(async () => {
      root.render(element)
    })

    const assistant = container.querySelector<HTMLElement>(`#${CAMPAIGN_UPDATE_ASSISTANT_SECTION_ID}`)!
    const formEl = container.querySelector<HTMLFormElement>("#update-create-form")!
    const titleEl = container.querySelector<HTMLInputElement>("#update_title")!
    const bodyEl = container.querySelector<HTMLTextAreaElement>("#update_body")!
    const publicRadio = container.querySelector<HTMLInputElement>('input[name="visibility"][value="public"]')!
    const backersRadio = container.querySelector<HTMLInputElement>('input[name="visibility"][value="backers"]')!

    // Empty draft click does NOT call fetch
    await act(async () => {
      assistant.querySelector<HTMLButtonElement>("[data-update-ai-run]")!.click()
    })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(assistant.querySelector("[data-update-ai-error]")?.textContent).toContain("Hãy nhập tiêu đề")

    // Type draft and run opt-in AI Coach
    await act(async () => {
      setInputAndFire(titleEl, "Cập nhật đợt 1")
      setInputAndFire(bodyEl, "Đã trao 50 phần quà ngày 13/12/2026 tại Mường Tè.")
    })

    await act(async () => {
      assistant.querySelector<HTMLButtonElement>("[data-update-ai-run]")!.click()
    })

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [url, init] = fetchSpy.mock.calls[0]
    expect(url).toBe("/api/campaigns/update-ai-check")
    expect(init?.method).toBe("POST")
    expect(init?.credentials).toBe("same-origin")
    expect(JSON.parse(String(init?.body))).toEqual({
      campaignId: CAMPAIGN_ID,
      title: "Cập nhật đợt 1",
      body: "Đã trao 50 phần quà ngày 13/12/2026 tại Mường Tè.",
      visibility: "backers",
      tone: "neutral",
    })

    expect(assistant.querySelector("[data-update-ai-results]")).not.toBeNull()
    expect(assistant.querySelector("[data-update-ai-provider]")?.textContent).toBe("Trợ lý AI Give")
    expect(assistant.textContent).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b/i)

    // Independent Apply for title, body, and visibility
    await act(async () => {
      assistant.querySelector<HTMLButtonElement>('[data-apply-update="title"]')!.click()
      assistant.querySelector<HTMLButtonElement>('[data-apply-update="body"]')!.click()
      assistant.querySelector<HTMLButtonElement>('[data-apply-update="visibility"]')!.click()
    })
    expect(titleEl.value).toBe(aiResp.coach.polishedTitle)
    expect(bodyEl.value).toBe(aiResp.coach.polishedBody)
    expect(publicRadio.checked).toBe(true)

    // Manual edit to title clears ONLY title Undo while keeping body & visibility Undo intact!
    await act(async () => {
      setInputAndFire(titleEl, "Tiêu đề tự sửa bởi người tổ chức")
    })
    expect(assistant.querySelector('[data-undo-update="title"]')).toBeNull()
    expect(assistant.querySelector('[data-undo-update="body"]')).not.toBeNull()
    expect(assistant.querySelector('[data-undo-update="visibility"]')).not.toBeNull()

    // Undo body & visibility independently
    await act(async () => {
      assistant.querySelector<HTMLButtonElement>('[data-undo-update="body"]')!.click()
      assistant.querySelector<HTMLButtonElement>('[data-undo-update="visibility"]')!.click()
    })
    expect(bodyEl.value).toBe("Đã trao 50 phần quà ngày 13/12/2026 tại Mường Tè.")
    expect(backersRadio.checked).toBe(true)
    expect(titleEl.value).toBe("Tiêu đề tự sửa bởi người tổ chức")

    // Form reset cleans up AI results, errors, Undo state, and local draft
    await act(async () => {
      formEl.reset()
      await Promise.resolve()
    })
    expect(assistant.querySelector("[data-update-ai-results]")).toBeNull()
    expect(assistant.querySelector("[data-update-score]")?.textContent).toBe("20/100")
  })

  it("handles AbortController cancel, stale responses, HTTP 401/403/413/429 Retry-After, and invalid response schema cleanly", async () => {
    let resolveFirst!: (resp: Response) => void
    let firstSignal: AbortSignal | undefined

    const fetchSpy = vi
      .fn<typeof fetch>()
      // 1st call: pending promise aborted via Cancel button
      .mockImplementationOnce((_url, init) => {
        firstSignal = init?.signal ?? undefined
        return new Promise<Response>((resolve) => {
          resolveFirst = resolve
        })
      })
      // 2nd call: 401
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: false, code: "UNAUTHORIZED", error: "Cần đăng nhập lại." }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        })
      )
      // 3rd call: 403
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: false, code: "FORBIDDEN", error: "Không có quyền." }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        })
      )
      // 4th call: 413
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: false, code: "PAYLOAD_TOO_LARGE", error: "Vượt quá 16 KB." }), {
          status: 413,
          headers: { "Content-Type": "application/json" },
        })
      )
      // 5th call: 429 without server message falls back to Retry-After header
      .mockResolvedValueOnce(
        new Response(JSON.stringify({}), {
          status: 429,
          headers: { "Content-Type": "application/json", "Retry-After": "45" },
        })
      )
      // 6th call: 429 global daily cap prefers server Vietnamese message over raw seconds
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            code: "RATE_LIMITED",
            error: "Hệ thống đã đạt hạn mức kiểm tra cập nhật AI trong ngày. Vui lòng thử lại vào ngày mai.",
          }),
          {
            status: 429,
            headers: { "Content-Type": "application/json", "Retry-After": "43200" },
          }
        )
      )
      // 7th call: malformed 200 JSON schema
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true, scope: "unexpected" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )

    const { container, root, element } = createHarness({ fetchImpl: fetchSpy })
    cleanups.push(() => {
      act(() => root.unmount())
      container.remove()
    })

    await act(async () => {
      root.render(element)
    })

    const assistant = container.querySelector<HTMLElement>(`#${CAMPAIGN_UPDATE_ASSISTANT_SECTION_ID}`)!
    const titleEl = container.querySelector<HTMLInputElement>("#update_title")!
    await act(async () => {
      setInputAndFire(titleEl, "Bản nháp kiểm tra lỗi")
    })

    const runBtn = assistant.querySelector<HTMLButtonElement>("[data-update-ai-run]")!

    // 1. Start and cancel via Hủy button; late resolution of aborted request MUST be ignored
    await act(async () => {
      runBtn.click()
    })
    const cancelBtn = assistant.querySelector<HTMLButtonElement>("[data-update-ai-cancel]")!
    expect(cancelBtn).not.toBeNull()
    await act(async () => {
      cancelBtn.click()
    })
    expect(firstSignal?.aborted).toBe(true)

    await act(async () => {
      resolveFirst(
        new Response(JSON.stringify(makeValidAiResponse()), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      await Promise.resolve()
    })
    expect(assistant.querySelector("[data-update-ai-results]")).toBeNull()

    // 2. 401
    await act(async () => {
      runBtn.click()
    })
    expect(assistant.querySelector("[data-update-ai-error]")?.textContent).toContain("Cần đăng nhập lại.")

    // 3. 403
    await act(async () => {
      runBtn.click()
    })
    expect(assistant.querySelector("[data-update-ai-error]")?.textContent).toContain("Không có quyền.")

    // 4. 413
    await act(async () => {
      runBtn.click()
    })
    expect(assistant.querySelector("[data-update-ai-error]")?.textContent).toContain("Vượt quá 16 KB.")

    // 5. 429 without server message falls back to Retry-After
    await act(async () => {
      runBtn.click()
    })
    expect(assistant.querySelector("[data-update-ai-error]")?.textContent).toContain("45 giây")

    // 6. 429 global daily cap prefers server Vietnamese message over raw Retry-After seconds
    await act(async () => {
      runBtn.click()
    })
    const dailyCapError = assistant.querySelector("[data-update-ai-error]")?.textContent ?? ""
    expect(dailyCapError).toContain("hạn mức")
    expect(dailyCapError).not.toContain("43200 giây")

    // 7. Malformed 200 schema rejected by CampaignUpdateAiResponseSchema.safeParse
    await act(async () => {
      runBtn.click()
    })
    expect(assistant.querySelector("[data-update-ai-results]")).toBeNull()
    expect(assistant.querySelector("[data-update-ai-error]")?.textContent).toContain("không đúng định dạng")
    expect(assistant.querySelector('[aria-live="polite"]')?.textContent).toContain("không đúng định dạng")
  })

  it("preserves PII mask Undo when editing an untouched field and preserves unscanned tail on oversized inputs", async () => {
    const fetchSpy = vi.fn<typeof fetch>()
    const { container, root, element } = createHarness({ fetchImpl: fetchSpy })
    cleanups.push(() => {
      act(() => root.unmount())
      container.remove()
    })

    await act(async () => {
      root.render(element)
    })

    const assistant = container.querySelector<HTMLElement>(`#${CAMPAIGN_UPDATE_ASSISTANT_SECTION_ID}`)!
    const titleEl = container.querySelector<HTMLInputElement>("#update_title")!
    const bodyEl = container.querySelector<HTMLTextAreaElement>("#update_body")!

    // Only body has PII; title is clean
    await act(async () => {
      setInputAndFire(titleEl, "Báo cáo đợt 1")
      setInputAndFire(bodyEl, "Liên hệ 0912345678 để nhận 50 phần quà ngày 13/12/2026.")
    })

    await act(async () => {
      assistant.querySelector<HTMLButtonElement>("[data-update-mask-pii]")!.click()
    })
    expect(bodyEl.value).toContain("****5678")
    expect(assistant.querySelector("[data-update-undo-pii]")).not.toBeNull()

    // Editing untouched title MUST NOT wipe body's PII mask Undo
    await act(async () => {
      setInputAndFire(titleEl, "Báo cáo đợt 1 (bổ sung tiêu đề)")
    })
    const undoBtn = assistant.querySelector<HTMLButtonElement>("[data-update-undo-pii]")!
    expect(undoBtn).not.toBeNull()

    // Clicking Undo restores body ONLY and keeps the organizer's edited title intact
    await act(async () => {
      undoBtn.click()
    })
    expect(bodyEl.value).toContain("0912345678")
    expect(titleEl.value).toBe("Báo cáo đợt 1 (bổ sung tiêu đề)")

    // Oversized >240-char title: masking PII inside first 240 chars preserves unscanned tail
    const oversizedTail = "DUOI-KHONG-BI-CAT-2026"
    const oversizedTitle = `Liên hệ 0987654321 ${"a".repeat(235)} ${oversizedTail}`
    await act(async () => {
      setInputAndFire(titleEl, oversizedTitle)
      setInputAndFire(bodyEl, "Nội dung sạch.")
    })
    await act(async () => {
      assistant.querySelector<HTMLButtonElement>("[data-update-mask-pii]")!.click()
    })
    expect(titleEl.value).toContain("****4321")
    expect(titleEl.value).not.toContain("0987654321")
    expect(titleEl.value.endsWith(oversizedTail)).toBe(true)
    expect(fetchSpy).not.toHaveBeenCalled()

    const tierBadge = assistant.querySelector("[data-update-tier]")!
    expect(tierBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(tierBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(tierBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
  })
})
