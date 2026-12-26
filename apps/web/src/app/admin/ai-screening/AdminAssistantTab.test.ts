// @vitest-environment happy-dom
/**
 * Covers Give v23 Phase 2C: Admin DOS Claw Investigation Assistant
 * (`AdminAssistantTab` + `AiScreeningWorkbench` integration, DOS/Give#576):
 * - Non-PII context prompt builder & Decree 13 PII scrubber (never emits raw
 *   phone, full bank account, email, CCCD, or reporter identity/UUID).
 * - Standalone `AdminAssistantTab` rendering (`mode="admin"`, secondary send
 *   button, exact Decree 13 scope notice, linked campaign context pill, reset).
 * - Workbench 3-tab keyboard navigation (`ArrowRight`/`ArrowLeft`/`Home`/`End`),
 *   one-tap `"Hỏi DOS Claw về chiến dịch này"` from pending & screened campaign
 *   results, session creation with `campaignId`, clearing campaign context,
 *   zero nested `.card .card`, `min-h-11` targets, and semantic token compliance.
 */
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SCREENING_DISCLAIMER_VI, type ScreeningReport } from "@/lib/ai-screening/types"
import { QUICK_PROMPTS_BY_MODE, type ChatStreamEvent } from "@/lib/dosclaw-chat/types"

import {
  ADMIN_ASSISTANT_SCOPE_NOTICE_VI,
  AdminAssistantTab,
  buildAdminCampaignContextPrompt,
  scrubPiiFromContextText,
} from "./AdminAssistantTab"
import { AiScreeningWorkbench } from "./AiScreeningWorkbench"
import type { AdminScreeningActionResult, QueueCampaignSummary, QueueReportSummary } from "./types"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CAMP_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const CAMP_REPORTED_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const REPORTER_UUID = "99999999-9999-4999-8999-999999999999"

const RAW_PHONE = "0909124567"
const RAW_PHONE_INTL = "+84 912 345 678"
const RAW_BANK = "0011012345678"
const RAW_BANK_GROUPED = "1903 4567 8901 23"
const RAW_EMAIL = "reporter.secret@example.com"
const RAW_CCCD = "079095001234"

const SAMPLE_SCREENING_REPORT: ScreeningReport = {
  overallScore: 68,
  riskLevel: "high",
  trustLabelVi: "Có dấu hiệu rủi ro cao",
  summaryVi: `Cần đối chiếu hồ sơ liên hệ ${RAW_PHONE} và STK ${RAW_BANK}.`,
  pillars: {
    phone: {
      pillar: "phone",
      labelVi: "Số điện thoại",
      score: 15,
      level: "low",
      checked: true,
      signals: [
        {
          id: "phone-valid",
          pillar: "phone",
          severity: "pass",
          titleVi: "Định dạng số điện thoại hợp lệ",
          detailVi: `SĐT ${RAW_PHONE} hợp lệ.`,
          source: "rules",
        },
      ],
    },
    bank_account: {
      pillar: "bank_account",
      labelVi: "Tài khoản nhận tiền",
      score: 72,
      level: "high",
      checked: true,
      signals: [
        {
          id: "bank-reuse",
          pillar: "bank_account",
          severity: "flag",
          titleVi: "Phát hiện tái sử dụng tài khoản nhận tiền nhiều chiến dịch",
          detailVi: `Tài khoản ${RAW_BANK} trùng với chiến dịch cũ của ${RAW_EMAIL}.`,
          source: "give_db",
        },
      ],
    },
    organizer: {
      pillar: "organizer",
      labelVi: "Người tổ chức",
      score: 30,
      level: "medium",
      checked: true,
      signals: [
        {
          id: "org-unverified",
          pillar: "organizer",
          severity: "warn",
          titleVi: `Hồ sơ người tổ chức chưa xác minh CCCD ${RAW_CCCD}`,
          detailVi: `Người báo cáo ${REPORTER_UUID} phản ánh chưa có xác nhận địa phương.`,
          source: "rules",
        },
      ],
    },
    campaign_content: {
      pillar: "campaign_content",
      labelVi: "Nội dung & Nghị định 93",
      score: 55,
      level: "high",
      checked: true,
      signals: [
        {
          id: "content-urgency",
          pillar: "campaign_content",
          severity: "flag",
          titleVi: "Nội dung có dấu hiệu thúc giục chuyển khoản gấp",
          detailVi: `Kêu gọi chuyển vào VCB:${RAW_BANK} hoặc liên hệ ${RAW_PHONE_INTL}.`,
          source: "ai",
        },
      ],
    },
  },
  signals: [],
  dosafe: {
    status: "ok",
    verdicts: [
      {
        entityType: "bank_account",
        entityIdMasked: "VCB:****5678",
        riskScore: 75,
        riskLevel: "high",
        flagged: true,
        categories: ["charity_impersonation"],
        sources: ["dosafe"],
        signals: [`Trùng cụm cảnh báo ${RAW_BANK}`],
        clusterLinked: true,
        summary: `Cảnh báo tài khoản ${RAW_BANK} và ${RAW_PHONE}.`,
      },
    ],
  },
  ai: {
    status: "ok",
    model: "gemini-2.5-flash",
    summaryVi: "Cần đối chiếu hồ sơ pháp lý.",
    decree93Gaps: ["Thiếu thời hạn kết thúc tiếp nhận."],
    recommendedChecksVi: ["Kiểm tra giấy xác nhận địa phương."],
  },
  disclaimerVi: SCREENING_DISCLAIMER_VI,
  checkedAt: "2026-12-12T04:00:00.000Z",
}

