"use client"

import Link from "next/link"
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react"

import { Badge } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { LockIcon, MessageIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { Label } from "@/components/ui/Label"
import { Textarea } from "@/components/ui/Textarea"
import {
  DOSCLAW_CHAT_MAX_MESSAGE_CHARS,
  QUICK_PROMPTS_BY_MODE,
  type ChatMessage,
  type ChatMode,
  type ChatProvider,
  type ChatStreamEvent,
  type OrganizerChatScope,
  type QuickPrompt,
} from "@/lib/dosclaw-chat/types"
import { cn } from "@/lib/utils"

import {
  AssistantApiError,
  createAssistantSessionRequest,
  extractReferencedGiveRoutes,
  formatRetryAfterVi,
  generateIdempotencyKey,
  interruptAssistantRunRequest,
  streamAssistantMessageRequest,
} from "./sse-client"

export interface DosClawChatPanelProps {
  mode: ChatMode
  campaignId?: string
  initialContextPrompt?: string
  scopeNoticeVi?: string
  sendButtonVariant?: "primary" | "secondary"
  titleVi?: string
  subtitleVi?: string
  quickPrompts?: readonly QuickPrompt[]
  compact?: boolean
  headingLevel?: "h2" | "h3"
  className?: string
  /** Optional `fetch` override for tests; defaults to `globalThis.fetch`. */
  fetchImpl?: typeof fetch
}

interface ChatErrorBanner {
  code: string
  messageVi: string
  retryAfterSeconds?: number
  retryable: boolean
  tone: "warning" | "danger"
}

interface PendingTurnRetry {
  text: string
  idempotencyKey: string
}

const DEFAULT_TITLES_VI: Readonly<Record<ChatMode, string>> = {
  public: "Trợ lý AI Give",
  organizer: "Trợ lý chuẩn bị chiến dịch",
  admin: "Trợ lý thẩm định minh bạch",
}

const DEFAULT_SUBTITLES_VI: Readonly<Record<ChatMode, string>> = {
  public: "Hỏi nhanh về Nghị định 93/2021, mô hình không giữ tiền, lập dự toán, CSR 1:1 và phòng chống gian lận.",
  organizer: "Hỗ trợ hoàn thiện câu chuyện chiến dịch, bảng dự toán, mốc giải ngân và hồ sơ chứng từ minh bạch.",
  admin: "Hỗ trợ đối chiếu tuân thủ Nghị định 93, cờ đỏ gian lận và danh sách kiểm tra thẩm định khách quan.",
}

const DECREE_13_REMINDER_VI =
  "Không nhập CCCD, số tài khoản đầy đủ hay thông tin nhạy cảm; hội thoại chỉ lưu tạm trong phiên hiện tại."

const CONTENT_ONLY_DEFAULT_NOTICE_VI =
  "Bạn đang trò chuyện với quyền biên tập viên nội dung: trợ lý chỉ tham chiếu thông tin nội dung chiến dịch và ẩn hoàn toàn thông tin tài khoản, liên hệ của chủ chiến dịch."

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  return (error as { name?: string }).name === "AbortError"
}

