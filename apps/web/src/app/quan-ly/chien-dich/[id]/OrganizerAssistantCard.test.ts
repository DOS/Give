// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { Window } from "happy-dom"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ChatStreamEvent } from "@/lib/dosclaw-chat/types"

import {
  EDITOR_QUICK_PROMPTS,
  EDITOR_SCOPE_NOTICE_VI,
  ORGANIZER_ASSISTANT_SECTION_ID,
  ORGANIZER_CANONICAL_LINKS,
  OWNER_QUICK_PROMPTS,
  OrganizerAssistantCard,
} from "./OrganizerAssistantCard"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const CAMPAIGN_ID = "22222222-2222-4222-8222-222222222222"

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

function encodeSse(events: ChatStreamEvent[]): Uint8Array[] {
  const encoder = new TextEncoder()
  return events.map((ev) => encoder.encode(`event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`))
}

function makeSseResponse(chunks: Uint8Array[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk)
      }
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

describe("OrganizerAssistantCard (DOS/Give#575)", () => {
  it("renders a collapsed flat card for owner with secondary min-h-11 toggle, zero .btn-primary, zero nested .card .card, and canonical Vietnamese links", () => {
    const html = renderToStaticMarkup(
      createElement(OrganizerAssistantCard, {
        campaignId: CAMPAIGN_ID,
        isOwner: true,
      })
    )

    const doc = new Window().document
    doc.body.innerHTML = html

    const section = doc.querySelector(`section#${ORGANIZER_ASSISTANT_SECTION_ID}`)
    expect(section).not.toBeNull()
    expect(section?.className).toContain("card")
    expect(section?.getAttribute("data-assistant-scope")).toBe("owner")
    expect(doc.querySelectorAll(".card .card")).toHaveLength(0)
    expect(doc.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(section?.querySelector("[data-editor-scope-badge]")).toBeNull()
    expect(section?.textContent).not.toContain(EDITOR_SCOPE_NOTICE_VI)
    expect(section?.textContent).toContain("Trợ lý AI Give")
    expect(section?.textContent).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b|4\s*lớp/i)

    const toggle = section?.querySelector("[data-organizer-assistant-toggle]")
    expect(toggle).not.toBeNull()
    expect(toggle?.className).toContain("btn-secondary")
    expect(toggle?.className).toContain("min-h-11")
    expect(toggle?.className).not.toContain("btn-primary")
    expect(toggle?.getAttribute("aria-expanded")).toBe("false")
    expect(toggle?.textContent).toContain("Mở trợ lý AI")

    const controlsId = toggle?.getAttribute("aria-controls")
    expect(controlsId).toBeTruthy()
    const controlledPanel = controlsId ? doc.getElementById(controlsId) : null
    expect(controlledPanel).not.toBeNull()
    expect(controlledPanel?.hasAttribute("hidden")).toBe(true)
    expect(section?.querySelector("[data-dosclaw-chat-panel]")).toBeNull()

    const links = [...(section?.querySelectorAll("nav a[href]") ?? [])]
    expect(links.map((a) => a.getAttribute("href"))).toEqual(ORGANIZER_CANONICAL_LINKS.map((item) => item.href))
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/tro-ly", "/nghi-dinh-93", "/du-toan", "/kiem-tra-ai"])
    for (const link of links) {
      expect(link.className).toContain("min-h-11")
    }
  })

  it("toggles expand/collapse cleanly with DosClawChatPanel as the single .card surface, h3 heading, secondary send button, and campaignId organizer session", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString()
      if (url === "/api/assistant/sessions") {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as { mode?: string; campaignId?: string }
        expect(parsed).toEqual({ mode: "organizer", campaignId: CAMPAIGN_ID })
        return makeJsonResponse({
          sessionToken: "give_asst_org_session_token",
          provider: "dosclaw",
          mode: "organizer",
          scope: "owner",
        })
      }
      if (url === "/api/assistant/messages") {
        return makeSseResponse(
          encodeSse([
            { type: "session.status_running", runId: "run_org_1" },
            {
              type: "agent.message",
              text: "Chiến dịch nên bổ sung bảng dự toán tại /du-toan và đối chiếu /nghi-dinh-93.",
            },
            { type: "session.status_idle", runId: "run_org_1", stopReason: "end_turn" },
          ])
        )
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    act(() => {
      root.render(
        createElement(OrganizerAssistantCard, {
          campaignId: CAMPAIGN_ID,
          isOwner: true,
          fetchImpl: fetchMock,
        })
      )
    })

    const section = container.querySelector(`section#${ORGANIZER_ASSISTANT_SECTION_ID}`)!
    const toggle = container.querySelector<HTMLButtonElement>("[data-organizer-assistant-toggle]")!

    // Collapsed: section is .card, zero nested .card .card
    expect(section.className).toContain("card")
    expect(container.querySelectorAll(".card")).toHaveLength(1)
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)

    // Expand
    act(() => {
      toggle.click()
    })

    expect(toggle.getAttribute("aria-expanded")).toBe("true")
    expect(toggle.textContent).toContain("Thu gọn trợ lý AI")
    // Expanded: section drops .card so DosClawChatPanel is the sole .card surface (zero .card .card)
    expect(section.className).not.toContain("card")
    expect(container.querySelectorAll(".card")).toHaveLength(1)
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)

    const panel = container.querySelector("[data-dosclaw-chat-panel]")
    expect(panel).not.toBeNull()
    expect(panel?.getAttribute("data-chat-mode")).toBe("organizer")
    expect(panel?.querySelector("h3")).not.toBeNull()
    expect(panel?.querySelector("h2")).toBeNull()

    // Send button is secondary & min-h-11 -> zero .btn-primary anywhere in the component
    const sendBtn = container.querySelector<HTMLButtonElement>("[data-assistant-send]")
    expect(sendBtn).not.toBeNull()
    expect(sendBtn?.className).toContain("btn-secondary")
    expect(sendBtn?.className).toContain("min-h-11")
    expect(sendBtn?.className).not.toContain("btn-primary")
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(0)

    // Owner sees all 4 pre-wired organizer prompts and NO editor scope notice
    const promptButtons = [...container.querySelectorAll<HTMLButtonElement>("[data-quick-prompt-id]")]
    expect(promptButtons.map((btn) => btn.getAttribute("data-quick-prompt-id"))).toEqual(
      OWNER_QUICK_PROMPTS.map((prompt) => prompt.id)
    )
    expect(container.querySelector("[data-assistant-scope-notice]")).toBeNull()

    // Clicking a quick prompt sends a campaign-scoped organizer session request
    await act(async () => {
      promptButtons[0].click()
    })
    await flushMicrotasks()

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(container.textContent).toContain("Chiến dịch nên bổ sung bảng dự toán tại /du-toan")

    // Collapse restores collapsed .card and unmounts DosClawChatPanel
    act(() => {
      toggle.click()
    })
    expect(toggle.getAttribute("aria-expanded")).toBe("false")
    expect(section.className).toContain("card")
    expect(container.querySelector("[data-dosclaw-chat-panel]")).toBeNull()
    expect(container.querySelectorAll(".card")).toHaveLength(1)
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
  })

  it("enforces strict #264 co-organizer isolation (isOwner=false): shows content_only badge, explicit scopeNoticeVi, editor-scoped prompts, and zero owner PII", () => {
    act(() => {
      root.render(
        createElement(OrganizerAssistantCard, {
          campaignId: CAMPAIGN_ID,
          isOwner: false,
          defaultOpen: true,
        })
      )
    })

    const section = container.querySelector(`section#${ORGANIZER_ASSISTANT_SECTION_ID}`)!
    expect(section.getAttribute("data-assistant-scope")).toBe("content_only")
    expect(section.textContent).toContain("Trợ lý AI Give")
    expect(section.textContent).not.toMatch(/DOSafe|DOS\s*Claw|\bNAPAS\b|4\s*lớp/i)

    const editorBadge = section.querySelector("[data-editor-scope-badge]")
    expect(editorBadge).not.toBeNull()
    expect(editorBadge?.textContent).toContain("Chỉ xem nội dung")
    expect(editorBadge!.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(editorBadge!.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(editorBadge!.className.split(/\s+/)).not.toContain("whitespace-nowrap")

    // Explicit scopeNoticeVi forwarded into DosClawChatPanel Callout
    const scopeNotice = section.querySelector("[data-assistant-scope-notice]")
    expect(scopeNotice).not.toBeNull()
    expect(scopeNotice?.textContent).toContain(EDITOR_SCOPE_NOTICE_VI)
    expect(scopeNotice?.textContent).toContain("số điện thoại")
    expect(scopeNotice?.textContent).toContain("tài khoản nhận tiền")
    expect(scopeNotice?.textContent).toContain("hồ sơ pháp lý")

    // Editor quick prompts exclude owner-only bank statement evidence prompt
    const promptIds = [...section.querySelectorAll<HTMLButtonElement>("[data-quick-prompt-id]")].map((btn) =>
      btn.getAttribute("data-quick-prompt-id")
    )
    expect(promptIds).toEqual(EDITOR_QUICK_PROMPTS.map((prompt) => prompt.id))
    expect(promptIds).not.toContain("org-statement-evidence")

    // Expanded editor view still has zero nested .card .card and zero .btn-primary
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(0)
  })

  it("complies with DESIGN.md semantic tokens, #264 zero-PII props, zero dbService(), and page.tsx sibling mounting", () => {
    const componentSource = readFileSync(resolve(__dirname, "OrganizerAssistantCard.tsx"), "utf8")
    const pageSource = readFileSync(resolve(__dirname, "page.tsx"), "utf8")

    // Zero dbService() and zero owner PII prop names in client component
    expect(componentSource).not.toContain("dbService")
    expect(componentSource).not.toMatch(/\b(organizerPhone|bankAccount|accountNumber|legalName|bankBin)\b/)

    // Semantic tokens ONLY: forbid raw Tailwind palette colors (gray/slate/zinc/green/emerald/red/blue/white/black)
    expect(componentSource).not.toMatch(
      /\b(?:bg|text|border|ring)-(?:gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:\d{2,3})\b/
    )
    expect(componentSource).not.toMatch(/\b(?:bg|text|border)-(?:white|black)\b/)

    // Page mounts OrganizerAssistantCard with only { campaignId, isOwner } (zero owner PII props)
    expect(pageSource).toContain("<OrganizerAssistantCard campaignId={campaign.id} isOwner={isOwner} />")
    expect(pageSource).toContain('id: ORGANIZER_ASSISTANT_SECTION_ID, label: "Trợ lý AI"')
  })
})
