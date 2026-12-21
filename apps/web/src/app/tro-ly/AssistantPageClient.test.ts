// @vitest-environment happy-dom
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ChatStreamEvent } from "@/lib/dosclaw-chat/types"

import { AssistantPageClient, PUBLIC_ASSISTANT_ROLES } from "./AssistantPageClient"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

const VENDOR_JARGON_REGEX = /\b(?:DOS\s*Claw|NAPAS|DOSafe)\b|4\s+lớp|powered\s+by/i
const FORBIDDEN_RAW_PALETTE_REGEX =
  /\b(?:bg|text|border|ring)-(?:white|black|gray|slate|zinc|neutral|stone|emerald|green|orange|red|blue|amber|yellow|rose|teal|indigo)-/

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
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe("AssistantPageClient (/tro-ly role-based quick prompts, DOS/Give#1063)", () => {
  it("renders 3 accessible 1-tap role tabs (Người ủng hộ, Người tổ chức, Doanh nghiệp CSR) following DESIGN.md Tabs and modern-web-guidance", () => {
    act(() => {
      root.render(createElement(AssistantPageClient))
    })

    const tablist = container.querySelector<HTMLElement>('[role="tablist"][data-assistant-role-tabs]')
    expect(tablist).not.toBeNull()
    expect(tablist?.getAttribute("aria-label")).toBeTruthy()
    expect(tablist?.className).toContain("overscroll-x-contain")

    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect(tabs).toHaveLength(3)
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(["Người ủng hộ", "Người tổ chức", "Doanh nghiệp CSR"])

    // Default active tab is Người ủng hộ (donor) with roving tabindex and zero aria-controls
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")
    expect(tabs[0].tabIndex).toBe(0)
    expect(tabs[1].getAttribute("aria-selected")).toBe("false")
    expect(tabs[1].tabIndex).toBe(-1)
    expect(tabs[2].getAttribute("aria-selected")).toBe("false")
    expect(tabs[2].tabIndex).toBe(-1)

    for (const tab of tabs) {
      expect(tab.getAttribute("aria-controls")).toBeNull()
      expect(tab.className).toContain("h-11")
      expect(tab.className).toContain("focus-visible:outline-solid")
      expect(tab.className).toContain("focus-visible:outline-2")
      expect(tab.className).toContain("focus-visible:-outline-offset-2")
      expect(tab.className).toContain("after:border-b-2")
    }

    const tabpanel = container.querySelector<HTMLElement>('[role="tabpanel"]')
    expect(tabpanel).not.toBeNull()
    expect(tabpanel?.getAttribute("aria-labelledby")).toBe(tabs[0].id)
    expect(tabpanel?.getAttribute("data-active-role")).toBe("donor")

    // Chat panel uses h2 (under page h1), 1 primary CTA, zero nested .card .card
    const chatPanel = container.querySelector('[data-dosclaw-chat-panel][data-chat-mode="public"]')
    expect(chatPanel).not.toBeNull()
    expect(chatPanel?.querySelector("h2")).not.toBeNull()
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)
  })

  it("switches curated everyday-Vietnamese quick prompts cleanly on click and Arrow/Home/End keyboard navigation", () => {
    act(() => {
      root.render(createElement(AssistantPageClient))
    })

    const getPromptIds = () =>
      [...container.querySelectorAll<HTMLButtonElement>("[data-quick-prompt-id]")].map((btn) =>
        btn.getAttribute("data-quick-prompt-id")
      )

    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]

    // Initial donor prompts
    expect(getPromptIds()).toEqual(PUBLIC_ASSISTANT_ROLES[0].quickPrompts.map((p) => p.id))

    // Click "Người tổ chức"
    act(() => {
      tabs[1].click()
    })
    expect(tabs[1].getAttribute("aria-selected")).toBe("true")
    expect(tabs[0].getAttribute("aria-selected")).toBe("false")
    expect(getPromptIds()).toEqual(PUBLIC_ASSISTANT_ROLES[1].quickPrompts.map((p) => p.id))
    expect(container.querySelector('[role="tabpanel"]')?.getAttribute("data-active-role")).toBe("organizer")

    // ArrowRight -> "Doanh nghiệp CSR"
    act(() => {
      tabs[1].focus()
      tabs[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    expect(document.activeElement).toBe(tabs[2])
    expect(tabs[2].getAttribute("aria-selected")).toBe("true")
    expect(getPromptIds()).toEqual(PUBLIC_ASSISTANT_ROLES[2].quickPrompts.map((p) => p.id))

    // ArrowRight wraps around -> "Người ủng hộ"
    act(() => {
      tabs[2].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))
    })
    expect(document.activeElement).toBe(tabs[0])
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")
    expect(getPromptIds()).toEqual(PUBLIC_ASSISTANT_ROLES[0].quickPrompts.map((p) => p.id))

    // End -> last tab ("Doanh nghiệp CSR"), Home -> first tab ("Người ủng hộ")
    act(() => {
      tabs[0].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }))
    })
    expect(document.activeElement).toBe(tabs[2])
    expect(tabs[2].getAttribute("aria-selected")).toBe("true")

    act(() => {
      tabs[2].dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }))
    })
    expect(document.activeElement).toBe(tabs[0])
    expect(tabs[0].getAttribute("aria-selected")).toBe("true")

    // ArrowLeft wraps to last tab ("Doanh nghiệp CSR")
    act(() => {
      tabs[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }))
    })
    expect(document.activeElement).toBe(tabs[2])
    expect(tabs[2].getAttribute("aria-selected")).toBe("true")
  })

  it("preserves an active RAM-only chat conversation when switching role tabs and sends role quick prompts with zero storage writes", async () => {
    const localSetSpy = vi.spyOn(Storage.prototype, "setItem")
    const sentTexts: string[] = []

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString()
      if (url === "/api/assistant/sessions") {
        return makeJsonResponse({
          sessionToken: "give_asst_role_tabs_tok",
          provider: "dosclaw",
          mode: "public",
        })
      }
      if (url === "/api/assistant/messages") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { text?: string }
        sentTexts.push(body.text ?? "")
        return makeSseResponse(
          encodeSse([
            { type: "session.status_running", runId: "run_role_1" },
            { type: "agent.message", text: "Tiền ủng hộ đi thẳng về tài khoản riêng của chiến dịch. Xem /minh-bach." },
            { type: "session.status_idle", runId: "run_role_1", stopReason: "end_turn" },
          ])
        )
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    act(() => {
      root.render(createElement(AssistantPageClient, { fetchImpl: fetchMock }))
    })

    // Click a donor quick prompt
    const donorBtn = container.querySelector<HTMLButtonElement>('[data-quick-prompt-id="donor-money-flow"]')!
    await act(async () => {
      donorBtn.click()
    })
    await flushMicrotasks()

    expect(sentTexts).toHaveLength(1)
    expect(sentTexts[0]).toBe(PUBLIC_ASSISTANT_ROLES[0].quickPrompts[1].promptVi)
    expect(container.querySelector('[data-assistant-provider="dosclaw"]')).not.toBeNull()
    expect(container.querySelector('[data-assistant-provider="dosclaw"]')?.textContent).not.toMatch(VENDOR_JARGON_REGEX)
    expect(container.querySelectorAll('[data-message-role="assistant"]')).toHaveLength(1)

    // Switch to CSR tab — existing conversation messages stay intact while quick prompts update
    const csrTab = container.querySelector<HTMLButtonElement>('[data-role-tab="csr"]')!
    act(() => {
      csrTab.click()
    })

    expect(container.querySelectorAll('[data-message-role="assistant"]')).toHaveLength(1)
    expect(container.querySelector('[data-quick-prompt-id="csr-matching-how"]')).not.toBeNull()
    expect(localSetSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("eliminates vendor/fintech jargon across all role tabs, prompts, and component styling", () => {
    for (const role of PUBLIC_ASSISTANT_ROLES) {
      expect(role.labelVi).not.toMatch(VENDOR_JARGON_REGEX)
      expect(role.subtitleVi).not.toMatch(VENDOR_JARGON_REGEX)
      expect(role.quickPrompts.length).toBeGreaterThanOrEqual(4)
      for (const prompt of role.quickPrompts) {
        expect(prompt.labelVi).not.toMatch(VENDOR_JARGON_REGEX)
        expect(prompt.promptVi).not.toMatch(VENDOR_JARGON_REGEX)
      }
    }

    const source = readFileSync(resolve(__dirname, "AssistantPageClient.tsx"), "utf8")
    expect(source).not.toMatch(FORBIDDEN_RAW_PALETTE_REGEX)
    expect(source).not.toContain("rounded-full")
  })
})