function makeMessageId(prefix: string): string {
  const cryptoObj = globalThis.crypto
  if (cryptoObj && typeof cryptoObj.randomUUID === "function") {
    return `${prefix}_${cryptoObj.randomUUID()}`
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

function AssistantMessageBody({ text }: { text: string }) {
  const referencedRoutes = extractReferencedGiveRoutes(text)

  return (
    <div className="min-w-0 space-y-3">
      <p className="max-w-[68ch] text-base break-words whitespace-pre-wrap text-fg">{text}</p>

      {referencedRoutes.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1" data-assistant-referenced-links>
          {referencedRoutes.map((route) => (
            <Link
              key={route.href}
              href={route.href}
              className="inline-flex min-h-11 items-center rounded bg-primary-soft px-3 text-sm font-semibold text-primary transition-colors duration-150 hover:bg-border"
            >
              {route.label} →
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Reusable Give v23 streaming assistant widget backed by `/api/assistant/*`.
 *
 * Security & privacy invariants:
 * - Keeps `sessionToken` and all conversation messages strictly in React RAM
 *   (zero `localStorage`, zero `sessionStorage`, zero query-string tokens).
 * - Renders assistant replies as safe plain text with strict allowlisted
 *   canonical Give `<Link>`s (zero `dangerouslySetInnerHTML`, zero raw HTML).
 * - IME-safe `Enter` submit (`isComposing`, `keyCode === 229`, and Safari
 *   `compositionend` timestamp guard) while `Shift+Enter` inserts a newline.
 * - Strictly follows DESIGN.md semantic tokens, zero nested `.card .card`,
 *   configurable `sendButtonVariant`, `min-h-11` targets, and `tabular-nums`.
 */
export function DosClawChatPanel({
  mode,
  campaignId,
  initialContextPrompt,
  scopeNoticeVi,
  sendButtonVariant = "primary",
  titleVi,
  subtitleVi,
  quickPrompts,
  compact = false,
  headingLevel = "h3",
  className,
  fetchImpl,
}: DosClawChatPanelProps) {
  const baseId = useId()
  const textareaId = `${baseId}-prompt`
  const hintId = `${baseId}-privacy-hint`
  const counterId = `${baseId}-char-count`
  const headingId = `${baseId}-heading`

  const [draft, setDraft] = useState(() => initialContextPrompt ?? "")
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [streamingText, setStreamingText] = useState("")
  const [isStreaming, setIsStreaming] = useState(false)
  const [isStopping, setIsStopping] = useState(false)
  const [provider, setProvider] = useState<ChatProvider | null>(null)
  const [sessionScope, setSessionScope] = useState<OrganizerChatScope | undefined>(undefined)
  const [sessionNoticeVi, setSessionNoticeVi] = useState<string | undefined>(undefined)
  const [errorBanner, setErrorBanner] = useState<ChatErrorBanner | null>(null)
  const [pendingRetry, setPendingRetry] = useState<PendingTurnRetry | null>(null)
  const [liveStatus, setLiveStatus] = useState("")
  const [validationError, setValidationError] = useState<string | null>(null)

  // Strictly RAM-only session state and stream lifecycle refs (never persisted).
  const sessionTokenRef = useRef<string | null>(null)
  const activeRunIdRef = useRef<string | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const lastCompositionEndAtRef = useRef<number | null>(null)
  const formRef = useRef<HTMLFormElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const transcriptEndRef = useRef<HTMLDivElement | null>(null)
  const previousContextPromptRef = useRef<string | undefined>(initialContextPrompt)
  const previousScopeKeyRef = useRef<string>(`${mode}:${campaignId ?? ""}`)

  const resolvedPrompts = quickPrompts ?? QUICK_PROMPTS_BY_MODE[mode]
  const resolvedTitle = titleVi ?? DEFAULT_TITLES_VI[mode]
  const resolvedSubtitle = subtitleVi ?? DEFAULT_SUBTITLES_VI[mode]
  const effectiveScopeNotice =
    scopeNoticeVi ??
    (mode === "organizer" && sessionScope === "content_only" ? CONTENT_ONLY_DEFAULT_NOTICE_VI : undefined)

  // Sync updated `initialContextPrompt` when Organizer/Admin triggers prefill a new question.
  useEffect(() => {
    if (
      initialContextPrompt !== undefined &&
      initialContextPrompt !== previousContextPromptRef.current &&
      initialContextPrompt.trim().length > 0
    ) {
      setDraft(initialContextPrompt)
      setValidationError(null)
    }
    previousContextPromptRef.current = initialContextPrompt
  }, [initialContextPrompt])

  // Reset RAM session if `mode` or `campaignId` changes while mounted.
  useEffect(() => {
    const nextScopeKey = `${mode}:${campaignId ?? ""}`
    if (previousScopeKeyRef.current !== nextScopeKey) {
      previousScopeKeyRef.current = nextScopeKey
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
      sessionTokenRef.current = null
      activeRunIdRef.current = null
      setMessages([])
      setStreamingText("")
      setIsStreaming(false)
      setIsStopping(false)
      setProvider(null)
      setSessionScope(undefined)
      setSessionNoticeVi(undefined)
      setErrorBanner(null)
      setPendingRetry(null)
    }

    return () => {
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
      sessionTokenRef.current = null
      activeRunIdRef.current = null
    }
  }, [mode, campaignId])

  // Keep latest message visible without violating reduced-motion preference.
  useEffect(() => {
    if (messages.length === 0 && !streamingText) return
    const target = transcriptEndRef.current
    if (target && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ block: "nearest" })
    }
  }, [messages.length, streamingText])

  async function ensureSession(signal: AbortSignal): Promise<string> {
    if (sessionTokenRef.current) {
      return sessionTokenRef.current
    }

    const created = await createAssistantSessionRequest({
      mode,
      campaignId,
      signal,
      fetchImpl,
    })

    sessionTokenRef.current = created.sessionToken
    setProvider(created.provider)
    setSessionScope(created.scope)
    setSessionNoticeVi(created.noticeVi)
    return created.sessionToken
  }

  async function executeSend(rawText: string, retryOptions?: { idempotencyKey: string; skipAppendUser?: boolean }) {
    const trimmed = rawText.trim()
    if (!trimmed) {
      setValidationError("Vui lòng nhập câu hỏi trước khi gửi.")
      return
    }
    if (trimmed.length > DOSCLAW_CHAT_MAX_MESSAGE_CHARS) {
      setValidationError(`Câu hỏi tối đa ${DOSCLAW_CHAT_MAX_MESSAGE_CHARS.toLocaleString("vi-VN")} ký tự.`)
      return
    }
    if (isStreaming) return

    const idempotencyKey = retryOptions?.idempotencyKey ?? generateIdempotencyKey()
    setValidationError(null)
    setErrorBanner(null)
    setPendingRetry(null)
    setStreamingText("")
    setIsStreaming(true)
    setIsStopping(false)
    setLiveStatus("Trợ lý đang xử lý câu hỏi của bạn...")

    if (!retryOptions?.skipAppendUser) {
      setMessages((prev) => [
        ...prev,
        {
          id: makeMessageId("usr"),
          role: "user",
          text: trimmed,
        },
      ])
      setDraft("")
    }

    const controller = new AbortController()
    abortControllerRef.current = controller
    activeRunIdRef.current = null

    let draftBuffer = ""
    let finalizedMessage = false
    let receivedStreamError = false

    const handleStreamEvent = (event: ChatStreamEvent) => {
      switch (event.type) {
        case "session.status_running": {
          activeRunIdRef.current = event.runId
          setLiveStatus("Trợ lý đang soạn câu trả lời...")
          break
        }
        case "agent.message_delta": {
          draftBuffer += event.text
          setStreamingText(draftBuffer)
          break
        }
        case "agent.message_snapshot": {
          draftBuffer = event.text
          setStreamingText(draftBuffer)
          break
        }
        case "agent.message": {
          finalizedMessage = true
          draftBuffer = event.text
          setStreamingText("")
          setMessages((prev) => [
            ...prev,
            {
              id: makeMessageId("ast"),
              role: "assistant",
              text: event.text,
            },
          ])
          break
        }
        case "session.status_idle": {
          if (!finalizedMessage && draftBuffer.trim()) {
            finalizedMessage = true
            const finalText = draftBuffer
            setStreamingText("")
            setMessages((prev) => [
              ...prev,
              {
                id: makeMessageId("ast"),
                role: "assistant",
                text: finalText,
              },
            ])
          }
          setLiveStatus("Trợ lý đã trả lời xong.")
          break
        }
        case "session.error": {
          receivedStreamError = true
          const retryAfterSeconds = event.retryAfterSeconds
          const retryHint =
            retryAfterSeconds !== undefined ? ` Bạn có thể thử lại sau ${formatRetryAfterVi(retryAfterSeconds)}.` : ""
          const messageVi =
            event.messageVi ?? `Không thể hoàn tất phản hồi lúc này.${retryHint || " Vui lòng thử lại sau giây lát."}`
          setErrorBanner({
            code: event.code,
            messageVi,
            retryAfterSeconds,
            retryable: true,
            tone: event.code === "agent_starting" || event.code === "session_busy" ? "warning" : "danger",
          })
          setPendingRetry({ text: trimmed, idempotencyKey })
          setLiveStatus(messageVi)
          break
        }
      }
    }

    try {
      const hadExistingToken = sessionTokenRef.current !== null
      let token = await ensureSession(controller.signal)

      try {
        await streamAssistantMessageRequest({
          sessionToken: token,
          mode,
          text: trimmed,
          idempotencyKey,
          signal: controller.signal,
          onEvent: handleStreamEvent,
          fetchImpl,
        })
      } catch (err) {
        // Transparently re-mint an expired session token once while preserving the same Idempotency-Key.
        if (
          hadExistingToken &&
          err instanceof AssistantApiError &&
          err.status === 401 &&
          err.code === "invalid_session_token" &&
          !controller.signal.aborted
        ) {
          sessionTokenRef.current = null
          token = await ensureSession(controller.signal)
          await streamAssistantMessageRequest({
            sessionToken: token,
            mode,
            text: trimmed,
            idempotencyKey,
            signal: controller.signal,
            onEvent: handleStreamEvent,
            fetchImpl,
          })
        } else {
          throw err
        }
      }

      if (!finalizedMessage && !receivedStreamError && draftBuffer.trim()) {
        const finalText = draftBuffer
        setMessages((prev) => [
          ...prev,
          {
            id: makeMessageId("ast"),
            role: "assistant",
            text: finalText,
          },
        ])
        setLiveStatus("Trợ lý đã trả lời xong.")
      }
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) {
        if (!finalizedMessage && draftBuffer.trim()) {
          const partialText = draftBuffer
          setMessages((prev) => [
            ...prev,
            {
              id: makeMessageId("ast"),
              role: "assistant",
              text: partialText,
            },
          ])
        }
        setLiveStatus("Đã dừng phản hồi của trợ lý.")
      } else if (err instanceof AssistantApiError) {
        const isServiceStarting =
          err.status === 503 && (err.code === "agent_starting" || err.code === "agent_unavailable")
        const isRateLimited = err.status === 429 || err.code === "rate_limited"
        const retryable = err.status !== 401 && err.status !== 403 && err.status !== 400
        setErrorBanner({
          code: err.code,
          messageVi: err.messageVi,
          retryAfterSeconds: err.retryAfterSeconds,
          retryable,
          tone: isServiceStarting || isRateLimited ? "warning" : "danger",
        })
        if (retryable) {
          setPendingRetry({ text: trimmed, idempotencyKey })
        }
        setLiveStatus(err.messageVi)
      } else {
        const fallbackMsg = "Kết nối tới trợ lý bị gián đoạn. Vui lòng thử lại sau giây lát."
        setErrorBanner({
          code: "network_error",
          messageVi: fallbackMsg,
          retryable: true,
          tone: "danger",
        })
        setPendingRetry({ text: trimmed, idempotencyKey })
        setLiveStatus(fallbackMsg)
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
      }
      activeRunIdRef.current = null
      setStreamingText("")
      setIsStreaming(false)
      setIsStopping(false)
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void executeSend(draft)
  }

  function handleTextareaKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey) return

    // IME-safe Enter-to-submit (modern-web-guidance `ime-safe-enter-submit`):
    // Block submission while composing via native `isComposing`, `keyCode === 229`,
    // or Safari's out-of-order `compositionend` -> `keydown` 50ms window.
    const nativeEvent = event.nativeEvent as globalThis.KeyboardEvent
    if (nativeEvent.isComposing || event.keyCode === 229) {
      return
    }
    if (
      lastCompositionEndAtRef.current !== null &&
      Math.abs(nativeEvent.timeStamp - lastCompositionEndAtRef.current) < 50
    ) {
      return
    }

    event.preventDefault()
    if (!isStreaming && draft.trim().length > 0 && draft.trim().length <= DOSCLAW_CHAT_MAX_MESSAGE_CHARS) {
      if (typeof formRef.current?.requestSubmit === "function") {
        formRef.current.requestSubmit()
      } else {
        void executeSend(draft)
      }
    }
  }

  function handleStop() {
    if (!isStreaming) return
    setIsStopping(true)

    const token = sessionTokenRef.current
    const runId = activeRunIdRef.current
    abortControllerRef.current?.abort()

    if (token && runId) {
      void interruptAssistantRunRequest({
        sessionToken: token,
        runId,
        fetchImpl,
      })
    }
  }

  function handleResetConversation() {
    const token = sessionTokenRef.current
    const runId = activeRunIdRef.current

    abortControllerRef.current?.abort()
    abortControllerRef.current = null

    if (token && runId) {
      void interruptAssistantRunRequest({
        sessionToken: token,
        runId,
        fetchImpl,
      })
    }

    sessionTokenRef.current = null
    activeRunIdRef.current = null
    setMessages([])
    setStreamingText("")
    setIsStreaming(false)
    setIsStopping(false)
    setProvider(null)
    setSessionScope(undefined)
    setSessionNoticeVi(undefined)
    setErrorBanner(null)
    setPendingRetry(null)
    setValidationError(null)
    setDraft("")
    setLiveStatus("Đã bắt đầu cuộc trò chuyện mới.")
    textareaRef.current?.focus()
  }

  function handleQuickPromptClick(prompt: QuickPrompt) {
    if (isStreaming) return
    void executeSend(prompt.promptVi)
  }

  function handleRetry() {
    if (!pendingRetry || isStreaming) return
    void executeSend(pendingRetry.text, {
      idempotencyKey: pendingRetry.idempotencyKey,
      skipAppendUser: true,
    })
  }

  const charCount = draft.length
  const isOverLimit = charCount > DOSCLAW_CHAT_MAX_MESSAGE_CHARS
  const canSend = !isStreaming && draft.trim().length > 0 && !isOverLimit
  const hasConversation = messages.length > 0 || streamingText.length > 0 || errorBanner !== null

  const HeadingTag = headingLevel

  return (
    <div
      data-dosclaw-chat-panel
      data-chat-mode={mode}
      className={cn("min-w-0 card", compact ? "p-4" : "p-4 sm:p-6", className)}
    >
      {/* Header row: title, provider status badge, and New Conversation reset */}
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
              <SparkIcon width={20} height={20} />
            </span>
            <HeadingTag id={headingId} className="text-h3 text-fg">
              {resolvedTitle}
            </HeadingTag>
            {provider === "dosclaw" ? (
              <Badge tone="brand" data-assistant-provider="dosclaw">
                DOS Claw Agent
              </Badge>
            ) : provider === "guided" ? (
              <Badge tone="neutral" data-assistant-provider="guided">
                Hướng dẫn chuẩn Give
              </Badge>
            ) : (
              <Badge tone="neutral" data-assistant-provider="ready">
                Sẵn sàng hỗ trợ
              </Badge>
            )}
          </div>
          {resolvedSubtitle && <p className="max-w-[68ch] text-sm text-muted">{resolvedSubtitle}</p>}
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={handleResetConversation}
          disabled={!hasConversation && !draft.trim()}
          className="min-h-11 shrink-0 self-start"
          data-assistant-reset
        >
          Cuộc trò chuyện mới
        </Button>
      </div>

      {/* Optional scope notice (e.g. #264 editor content_only) */}
      {effectiveScopeNotice && (
        <Callout tone="info" className="mt-4" data-assistant-scope-notice>
          <p className="text-sm text-fg">{effectiveScopeNotice}</p>
        </Callout>
      )}

      {/* Optional runtime fallback notice returned by /api/assistant/sessions */}
      {sessionNoticeVi && (
        <Callout tone="neutral" className="mt-4" data-assistant-session-notice>
          <p className="text-sm text-fg">{sessionNoticeVi}</p>
        </Callout>
      )}

      {/* Quick-prompt starter chips (no borders inside card per DESIGN.md 1 & 6) */}
      {resolvedPrompts.length > 0 && (
        <div className="mt-4 space-y-2" data-assistant-quick-prompts>
          <p className="text-sm font-medium text-muted">Câu hỏi gợi ý nhanh</p>
          <div className="flex flex-wrap gap-2">
            {resolvedPrompts.map((prompt) => (
              <button
                key={prompt.id}
                type="button"
                disabled={isStreaming}
                onClick={() => handleQuickPromptClick(prompt)}
                data-quick-prompt-id={prompt.id}
                className="inline-flex min-h-11 items-center rounded bg-surface px-3 py-2 text-left text-sm font-medium text-fg transition-colors duration-150 hover:bg-border disabled:cursor-not-allowed disabled:opacity-60"
              >
                {prompt.labelVi}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Conversation transcript */}
      <div
        role="log"
        aria-labelledby={headingId}
        aria-busy={isStreaming}
        data-assistant-transcript
        className={cn(
          "mt-4 min-w-0 space-y-4 overflow-y-auto rounded-md bg-bg py-2",
          compact ? "max-h-96" : "max-h-[34rem]"
        )}
      >
        {messages.length === 0 && !streamingText ? (
          <div className="flex flex-col items-center justify-center rounded-md bg-surface px-4 py-12 text-center">
            <MessageIcon width={40} height={40} className="text-muted" />
            <p className="mt-3 text-base font-semibold text-fg">Bắt đầu đặt câu hỏi với Trợ lý AI Give</p>
            <p className="mt-1 max-w-[48ch] text-sm text-muted">
              Chọn một câu hỏi gợi ý phía trên hoặc nhập nội dung cần tra cứu bên dưới. Câu trả lời xuất hiện trực tiếp
              từng phần.
            </p>
          </div>
        ) : (
          <ol className="space-y-4">
            {messages.map((message) => (
              <li
                key={message.id}
                data-message-role={message.role}
                className={cn("flex min-w-0 flex-col", message.role === "user" ? "items-end" : "items-start")}
              >
                <span className="mb-1 text-sm font-medium text-muted">
                  {message.role === "user"
                    ? "Bạn"
                    : provider === "dosclaw"
                      ? "DOS Claw · Trợ lý AI Give"
                      : "Trợ lý AI Give"}
                </span>
                <div
                  className={cn(
                    "max-w-full min-w-0 rounded-md px-4 py-3 sm:max-w-[85%]",
                    message.role === "user" ? "bg-primary-soft text-fg" : "bg-surface text-fg"
                  )}
                >
                  {message.role === "user" ? (
                    <p className="max-w-[68ch] text-base break-words whitespace-pre-wrap text-fg">{message.text}</p>
                  ) : (
                    <AssistantMessageBody text={message.text} />
                  )}
                </div>
              </li>
            ))}

            {isStreaming && (
              <li data-message-role="assistant-streaming" className="flex min-w-0 flex-col items-start">
                <span className="mb-1 text-sm font-medium text-muted">
                  {provider === "dosclaw" ? "DOS Claw · đang phản hồi..." : "Trợ lý AI Give · đang phản hồi..."}
                </span>
                <div className="max-w-full min-w-0 rounded-md bg-surface px-4 py-3 text-fg sm:max-w-[85%]">
                  {streamingText ? (
                    <AssistantMessageBody text={streamingText} />
                  ) : (
                    <p className="text-sm text-muted">Đang kết nối và chuẩn bị câu trả lời...</p>
                  )}
                </div>
              </li>
            )}
          </ol>
        )}
        <div ref={transcriptEndRef} />
      </div>

      {/* Calm retry / rate-limit / service-starting banner */}
      {errorBanner && (
        <Callout
          tone={errorBanner.tone}
          role="alert"
          className="mt-4"
          data-assistant-error
          data-error-code={errorBanner.code}
        >
          <p className="text-sm text-fg">{errorBanner.messageVi}</p>
          {errorBanner.retryAfterSeconds !== undefined && (
            <p className="text-sm text-muted tabular-nums" data-retry-after-seconds={errorBanner.retryAfterSeconds}>
              Thời gian chờ đề xuất: {formatRetryAfterVi(errorBanner.retryAfterSeconds)} (
              {errorBanner.retryAfterSeconds} giây).
            </p>
          )}
          {errorBanner.retryable && pendingRetry && (
            <div className="pt-1">
              <Button
                variant="secondary"
                size="sm"
                onClick={handleRetry}
                disabled={isStreaming}
                className="min-h-11"
                data-assistant-retry
              >
                Thử lại câu hỏi vừa gửi
              </Button>
            </div>
          )}
        </Callout>
      )}

      {/* Composer form */}
      <form ref={formRef} onSubmit={handleFormSubmit} className="mt-4 space-y-3 border-t border-border pt-4" noValidate>
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <Label htmlFor={textareaId} className="mb-2">
              Câu hỏi của bạn
            </Label>
            <span
              id={counterId}
              data-assistant-char-count
              className={cn("text-sm tabular-nums", isOverLimit ? "font-semibold text-danger" : "text-muted")}
            >
              {charCount.toLocaleString("vi-VN")} / {DOSCLAW_CHAT_MAX_MESSAGE_CHARS.toLocaleString("vi-VN")} ký tự
            </span>
          </div>

          <Textarea
            ref={textareaRef}
            id={textareaId}
            name="prompt"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value)
              if (validationError) setValidationError(null)
            }}
            onCompositionEnd={(event) => {
              lastCompositionEndAtRef.current = event.nativeEvent.timeStamp
            }}
            onKeyDown={handleTextareaKeyDown}
            maxLength={DOSCLAW_CHAT_MAX_MESSAGE_CHARS}
            rows={compact ? 3 : 4}
            placeholder="Nhập câu hỏi về Nghị định 93, lập dự toán, CSR 1:1 hoặc kiểm tra minh bạch… (Nhấn Enter để gửi, Shift+Enter để xuống dòng)"
            aria-describedby={`${hintId} ${counterId}`}
            aria-invalid={validationError ? true : undefined}
            disabled={isStreaming}
            data-assistant-input
          />

          {validationError && (
            <p role="alert" className="mt-2 text-sm font-medium text-danger" data-assistant-validation-error>
              {validationError}
            </p>
          )}

          <p id={hintId} className="mt-2 flex items-start gap-2 text-sm text-muted" data-decree13-reminder>
            <LockIcon width={16} height={16} className="mt-0.5 shrink-0 text-primary" />
            <span>{DECREE_13_REMINDER_VI}</span>
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-1.5 text-sm text-muted">
            <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
            <span>Enter để gửi · Shift+Enter xuống dòng</span>
          </p>

          <div className="flex flex-wrap items-center gap-2">
            {isStreaming && (
              <Button
                type="button"
                variant="danger"
                onClick={handleStop}
                disabled={isStopping}
                className="min-h-11 max-sm:w-full"
                data-assistant-stop
              >
                Dừng trả lời
              </Button>
            )}
            <Button
              type="submit"
              variant={sendButtonVariant}
              disabled={!canSend}
              className="min-h-11 max-sm:w-full"
              data-assistant-send
            >
              {isStreaming ? "Đang trả lời..." : "Gửi câu hỏi"}
            </Button>
          </div>
        </div>
      </form>

      {/* Centralized polite live region for assistive-tech status announcements */}
      <p role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-assistant-live-status>
        {liveStatus}
      </p>
    </div>
  )
}
