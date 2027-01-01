// @vitest-environment happy-dom
import { act, createElement } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { DOSCLAW_CHAT_MAX_MESSAGE_CHARS, type ChatStreamEvent } from "@/lib/dosclaw-chat/types"

import { DosClawChatPanel } from "./DosClawChatPanel"
import {
  consumeAssistantSseStream,
  drainSseBuffer,
  extractReferencedGiveRoutes,
  formatRetryAfterVi,
  parseSseFrame,
  tokenizeAssistantText,
} from "./sse-client"

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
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

function makeJsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...extraHeaders,
    },
  })
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function setTextareaValue(textarea: HTMLTextAreaElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")
  descriptor?.set?.call(textarea, value)
  textarea.dispatchEvent(new Event("input", { bubbles: true }))
}

describe("sse-client helpers", () => {
  it("parses chunked SSE frames including split multibyte UTF-8 Vietnamese characters and CRLF delimiters", async () => {
    const encoder = new TextEncoder()
    const payload = [
      ": heartbeat comment\r\n\r\n",
      `event: session.status_running\r\ndata: ${JSON.stringify({ type: "session.status_running", runId: "run_1" })}\r\n\r\n`,
      `event: agent.message_delta\ndata: ${JSON.stringify({ type: "agent.message_delta", text: "Nghị định 93/2021 " })}\n\n`,
      `event: agent.message_snapshot\ndata: ${JSON.stringify({ type: "agent.message_snapshot", text: "Nghị định 93/2021/NĐ-CP" })}\n\n`,
      `event: agent.message\ndata: ${JSON.stringify({ type: "agent.message", text: "Hoàn tất hướng dẫn /nghi-dinh-93" })}\n\n`,
      `event: session.status_idle\ndata: ${JSON.stringify({ type: "session.status_idle", runId: "run_1", stopReason: "end_turn" })}\n\n`,
    ].join("")

    const rawBytes = encoder.encode(payload)
    // Split every 7 bytes to force splitting across UTF-8 diacritics and frame boundaries.
    const pieces: Uint8Array[] = []
    for (let i = 0; i < rawBytes.length; i += 7) {
      pieces.push(rawBytes.slice(i, i + 7))
    }

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const piece of pieces) controller.enqueue(piece)
        controller.close()
      },
    })

    const received: ChatStreamEvent[] = []
    await consumeAssistantSseStream(stream, (ev) => received.push(ev))

    expect(received.map((ev) => ev.type)).toEqual([
      "session.status_running",
      "agent.message_delta",
      "agent.message_snapshot",
      "agent.message",
      "session.status_idle",
    ])
    expect(received[1]).toEqual({ type: "agent.message_delta", text: "Nghị định 93/2021 " })
    expect(received[3]).toEqual({ type: "agent.message", text: "Hoàn tất hướng dẫn /nghi-dinh-93" })
  })

  it("ignores malformed JSON and unknown SSE event types safely", () => {
    expect(parseSseFrame(": keep-alive")).toBeNull()
    expect(parseSseFrame("data: {broken json")).toBeNull()
    expect(parseSseFrame('data: {"type":"unknown.event","text":"x"}')).toBeNull()

    const drained = drainSseBuffer(
      'event: agent.message_delta\ndata: {"type":"agent.message_delta","text":"Xin chào"}\n\ndata: partial'
    )
    expect(drained.events).toEqual([{ type: "agent.message_delta", text: "Xin chào" }])
    expect(drained.remainder).toBe("data: partial")
  })

  it("extracts only strict allowlisted canonical Vietnamese Give routes and never external/unsafe URLs", () => {
    const sample =
      "Xem `/nghi-dinh-93`, lập dự toán tại /du-toan, kiểm tra tại `/kiem-tra` và sao kê `/kiem-tra-sao-ke`, bỏ qua /kiem-tra-ai và https://evil.example/minh-bach và javascript:alert(1) và /campaigns/legacy."
    const routes = extractReferencedGiveRoutes(sample)
    expect(routes.map((r) => r.href)).toEqual(["/nghi-dinh-93", "/du-toan", "/kiem-tra", "/kiem-tra-sao-ke"])

    const segments = tokenizeAssistantText(sample)
    const linkedHrefs = segments.filter((s) => s.kind === "link").map((s) => s.href)
    expect(linkedHrefs).toEqual(["/nghi-dinh-93", "/du-toan", "/kiem-tra", "/kiem-tra-sao-ke"])
    expect(formatRetryAfterVi(15)).toBe("15 giây")
    expect(formatRetryAfterVi(125)).toBe("3 phút")
  })
})

