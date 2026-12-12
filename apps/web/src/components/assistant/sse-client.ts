import {
  ASSISTANT_SESSION_HEADER,
  type ChatMode,
  type ChatStreamEvent,
  type SessionCreateResponse,
} from "@/lib/dosclaw-chat/types"

/**
 * Canonical Vietnamese Give routes safe to linkify when referenced in
 * plain-text assistant replies. Strict allowlist prevents any arbitrary or
 * unsafe URL (e.g. `javascript:`, external phishing links) from rendering as
 * a clickable link.
 */
export const SAFE_GIVE_CANONICAL_ROUTES: Readonly<Record<string, string>> = {
  "/nghi-dinh-93": "Nghị định 93/2021",
  "/du-toan": "Lập dự toán & mốc giải ngân",
  "/de-xuat-csr": "Đề xuất tài trợ CSR 1:1",
  "/doanh-nghiep": "Đối tác doanh nghiệp CSR",
  "/kiem-tra-ai": "Kiểm tra AI & DOSafe",
  "/minh-bach": "Sổ cái minh bạch",
  "/tao-chien-dich": "Tạo chiến dịch 0% phí",
  "/kiem-tra-sao-ke": "Kiểm tra sao kê cục bộ",
  "/chien-dich": "Khám phá chiến dịch",
  "/bao-mat": "Chính sách bảo mật",
  "/lien-he": "Liên hệ & báo cáo",
}

const CANONICAL_ROUTE_PATTERN = new RegExp(
  "`?(" +
    Object.keys(SAFE_GIVE_CANONICAL_ROUTES)
      .sort((a, b) => b.length - a.length)
      .map((route) => route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|") +
    ")(?![A-Za-z0-9/_-])`?",
  "g"
)

export type AssistantTextSegment = { kind: "text"; value: string } | { kind: "link"; href: string; label: string }

/**
 * Splits plain-text assistant output into safe text and canonical internal
 * Give link segments without ever parsing or rendering raw HTML.
 */
export function tokenizeAssistantText(text: string): AssistantTextSegment[] {
  if (!text) return []

  const segments: AssistantTextSegment[] = []
  let lastIndex = 0
  CANONICAL_ROUTE_PATTERN.lastIndex = 0

  let match = CANONICAL_ROUTE_PATTERN.exec(text)
  while (match !== null) {
    const fullMatch = match[0]
    const route = match[1]
    const matchIndex = match.index

    // Avoid matching mid-URL paths such as `https://example.com/minh-bach`.
    const prevChar = matchIndex > 0 ? text[matchIndex - 1] : ""
    const isPartOfWordOrHost = prevChar !== "" && /[A-Za-z0-9._:-]/.test(prevChar)

    if (isPartOfWordOrHost || !(route in SAFE_GIVE_CANONICAL_ROUTES)) {
      match = CANONICAL_ROUTE_PATTERN.exec(text)
      continue
    }

    if (matchIndex > lastIndex) {
      segments.push({ kind: "text", value: text.slice(lastIndex, matchIndex) })
    }

    segments.push({
      kind: "link",
      href: route,
      label: route,
    })

    lastIndex = matchIndex + fullMatch.length
    match = CANONICAL_ROUTE_PATTERN.exec(text)
  }

  if (lastIndex < text.length) {
    segments.push({ kind: "text", value: text.slice(lastIndex) })
  }

  return segments
}

/**
 * Extracts unique canonical Give routes mentioned in an assistant reply so the
 * UI can also surface concise, accessible quick-jump links if needed.
 */
export function extractReferencedGiveRoutes(text: string): { href: string; label: string }[] {
  const seen = new Set<string>()
  const links: { href: string; label: string }[] = []

  for (const segment of tokenizeAssistantText(text)) {
    if (segment.kind === "link" && !seen.has(segment.href)) {
      seen.add(segment.href)
      links.push({
        href: segment.href,
        label: SAFE_GIVE_CANONICAL_ROUTES[segment.href] ?? segment.href,
      })
    }
  }

  return links
}

export class AssistantApiError extends Error {
  readonly status: number
  readonly code: string
  readonly messageVi: string
  readonly retryAfterSeconds?: number

  constructor(params: { status: number; code: string; messageVi: string; retryAfterSeconds?: number }) {
    super(params.messageVi)
    this.name = "AssistantApiError"
    this.status = params.status
    this.code = params.code
    this.messageVi = params.messageVi
    this.retryAfterSeconds = params.retryAfterSeconds
  }
}

let fallbackCounter = 0

/**
 * Generates an API-valid `Idempotency-Key` (`/^[A-Za-z0-9._:-]{1,128}$/`) in
 * RAM without touching any persistent storage.
 */
export function generateIdempotencyKey(): string {
  const cryptoObj = globalThis.crypto
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return `msg_${cryptoObj.randomUUID()}`
  }
  fallbackCounter += 1
  return `msg_${Date.now().toString(36)}_${fallbackCounter.toString(36)}`
}