const SAMPLE_PENDING_CAMPAIGN: QueueCampaignSummary = {
  id: CAMP_ID,
  slug: "hoc-bong-vung-cao",
  title: `Học bổng vùng cao - liên hệ ${RAW_PHONE} / ${RAW_EMAIL}`,
  type: "give",
  status: "in_review",
  goalAmount: 50_000_000,
  submittedAt: "2026-12-10T08:00:00.000Z",
  organizerDisplayName: "Quỹ Ánh Sáng",
  organizerLegalName: "Nguyễn Văn A",
  organizerKind: "organization",
  organizerVerificationStatus: "verified",
  phoneMasked: "****4567",
}

const SAMPLE_OPEN_REPORT: QueueReportSummary = {
  campaignId: CAMP_REPORTED_ID,
  campaignSlug: "ho-tro-y-te",
  campaignTitle: "Hỗ trợ chi phí điều trị vùng cao",
  campaignStatus: "live",
  openCount: 2,
  reasonLabels: ["Nghi ngờ lừa đảo hoặc mạo danh"],
  earliestReportAt: "2026-12-11T08:00:00.000Z",
  organizerDisplayName: "Nhóm Thiện Nguyện",
}

function encodeSse(events: ChatStreamEvent[]): Uint8Array[] {
  const encoder = new TextEncoder()
  return events.map((ev) => encoder.encode(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`))
}

function makeSseResponse(events: ChatStreamEvent[]): Response {
  const chunks = encodeSse(events)
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })
  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream; charset=utf-8" },
  })
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await new Promise((resolveFn) => setTimeout(resolveFn, 0))
  })
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

describe("PII-safe admin context prompt helpers (DOS/Give#576)", () => {
  it("scrubs raw phones, bank accounts, emails, CCCD, and UUIDs while preserving Decree 93 citations and scores", () => {
    const raw =
      `Chiến dịch Nghị định 93/2021 điểm 68/100 gọi ${RAW_PHONE}, ${RAW_PHONE_INTL}, ` +
      `STK ${RAW_BANK}, VCB:${RAW_BANK}, ${RAW_BANK_GROUPED}, email ${RAW_EMAIL}, ` +
      `CCCD ${RAW_CCCD}, reporter ${REPORTER_UUID}.`

    const cleaned = scrubPiiFromContextText(raw)

    expect(cleaned).toContain("Nghị định 93/2021")
    expect(cleaned).toContain("68/100")
    expect(cleaned).not.toContain(RAW_PHONE)
    expect(cleaned).not.toContain(RAW_PHONE_INTL)
    expect(cleaned).not.toContain("912 345 678")
    expect(cleaned).not.toContain(RAW_BANK)
    expect(cleaned).not.toContain(RAW_BANK_GROUPED)
    expect(cleaned).not.toContain(RAW_EMAIL)
    expect(cleaned).not.toContain(RAW_CCCD)
    expect(cleaned).not.toContain(REPORTER_UUID)
  })

  it("builds a sanitized non-PII prompt containing ONLY title/type, risk score/band, top non-PII signal titles & DOSafe status", () => {
    const prompt = buildAdminCampaignContextPrompt({
      campaignTitle: SAMPLE_PENDING_CAMPAIGN.title,
      campaignType: "give",
      report: SAMPLE_SCREENING_REPORT,
    })

    // Included safe metadata
    expect(prompt).toContain("Học bổng vùng cao")
    expect(prompt).toContain("Từ thiện")
    expect(prompt).toContain("68/100")
    expect(prompt).toContain("Rủi ro cao")
    expect(prompt).toContain("đã đối chiếu")
    expect(prompt).toContain("1 thực thể có cờ cảnh báo")
    expect(prompt).toContain("Phát hiện tái sử dụng tài khoản nhận tiền nhiều chiến dịch")
    expect(prompt).toContain("Nội dung có dấu hiệu thúc giục chuyển khoản gấp")
    expect(prompt).toContain("Nghị định 93/2021/NĐ-CP")

    // Strictly excluded PII & reporter data
    expect(prompt).not.toContain(RAW_PHONE)
    expect(prompt).not.toContain(RAW_PHONE_INTL)
    expect(prompt).not.toContain(RAW_BANK)
    expect(prompt).not.toContain(RAW_EMAIL)
    expect(prompt).not.toContain(RAW_CCCD)
    expect(prompt).not.toContain(REPORTER_UUID)
    expect(prompt).not.toContain("VCB:****5678")
    expect(prompt).not.toContain("Nguyễn Văn A")
  })
})

describe("AdminAssistantTab component (DOS/Give#576)", () => {
  it("renders admin DosClawChatPanel with Decree 13 scope notice, secondary send CTA, linked campaign pill, min-h-11, and zero nested cards", () => {
    const onClear = vi.fn()
    const initialContextPrompt = buildAdminCampaignContextPrompt({
      campaignTitle: "Học bổng vùng cao",
      campaignType: "give",
      report: SAMPLE_SCREENING_REPORT,
    })

    act(() => {
      root.render(
        createElement(AdminAssistantTab, {
          linkedCampaign: {
            campaignId: CAMP_ID,
            campaignTitle: "Học bổng vùng cao",
            campaignType: "give",
            riskScore: 68,
            riskLevel: "high",
            dosafeStatus: "ok",
            initialContextPrompt,
          },
          onClearCampaignContext: onClear,
        })
      )
    })

    // Linked campaign context pill + reset button
    const pill = container.querySelector<HTMLElement>("[data-linked-campaign-pill]")
    expect(pill).not.toBeNull()
    expect(pill?.getAttribute("data-campaign-id")).toBe(CAMP_ID)
    expect(container.querySelector("[data-linked-campaign-title]")?.textContent).toBe("Học bổng vùng cao")
    expect(pill?.textContent).toContain("68/100")

    const clearBtn = container.querySelector<HTMLButtonElement>("[data-clear-campaign-context]")!
    expect(clearBtn).not.toBeNull()
    expect(clearBtn.textContent).toContain("Gỡ ngữ cảnh chiến dịch")
    expect(clearBtn.className).toContain("min-h-11")

    act(() => {
      clearBtn.click()
    })
    expect(onClear).toHaveBeenCalledTimes(1)

    // DosClawChatPanel admin mode props & invariants
    const chatPanel = container.querySelector<HTMLElement>('[data-dosclaw-chat-panel][data-chat-mode="admin"]')
    expect(chatPanel).not.toBeNull()
    expect(container.querySelector("[data-assistant-scope-notice]")?.textContent).toBe(ADMIN_ASSISTANT_SCOPE_NOTICE_VI)
    expect(container.querySelector("[data-assistant-send]")?.className).toContain("btn-secondary")
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(0)

    // Proper heading hierarchy: h2 in tab header -> h3 inside DosClawChatPanel + policy InfoTip
    expect(container.querySelector("h2")?.textContent).toContain("Trợ lý DOS Claw")
    expect(container.querySelector("#admin-assistant-policy-info")).not.toBeNull()
    expect(chatPanel?.querySelector("h3")).not.toBeNull()

    // Admin quick prompts rendered
    for (const qp of QUICK_PROMPTS_BY_MODE.admin) {
      expect(container.querySelector(`[data-quick-prompt-id="${qp.id}"]`)).not.toBeNull()
    }

    // Prefilled textarea matches sanitized prompt
    const textarea = container.querySelector<HTMLTextAreaElement>("[data-assistant-input]")!
    expect(textarea.value).toBe(initialContextPrompt)

    // Zero nested .card .card
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
  })

  it("uses Give semantic tokens exclusively with zero raw Tailwind palette classes or rounded-full pills", () => {
    const forbiddenRawPalette =
      /\b(?:bg|text|border)-(?:gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/
    for (const fileName of ["AdminAssistantTab.tsx", "AiScreeningWorkbench.tsx", "page.tsx"]) {
      const source = readFileSync(resolve(__dirname, fileName), "utf8")
      expect(source, `${fileName} must use semantic tokens only`).not.toMatch(forbiddenRawPalette)
      expect(source, `${fileName} must not use rounded-full`).not.toContain("rounded-full")
    }
  })
})

describe("AiScreeningWorkbench + AdminAssistantTab integration (DOS/Give#576)", () => {
  it("switches from a screened campaign result to 'Trợ lý DOS Claw' with sanitized non-PII prompt, sends campaignId, and resets context cleanly", async () => {
    const sessionRequests: Array<{ mode?: string; campaignId?: string }> = []

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString()
      if (url === "/api/assistant/sessions") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { mode?: string; campaignId?: string }
        sessionRequests.push(body)
        return makeJsonResponse({
          sessionToken: `tok_admin_${sessionRequests.length}`,
          provider: "dosclaw",
          mode: "admin",
        })
      }
      if (url === "/api/assistant/messages") {
        return makeSseResponse([
          { type: "session.status_running", runId: "run_admin_1" },
          { type: "agent.message", text: "Danh sách kiểm tra Nghị định 93 đã sẵn sàng." },
          { type: "session.status_idle", runId: "run_admin_1" },
        ])
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    const screenCampaignMock = vi.fn(async (_id: string): Promise<AdminScreeningActionResult> => ({
      ok: true,
      report: SAMPLE_SCREENING_REPORT,
      targetLabel: SAMPLE_PENDING_CAMPAIGN.title,
      remaining: 59,
      limit: 60,
    }))
    const screenAccountMock = vi.fn(async (): Promise<AdminScreeningActionResult> => ({ ok: false, error: "unused" }))
    const runAdHocMock = vi.fn(async (): Promise<AdminScreeningActionResult> => ({ ok: false, error: "unused" }))

    await act(async () => {
      root.render(
        createElement(AiScreeningWorkbench, {
          canModerate: true,
          canFinance: false,
          initialTab: "queue",
          initialTarget: null,
          pendingCampaigns: [SAMPLE_PENDING_CAMPAIGN],
          pendingAccounts: [],
          openReports: [SAMPLE_OPEN_REPORT],
          queueLoadWarnings: [],
          screenCampaignAction: screenCampaignMock,
          screenAccountAction: screenAccountMock,
          runAdHocAction: runAdHocMock,
          fetchImpl: fetchMock,
        })
      )
    })

    // 3rd tab exists with min-h-11 and keyboard navigation cycles all 3 tabs
    const queueTab = container.querySelector<HTMLButtonElement>("#ai-tab-queue")!
    const lookupTab = container.querySelector<HTMLButtonElement>("#ai-tab-lookup")!
    const assistantTab = container.querySelector<HTMLButtonElement>("#ai-tab-assistant")!
    expect(assistantTab).not.toBeNull()
    expect(assistantTab.textContent).toContain("Trợ lý DOS Claw")
    expect(assistantTab.className).toContain("min-h-11")

    act(() => {
      queueTab.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }))
    })
    expect(assistantTab.getAttribute("aria-selected")).toBe("true")

    act(() => {
      assistantTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    expect(queueTab.getAttribute("aria-selected")).toBe("true")

    act(() => {
      queueTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    expect(lookupTab.getAttribute("aria-selected")).toBe("true")

    act(() => {
      lookupTab.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }))
    })
    expect(queueTab.getAttribute("aria-selected")).toBe("true")

    // Pending campaign has one-tap ask button before screening
    const preScreenAskBtn = container.querySelector<HTMLButtonElement>(
      `[data-ask-dosclaw-campaign="${CAMP_ID}"][data-ask-dosclaw-source="pending-campaign"]`
    )
    expect(preScreenAskBtn).not.toBeNull()
    expect(preScreenAskBtn?.className).toContain("min-h-11")

    // Run 4-layer screening on the pending campaign
    const screenButtons = [...container.querySelectorAll<HTMLButtonElement>("button")].filter((btn) =>
      btn.textContent?.includes("Chạy AI + DOSafe thẩm định 4 lớp")
    )
    expect(screenButtons.length).toBeGreaterThanOrEqual(1)

    await act(async () => {
      screenButtons[0]!.click()
    })
    expect(screenCampaignMock).toHaveBeenCalledWith(CAMP_ID)

    // Screened report panel now renders the one-tap "Hỏi DOS Claw về chiến dịch này" button
    const reportAskBtn = container.querySelector<HTMLButtonElement>(
      `[data-ask-dosclaw-campaign="${CAMP_ID}"][data-ask-dosclaw-source="screening-report"]`
    )!
    expect(reportAskBtn).not.toBeNull()
    expect(reportAskBtn.textContent).toContain("Hỏi DOS Claw về chiến dịch này")
    expect(reportAskBtn.className).toContain("min-h-11")

    // Zero nested .card .card across entire workbench
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)

    // Click "Hỏi DOS Claw về chiến dịch này" -> switches to assistant tab with sanitized prompt
    act(() => {
      reportAskBtn.click()
    })

    expect(assistantTab.getAttribute("aria-selected")).toBe("true")
    const assistantPanel = container.querySelector<HTMLElement>(
      '[role="tabpanel"][aria-labelledby="ai-tab-assistant"]'
    )!
    expect(assistantPanel.hasAttribute("hidden")).toBe(false)

    const textarea = assistantPanel.querySelector<HTMLTextAreaElement>("[data-assistant-input]")!
    expect(textarea.value).toContain("Học bổng vùng cao")
    expect(textarea.value).toContain("Từ thiện")
    expect(textarea.value).toContain("68/100")
    expect(textarea.value).toContain("Rủi ro cao")
    expect(textarea.value).toContain("Phát hiện tái sử dụng tài khoản nhận tiền nhiều chiến dịch")
    expect(textarea.value).toContain("đã đối chiếu")

    // Strictly assert zero raw PII / bank / email / CCCD / reporter info leaked into initialContextPrompt
    expect(textarea.value).not.toContain(RAW_PHONE)
    expect(textarea.value).not.toContain(RAW_PHONE_INTL)
    expect(textarea.value).not.toContain(RAW_BANK)
    expect(textarea.value).not.toContain(RAW_EMAIL)
    expect(textarea.value).not.toContain(RAW_CCCD)
    expect(textarea.value).not.toContain(REPORTER_UUID)
    expect(textarea.value).not.toContain("Nguyễn Văn A")
    expect(textarea.value).not.toContain("****4567")

    // Submit message -> creates admin session WITH campaignId
    await act(async () => {
      textarea.form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    await flushMicrotasks()

    expect(sessionRequests[0]).toEqual({ mode: "admin", campaignId: CAMP_ID })

    // Clear campaign context -> removes linked campaign pill, resets draft, and next session has NO campaignId
    const clearBtn = assistantPanel.querySelector<HTMLButtonElement>("[data-clear-campaign-context]")!
    act(() => {
      clearBtn.click()
    })

    expect(assistantPanel.querySelector("[data-linked-campaign-pill]")).toBeNull()
    expect(assistantPanel.querySelector("[data-general-assistant-hint]")).not.toBeNull()
    const freshTextarea = assistantPanel.querySelector<HTMLTextAreaElement>("[data-assistant-input]")!
    expect(freshTextarea.value).toBe("")

    // Click an admin quick prompt in general mode -> creates session WITHOUT campaignId
    const quickPromptBtn = assistantPanel.querySelector<HTMLButtonElement>(
      '[data-quick-prompt-id="admin-review-checklist"]'
    )!
    await act(async () => {
      quickPromptBtn.click()
    })
    await flushMicrotasks()

    expect(sessionRequests[1]).toEqual({ mode: "admin" })
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
  })

  it("wraps linked campaign context badges inside min-w-0 flex containers (Give v98E, DOS/Give#1338)", () => {
    act(() => {
      root.render(
        createElement(AdminAssistantTab, {
          linkedCampaign: {
            campaignId: CAMP_ID,
            campaignTitle: SAMPLE_PENDING_CAMPAIGN.title,
            campaignType: "give",
            riskScore: 68,
            riskLevel: "high",
            openReportCount: 2,
            initialContextPrompt: "Prompt",
          },
          onClearCampaignContext: vi.fn(),
        })
      )
    })

    const pill = container.querySelector("[data-linked-campaign-pill]")!
    const spans = Array.from(pill.querySelectorAll("span"))
    for (const label of ["Đang gắn ngữ cảnh chiến dịch", "Từ thiện", "68/100 · Rủi ro cao", "2 báo cáo mở"]) {
      const badge = spans.find((el) => el.textContent?.trim() === label)
      expect(badge).toBeDefined()
      expect(badge!.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")
      expect(badge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
  })

  it("enriches DOS Claw prompt and linked pill with sanitized v101 linkInspection, completeness, accuracyAssessmentVi, and scamIndicatorsVi with zero PII (Give v102C)", () => {
    const v101Report: ScreeningReport = {
      ...SAMPLE_SCREENING_REPORT,
      linkInspection: {
        urlMasked: "bit.ly/ung-ho-gap",
        platform: "website",
        platformLabelVi: "Trang web",
        domain: "bit.ly",
        finalDomain: "give-tuthien.xyz",
        isHttps: false,
        isShortener: true,
        fetchStatus: "login_wall",
        fetchNoteVi: `Cần đăng nhập; liên hệ ${RAW_PHONE} hoặc ${RAW_EMAIL}`,
        extractedPhoneCount: 1,
        extractedBankAccountCount: 2,
      },
      completeness: {
        score: 52,
        providedCount: 3,
        missingFactsVi: [`Chưa có sao kê công khai cho STK ${RAW_BANK}`, "Chưa có thời hạn kết thúc"],
      },
      ai: {
        ...SAMPLE_SCREENING_REPORT.ai,
        accuracyAssessmentVi: `Thiếu căn cứ xác minh tại https://evil.example/a?token=secret_query_999 cho CCCD ${RAW_CCCD}.`,
        scamIndicatorsVi: [`Thúc giục chuyển gấp vào ${RAW_BANK}`, `Liên hệ trực tiếp ${RAW_PHONE} hoặc ${RAW_EMAIL}`],
      },
    }

    const prompt = buildAdminCampaignContextPrompt({
      campaignTitle: SAMPLE_PENDING_CAMPAIGN.title,
      campaignType: "give",
      report: v101Report,
    })

    // Enriched v101 facts are surfaced cleanly
    expect(prompt).toContain("Độ đầy đủ dữ liệu đối chiếu: 52%")
    expect(prompt).toContain("3 nhóm thông tin")
    expect(prompt).toContain("Chưa có thời hạn kết thúc")
    expect(prompt).toContain("Kiểm tra liên kết (Trang web, tên miền bit.ly)")
    expect(prompt).toContain("bị chặn đăng nhập (login wall)")
    expect(prompt).toContain("không dùng HTTPS")
    expect(prompt).toContain("liên kết rút gọn")
    expect(prompt).toContain("chuyển hướng sang give-tuthien.xyz")
    expect(prompt).toContain("trích xuất 1 SĐT và 2 STK")
    expect(prompt).toContain("Đánh giá độ chính xác AI:")
    expect(prompt).toContain("Dấu hiệu nghi vấn AI phát hiện:")

    // Zero raw PII or query token leakage (Decree 13)
    expect(prompt).not.toContain(RAW_PHONE)
    expect(prompt).not.toContain(RAW_BANK)
    expect(prompt).not.toContain(RAW_EMAIL)
    expect(prompt).not.toContain(RAW_CCCD)
    expect(prompt).not.toContain("secret_query_999")
    expect(prompt).not.toContain(REPORTER_UUID)

    // Linked campaign context pill renders wrapped completeness & AI indicator badges inside min-w-0
    act(() => {
      root.render(
        createElement(AdminAssistantTab, {
          linkedCampaign: {
            campaignId: CAMP_ID,
            campaignTitle: "Học bổng vùng cao",
            campaignType: "give",
            riskScore: 68,
            riskLevel: "high",
            completenessScore: 52,
            scamIndicatorCount: 2,
            initialContextPrompt: prompt,
          },
          onClearCampaignContext: vi.fn(),
        })
      )
    })

    const completenessBadge = container.querySelector("[data-linked-completeness]")!
    const scamBadge = container.querySelector("[data-linked-scam-indicators]")!
    expect(completenessBadge.textContent).toBe("Độ đầy đủ 52%")
    expect(scamBadge.textContent).toBe("2 dấu hiệu AI")
    for (const badge of [completenessBadge, scamBadge]) {
      expect(badge.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
      )
      expect(badge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    }
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
  })
})