describe("DosClawChatPanel streaming widget (DOS/Give#574)", () => {
  it("streams delta -> snapshot -> authoritative agent.message -> idle, renders safe plain text + canonical links, and performs ZERO localStorage/sessionStorage writes", async () => {
    const localSetSpy = vi.spyOn(Storage.prototype, "setItem")
    const localGetSpy = vi.spyOn(Storage.prototype, "getItem")

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input.toString()
      if (url === "/api/assistant/sessions") {
        return makeJsonResponse({
          sessionToken: "give_asst_ram_only_secret_token",
          provider: "dosclaw",
          mode: "public",
        })
      }
      if (url === "/api/assistant/messages") {
        return makeSseResponse(
          encodeSse([
            { type: "session.status_running", runId: "run_dosclaw_1" },
            { type: "agent.message_delta", text: "Đang rà soát " },
            { type: "agent.message_snapshot", text: "Đang rà soát Nghị định 93..." },
            {
              type: "agent.message",
              text: "Tài khoản chuyên biệt Điều 17 <script>alert('xss')</script>.\nXem chi tiết tại `/nghi-dinh-93` và `/du-toan`.",
            },
            { type: "session.status_idle", runId: "run_dosclaw_1", stopReason: "end_turn" },
          ])
        )
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    act(() => {
      root.render(createElement(DosClawChatPanel, { mode: "public", fetchImpl: fetchMock }))
    })

    // A11y & DESIGN.md checks before interaction
    expect(container.querySelector('[role="log"]')).not.toBeNull()
    expect(container.querySelector('[aria-live="polite"]')).not.toBeNull()
    expect(container.querySelector("[data-decree13-reminder]")?.textContent).toContain("Không nhập CCCD")
    expect(container.querySelector("[data-assistant-char-count]")?.className).toContain("tabular-nums")
    expect(container.querySelector("[data-assistant-char-count]")?.textContent).toContain(
      DOSCLAW_CHAT_MAX_MESSAGE_CHARS.toLocaleString("vi-VN")
    )
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(1)
    expect(container.querySelectorAll(".card .card")).toHaveLength(0)

    // Verify textarea is explicitly associated with a <label>
    const textarea = container.querySelector<HTMLTextAreaElement>("[data-assistant-input]")!
    const label = container.querySelector<HTMLLabelElement>(`label[for="${textarea.id}"]`)
    expect(label).not.toBeNull()

    // Quick-prompt chips have min-h-11 and clicking sends a message
    const firstChip = container.querySelector<HTMLButtonElement>('[data-quick-prompt-id="public-decree93"]')!
    expect(firstChip.className).toContain("min-h-11")

    await act(async () => {
      firstChip.click()
    })
    await flushMicrotasks()

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[data-assistant-provider="dosclaw"]')?.textContent).toContain("Trợ lý AI trực tiếp")
    expect(container.textContent).not.toMatch(/\bDOS\s*Claw\b/i)

    // Authoritative assistant message rendered cleanly with zero XSS script execution
    const assistantMsg = container.querySelector('[data-message-role="assistant"]')!
    expect(assistantMsg.textContent).toContain("Tài khoản chuyên biệt Điều 17")
    expect(assistantMsg.textContent).toContain("<script>alert('xss')</script>")
    expect(assistantMsg.querySelector("script")).toBeNull()

    // Allowlisted canonical Give links surfaced safely
    expect(assistantMsg.querySelector('a[href="/nghi-dinh-93"]')).not.toBeNull()
    expect(assistantMsg.querySelector('a[href="/du-toan"]')).not.toBeNull()

    // Live status announced completion
    expect(container.querySelector("[data-assistant-live-status]")?.textContent).toContain("đã trả lời xong")

    // Zero localStorage / sessionStorage writes or reads!
    expect(localSetSpy).not.toHaveBeenCalled()
    expect(localGetSpy).not.toHaveBeenCalled()
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })

  it("handles 503 agent_starting with calm Retry-After notice and preserves the EXACT same Idempotency-Key on retry", async () => {
    const seenKeys: string[] = []
    let messageCallCount = 0

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString()
      if (url === "/api/assistant/sessions") {
        return makeJsonResponse({
          sessionToken: "give_asst_tok_retry",
          provider: "guided",
          mode: "public",
        })
      }
      if (url === "/api/assistant/messages") {
        messageCallCount += 1
        const body = JSON.parse(String(init?.body ?? "{}")) as { idempotencyKey?: string }
        const headerKey = new Headers(init?.headers).get("Idempotency-Key")
        expect(headerKey).toBe(body.idempotencyKey)
        seenKeys.push(body.idempotencyKey ?? "")

        if (messageCallCount === 1) {
          return makeJsonResponse(
            {
              error: "agent_starting",
              messageVi: "Trợ lý AI DOS Claw đang khởi động lại.",
              retryAfterSeconds: 20,
            },
            503,
            { "Retry-After": "20" }
          )
        }

        return makeSseResponse(
          encodeSse([
            { type: "session.status_running", runId: "run_after_retry" },
            { type: "agent.message", text: "Phản hồi thành công sau khi thử lại." },
            { type: "session.status_idle", runId: "run_after_retry" },
          ])
        )
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    act(() => {
      root.render(createElement(DosClawChatPanel, { mode: "public", fetchImpl: fetchMock }))
    })

    const textarea = container.querySelector<HTMLTextAreaElement>("[data-assistant-input]")!
    act(() => {
      setTextareaValue(textarea, "Give có giữ tiền không?")
    })

    const sendBtn = container.querySelector<HTMLButtonElement>("[data-assistant-send]")!
    await act(async () => {
      sendBtn.form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    await flushMicrotasks()

    // Provider badge switched to guided fallback
    expect(container.querySelector('[data-assistant-provider="guided"]')?.textContent).toContain("Hướng dẫn chuẩn Give")

    // Calm 503 banner shows Retry-After seconds and Retry button
    const errBox = container.querySelector('[data-assistant-error][data-error-code="agent_starting"]')!
    expect(errBox).not.toBeNull()
    expect(errBox.textContent).toContain("20 giây")
    expect(errBox.querySelector('[data-retry-after-seconds="20"]')).not.toBeNull()

    // Click Retry -> preserves EXACT same Idempotency-Key & does not duplicate user message
    const retryBtn = container.querySelector<HTMLButtonElement>("[data-assistant-retry]")!
    await act(async () => {
      retryBtn.click()
    })
    await flushMicrotasks()

    expect(seenKeys).toHaveLength(2)
    expect(seenKeys[0]).toBeTruthy()
    expect(seenKeys[1]).toBe(seenKeys[0])
    expect(container.querySelectorAll('[data-message-role="user"]')).toHaveLength(1)
    expect(container.querySelector('[data-message-role="assistant"]')?.textContent).toContain(
      "Phản hồi thành công sau khi thử lại."
    )
  })

  it("handles SSE session.error events and 429 rate-limit notices cleanly", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input.toString()
      if (url === "/api/assistant/sessions") {
        return makeJsonResponse({
          sessionToken: "give_asst_tok_err",
          provider: "dosclaw",
          mode: "public",
        })
      }
      if (url === "/api/assistant/messages") {
        return makeSseResponse(
          encodeSse([
            { type: "session.status_running", runId: "run_err_1" },
            {
              type: "session.error",
              code: "turn_timeout",
              messageVi: "Trợ lý mất quá nhiều thời gian để phản hồi.",
              retryAfterSeconds: 10,
            },
          ])
        )
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    act(() => {
      root.render(createElement(DosClawChatPanel, { mode: "public", fetchImpl: fetchMock }))
    })

    const chip = container.querySelector<HTMLButtonElement>('[data-quick-prompt-id="public-budget"]')!
    await act(async () => {
      chip.click()
    })
    await flushMicrotasks()

    const streamErr = container.querySelector('[data-assistant-error][data-error-code="turn_timeout"]')!
    expect(streamErr).not.toBeNull()
    expect(streamErr.textContent).toContain("mất quá nhiều thời gian")
    expect(container.querySelector("[data-assistant-retry]")).not.toBeNull()
  })

  it("handles 429 rate_limited HTTP responses with calm Vietnamese cooldown notice", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input.toString()
      if (url === "/api/assistant/sessions") {
        return makeJsonResponse({
          sessionToken: "give_asst_tok_429",
          provider: "guided",
          mode: "public",
        })
      }
      if (url === "/api/assistant/messages") {
        return makeJsonResponse(
          {
            error: "rate_limited",
            messageVi: "Bạn đã gửi quá nhiều câu hỏi trong thời gian ngắn. Vui lòng thử lại sau ít phút.",
            retryAfterSeconds: 180,
          },
          429,
          { "Retry-After": "180" }
        )
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    act(() => {
      root.render(createElement(DosClawChatPanel, { mode: "public", fetchImpl: fetchMock }))
    })

    const chip = container.querySelector<HTMLButtonElement>('[data-quick-prompt-id="public-zero-custody"]')!
    await act(async () => {
      chip.click()
    })
    await flushMicrotasks()

    const rateLimitErr = container.querySelector('[data-assistant-error][data-error-code="rate_limited"]')!
    expect(rateLimitErr).not.toBeNull()
    expect(rateLimitErr.textContent).toContain("quá nhiều câu hỏi")
    expect(rateLimitErr.textContent).toContain("3 phút")
    expect(rateLimitErr.querySelector('[data-retry-after-seconds="180"]')).not.toBeNull()
  })

  it("calls POST /api/assistant/interrupt and aborts the active SSE stream when clicking Stop, and clears RAM state on New Conversation", async () => {
    const streamRef: { controller: ReadableStreamDefaultController<Uint8Array> | null } = { controller: null }
    const interruptCalls: { sessionToken?: string; runId?: string }[] = []

    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString()
      if (url === "/api/assistant/sessions") {
        return makeJsonResponse({
          sessionToken: "give_asst_tok_stop",
          provider: "dosclaw",
          mode: "organizer",
          scope: "content_only",
        })
      }
      if (url === "/api/assistant/messages") {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            streamRef.controller = controller
            const [runningChunk, deltaChunk] = encodeSse([
              { type: "session.status_running", runId: "run_stoppable_99" },
              { type: "agent.message_delta", text: "Phần nội dung đang trả lời dở..." },
            ])
            controller.enqueue(runningChunk)
            controller.enqueue(deltaChunk)
          },
        })
        return new Response(stream, {
          status: 200,
          headers: { "Content-Type": "text/event-stream; charset=utf-8" },
        })
      }
      if (url === "/api/assistant/interrupt") {
        const body = JSON.parse(String(init?.body ?? "{}")) as { sessionToken?: string; runId?: string }
        interruptCalls.push(body)
        return makeJsonResponse({ ok: true })
      }
      throw new Error(`Unexpected fetch URL: ${url}`)
    })

    act(() => {
      root.render(
        createElement(DosClawChatPanel, {
          mode: "organizer",
          campaignId: "11111111-1111-4111-8111-111111111111",
          sendButtonVariant: "secondary",
          initialContextPrompt: "Hãy rà soát mục tiêu chiến dịch này.",
          scopeNoticeVi: "Biên tập viên chỉ chỉnh sửa nội dung, không xem thông tin ngân hàng.",
          compact: true,
          fetchImpl: fetchMock,
        })
      )
    })

    // Secondary send button variant keeps 0 .btn-primary so parent page owns the single primary CTA
    expect(container.querySelectorAll(".btn-primary")).toHaveLength(0)
    expect(container.querySelector("[data-assistant-send]")?.className).toContain("btn-secondary")
    expect(container.querySelector("[data-assistant-scope-notice]")?.textContent).toContain("Biên tập viên")

    // Initial context prompt prefilled
    const textarea = container.querySelector<HTMLTextAreaElement>("[data-assistant-input]")!
    expect(textarea.value).toBe("Hãy rà soát mục tiêu chiến dịch này.")

    // Start streaming
    await act(async () => {
      textarea.form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    await flushMicrotasks()

    // Stop button visible while streaming
    const stopBtn = container.querySelector<HTMLButtonElement>("[data-assistant-stop]")!
    expect(stopBtn).not.toBeNull()
    expect(stopBtn.textContent).toContain("Dừng trả lời")

    // Click Stop -> triggers interrupt API + aborts stream
    await act(async () => {
      stopBtn.click()
    })
    await flushMicrotasks()

    expect(interruptCalls).toEqual([{ sessionToken: "give_asst_tok_stop", runId: "run_stoppable_99" }])
    expect(container.querySelector("[data-assistant-stop]")).toBeNull()
    expect(container.textContent).toContain("Phần nội dung đang trả lời dở...")

    // Click New Conversation -> clears messages and resets provider badge
    const resetBtn = container.querySelector<HTMLButtonElement>("[data-assistant-reset]")!
    act(() => {
      resetBtn.click()
    })

    expect(container.querySelectorAll('[data-message-role="user"]')).toHaveLength(0)
    expect(container.querySelectorAll('[data-message-role="assistant"]')).toHaveLength(0)
    const readyBadge = container.querySelector('[data-assistant-provider="ready"]')!
    expect(readyBadge).not.toBeNull()
    expect(readyBadge.parentElement?.className.split(/\s+/)).toContain("min-w-0")
    expect(readyBadge.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-6", "py-0.5", "leading-snug", "max-w-full", "whitespace-normal"])
    )
    expect(readyBadge.className.split(/\s+/)).not.toContain("whitespace-nowrap")
    expect(container.querySelector("[data-assistant-live-status]")?.textContent).toContain("cuộc trò chuyện mới")

    // Close dangling stream controller cleanly
    try {
      streamRef.controller?.close()
    } catch {
      // Already cancelled by AbortController
    }
  })

  it("supports IME-safe Enter submit and allows Shift+Enter for newlines without submitting", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === "string" ? input : input.toString()
      if (url === "/api/assistant/sessions") {
        return makeJsonResponse({ sessionToken: "tok_ime", provider: "guided", mode: "public" })
      }
      return makeSseResponse(
        encodeSse([
          { type: "session.status_running", runId: "run_ime" },
          { type: "agent.message", text: "Đã nhận câu hỏi." },
          { type: "session.status_idle", runId: "run_ime" },
        ])
      )
    })

    act(() => {
      root.render(createElement(DosClawChatPanel, { mode: "public", fetchImpl: fetchMock }))
    })

    const textarea = container.querySelector<HTMLTextAreaElement>("[data-assistant-input]")!
    act(() => {
      setTextareaValue(textarea, "Câu hỏi kiểm tra phím Enter")
    })

    // Shift+Enter does NOT submit
    act(() => {
      textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true }))
    })
    expect(fetchMock).not.toHaveBeenCalled()

    // IME composing Enter (isComposing or Safari keyCode 229) does NOT submit
    act(() => {
      textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }))
      textarea.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", isComposing: false, keyCode: 229, bubbles: true })
      )
    })
    expect(fetchMock).not.toHaveBeenCalled()

    // Plain Enter DOES submit
    await act(async () => {
      textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
    })
    await flushMicrotasks()

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