export function formatRetryAfterVi(seconds: number): string {
  const normalized = Math.max(1, Math.ceil(seconds))
  if (normalized < 60) return `${normalized} giây`
  const minutes = Math.ceil(normalized / 60)
  return `${minutes} phút`
}

function parseRetryAfterHeader(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined
  const parsed = Number(headerValue.trim())
  if (Number.isFinite(parsed) && parsed > 0) {
    return Math.ceil(parsed)
  }
  return undefined
}

function defaultErrorMessageVi(status: number, code: string, retryAfterSeconds?: number): string {
  if (status === 429 || code === "rate_limited") {
    const wait = retryAfterSeconds ? ` sau ${formatRetryAfterVi(retryAfterSeconds)}` : " sau ít phút"
    return `Bạn đã gửi quá nhiều câu hỏi trong thời gian ngắn. Vui lòng thử lại${wait}.`
  }
  if (status === 503 && code === "agent_starting") {
    const wait = retryAfterSeconds ? ` sau ${formatRetryAfterVi(retryAfterSeconds)}` : " sau giây lát"
    return `Trợ lý AI DOS Claw đang khởi động lại. Vui lòng thử lại${wait}.`
  }
  if (status === 503 || code === "agent_unavailable") {
    const wait = retryAfterSeconds ? ` sau ${formatRetryAfterVi(retryAfterSeconds)}` : " sau giây lát"
    return `Trợ lý AI tạm thời chưa sẵn sàng. Vui lòng thử lại${wait}.`
  }
  if (status === 401 && code === "invalid_session_token") {
    return "Phiên trò chuyện đã hết hạn. Vui lòng gửi lại để mở phiên mới."
  }
  if (status === 401) {
    return "Vui lòng đăng nhập để sử dụng trợ lý trong khu vực này."
  }
  if (status === 403) {
    return "Bạn không có quyền sử dụng trợ lý trong chế độ này."
  }
  return "Không thể kết nối tới trợ lý lúc này. Vui lòng thử lại sau giây lát."
}

async function parseErrorResponse(response: Response): Promise<AssistantApiError> {
  const headerRetryAfter = parseRetryAfterHeader(response.headers.get("Retry-After"))
  let code = `http_${response.status}`
  let messageVi: string | undefined
  let bodyRetryAfter: number | undefined

  try {
    const raw = (await response.json()) as Record<string, unknown>
    if (typeof raw.error === "string" && raw.error.trim()) {
      code = raw.error.trim()
    }
    if (typeof raw.messageVi === "string" && raw.messageVi.trim()) {
      messageVi = raw.messageVi.trim()
    }
    if (typeof raw.retryAfterSeconds === "number" && Number.isFinite(raw.retryAfterSeconds)) {
      bodyRetryAfter = Math.max(1, Math.ceil(raw.retryAfterSeconds))
    }
  } catch {
    // Non-JSON error body; fall back to status-based Vietnamese copy.
  }

  const retryAfterSeconds = bodyRetryAfter ?? headerRetryAfter
  return new AssistantApiError({
    status: response.status,
    code,
    messageVi: messageVi ?? defaultErrorMessageVi(response.status, code, retryAfterSeconds),
    retryAfterSeconds,
  })
}

function isValidChatStreamEvent(value: unknown): value is ChatStreamEvent {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  switch (record.type) {
    case "session.status_running":
      return typeof record.runId === "string"
    case "agent.message_delta":
    case "agent.message_snapshot":
    case "agent.message":
      return typeof record.text === "string"
    case "session.status_idle":
      return true
    case "session.error":
      return typeof record.code === "string"
    default:
      return false
  }
}

/**
 * Parses a single raw SSE frame (lines between blank-line delimiters) into a
 * validated `ChatStreamEvent`, or `null` for comments / unknown / malformed frames.
 */
export function parseSseFrame(rawFrame: string): ChatStreamEvent | null {
  const lines = rawFrame.split(/\r?\n/)
  const dataLines: string[] = []

  for (const line of lines) {
    if (!line || line.startsWith(":")) continue
    if (line.startsWith("data:")) {
      const value = line.slice(5)
      dataLines.push(value.startsWith(" ") ? value.slice(1) : value)
    }
  }

  if (dataLines.length === 0) return null
  const payload = dataLines.join("\n").trim()
  if (!payload) return null

  try {
    const parsed: unknown = JSON.parse(payload)
    return isValidChatStreamEvent(parsed) ? parsed : null
  } catch {
    return null
  }
}

/**
 * Splits a streaming text buffer on SSE frame delimiters (`\r\n\r\n` or `\n\n`),
 * returning parsed events and the remaining incomplete buffer tail.
 */
export function drainSseBuffer(buffer: string): { events: ChatStreamEvent[]; remainder: string } {
  const normalized = buffer.replace(/\r\n/g, "\n")
  const parts = normalized.split("\n\n")
  const remainder = parts.pop() ?? ""
  const events: ChatStreamEvent[] = []

  for (const rawFrame of parts) {
    if (!rawFrame.trim()) continue
    const event = parseSseFrame(rawFrame)
    if (event) events.push(event)
  }

  return { events, remainder }
}

/**
 * Consumes a `ReadableStream<Uint8Array>` of SSE frames using `TextDecoder`
 * (`{ stream: true }`) and invokes `onEvent` for each validated `ChatStreamEvent`.
 */
export async function consumeAssistantSseStream(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: ChatStreamEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder("utf-8")
  let buffer = ""

  const onAbort = () => {
    void reader.cancel().catch(() => {})
  }

  if (signal) {
    if (signal.aborted) {
      onAbort()
    } else {
      signal.addEventListener("abort", onAbort, { once: true })
    }
  }

  try {
    while (true) {
      if (signal?.aborted) break
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue

      buffer += decoder.decode(value, { stream: true })
      const drained = drainSseBuffer(buffer)
      buffer = drained.remainder

      for (const event of drained.events) {
        if (signal?.aborted) break
        onEvent(event)
      }
    }

    if (!signal?.aborted) {
      buffer += decoder.decode()
      const finalDrained = drainSseBuffer(buffer)
      for (const event of finalDrained.events) {
        onEvent(event)
      }
      if (finalDrained.remainder.trim()) {
        const trailing = parseSseFrame(finalDrained.remainder)
        if (trailing) onEvent(trailing)
      }
    }
  } finally {
    signal?.removeEventListener("abort", onAbort)
    if (signal?.aborted) {
      await reader.cancel().catch(() => {})
    }
    reader.releaseLock()
  }
}

export async function createAssistantSessionRequest(params: {
  mode: ChatMode
  campaignId?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}): Promise<SessionCreateResponse> {
  const fetchFn = params.fetchImpl ?? globalThis.fetch
  const response = await fetchFn("/api/assistant/sessions", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      mode: params.mode,
      ...(params.campaignId ? { campaignId: params.campaignId } : {}),
    }),
    signal: params.signal,
  })

  if (!response.ok) {
    throw await parseErrorResponse(response)
  }

  return (await response.json()) as SessionCreateResponse
}

export async function streamAssistantMessageRequest(params: {
  sessionToken: string
  mode: ChatMode
  text: string
  idempotencyKey: string
  signal?: AbortSignal
  onEvent: (event: ChatStreamEvent) => void
  fetchImpl?: typeof fetch
}): Promise<void> {
  const fetchFn = params.fetchImpl ?? globalThis.fetch
  const response = await fetchFn("/api/assistant/messages", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "Idempotency-Key": params.idempotencyKey,
    },
    body: JSON.stringify({
      sessionToken: params.sessionToken,
      mode: params.mode,
      text: params.text,
      idempotencyKey: params.idempotencyKey,
    }),
    signal: params.signal,
  })

  if (!response.ok) {
    throw await parseErrorResponse(response)
  }

  if (!response.body) {
    throw new AssistantApiError({
      status: 503,
      code: "empty_stream",
      messageVi: "Không nhận được luồng phản hồi từ trợ lý. Vui lòng thử lại.",
    })
  }

  await consumeAssistantSseStream(response.body, params.onEvent, params.signal)
}

export async function interruptAssistantRunRequest(params: {
  sessionToken: string
  runId: string
  fetchImpl?: typeof fetch
}): Promise<void> {
  const fetchFn = params.fetchImpl ?? globalThis.fetch
  try {
    await fetchFn("/api/assistant/interrupt", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        [ASSISTANT_SESSION_HEADER]: params.sessionToken,
      },
      body: JSON.stringify({
        sessionToken: params.sessionToken,
        runId: params.runId,
      }),
    })
  } catch {
    // Interrupt is best-effort; local AbortController already stops the stream.
  }
}
