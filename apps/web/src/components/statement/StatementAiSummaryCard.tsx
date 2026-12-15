"use client"

import { useEffect, useId, useRef, useState } from "react"

import { Badge } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Card, CardTitle } from "@/components/ui/Card"
import { AlertCircleIcon, CheckBadgeIcon, CheckIcon, LinkIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import type { StatementAiSummaryApiRequest, StatementAiSummaryOutput } from "@/lib/statement-ai-summary"
import { cn } from "@/lib/utils"

function SpinnerIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={18}
      height={18}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden="true"
      focusable="false"
      className="shrink-0 animate-spin motion-reduce:animate-none"
    >
      <circle cx="12" cy="12" r="9" className="opacity-25" />
      <path d="M21 12a9 9 0 0 0-9-9" strokeLinecap="round" />
    </svg>
  )
}

const PRIVACY_INFOTIP_VI =
  "Bản tóm tắt chỉ tổng hợp số giao dịch, tổng thu/chi VND và trạng thái đối soát số dư theo Nghị định 93/2021/NĐ-CP và Nghị định 13/2023/NĐ-CP. Tuyệt đối không gửi họ tên, số tài khoản, số điện thoại, nội dung chuyển khoản hay tệp sao kê."

interface SummaryRunState {
  requestKey: string
  status: "idle" | "loading" | "ready" | "error"
  summary: StatementAiSummaryOutput | null
  errorVi: string | null
  copied: boolean
  liveMessage: string
}

export interface StatementAiSummaryCardProps {
  request: StatementAiSummaryApiRequest
  headingLevel?: "h2" | "h3"
  className?: string
}

export function StatementAiSummaryCard({ request, headingLevel = "h2", className }: StatementAiSummaryCardProps) {
  const headingId = useId()
  const requestKey = JSON.stringify(request)

  const [runState, setRunState] = useState<SummaryRunState>(() => ({
    requestKey,
    status: "idle",
    summary: null,
    errorVi: null,
    copied: false,
    liveMessage: "",
  }))

  const activeRun = runState.requestKey === requestKey ? runState : null
  const status = activeRun?.status ?? "idle"
  const summary = activeRun?.summary ?? null
  const errorVi = activeRun?.errorVi ?? null
  const copied = activeRun?.copied ?? false
  const liveMessage = activeRun?.liveMessage ?? ""

  const abortRef = useRef<AbortController | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activeRequestKeyRef = useRef(requestKey)

  useEffect(() => {
    activeRequestKeyRef.current = requestKey
    abortRef.current?.abort()
    abortRef.current = null
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current)
      copyTimerRef.current = null
    }
  }, [requestKey])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  async function handleGenerateSummary() {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const initiatedKey = requestKey

    setRunState({
      requestKey: initiatedKey,
      status: "loading",
      summary: null,
      errorVi: null,
      copied: false,
      liveMessage: "Đang tổng hợp số liệu sao kê...",
    })

    try {
      const response = await fetch("/api/statement-checker/ai-summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: initiatedKey,
        signal: controller.signal,
      })

      const payload = (await response.json().catch(() => null)) as {
        summary?: StatementAiSummaryOutput
        messageVi?: string
      } | null

      if (controller.signal.aborted || activeRequestKeyRef.current !== initiatedKey) {
        return
      }

      if (!response.ok || !payload?.summary) {
        const fallbackMsg = "Không thể tải bản tóm tắt sao kê lúc này. Vui lòng thử lại sau ít phút."
        const message = payload?.messageVi ?? fallbackMsg
        setRunState({
          requestKey: initiatedKey,
          status: "error",
          summary: null,
          errorVi: message,
          copied: false,
          liveMessage: message,
        })
        return
      }

      const nextSummary = payload.summary
      setRunState({
        requestKey: initiatedKey,
        status: "ready",
        summary: nextSummary,
        errorVi: null,
        copied: false,
        liveMessage: `Đã tạo bản tóm tắt sao kê: ${nextSummary.headlineVi}`,
      })
    } catch (err) {
      if (
        controller.signal.aborted ||
        activeRequestKeyRef.current !== initiatedKey ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        return
      }
      const fallbackError = "Không thể kết nối máy chủ để tạo tóm tắt sao kê. Vui lòng kiểm tra mạng và thử lại."
      setRunState({
        requestKey: initiatedKey,
        status: "error",
        summary: null,
        errorVi: fallbackError,
        copied: false,
        liveMessage: fallbackError,
      })
    }
  }

  async function handleCopySummary() {
    if (!summary) return
    const currentKey = requestKey
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary.shareableSummaryVi)
      }
      const copiedMsg = "Đã sao chép bản tóm tắt sao kê vào bộ nhớ tạm."
      setRunState((prev) => {
        if (prev.requestKey !== currentKey) return prev
        return { ...prev, copied: true, liveMessage: copiedMsg }
      })
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = setTimeout(() => {
        setRunState((prev) => {
          if (prev.requestKey !== currentKey) return prev
          return { ...prev, copied: false }
        })
      }, 2500)
    } catch {
      const copyErrorMsg = "Trình duyệt không cho phép sao chép tự động."
      setRunState((prev) => {
        if (prev.requestKey !== currentKey) return prev
        return { ...prev, liveMessage: copyErrorMsg }
      })
    }
  }

  const isLoading = status === "loading"

  return (
    <Card
      role="region"
      aria-labelledby={headingId}
      data-statement-ai-summary
      className={cn("min-w-0 space-y-4 print:hidden", className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle as={headingLevel} id={headingId}>
              Tóm tắt sao kê thông minh
            </CardTitle>
            <Badge tone="brand" data-ai-summary-privacy-badge>
              0 byte thông tin cá nhân
            </Badge>
            <InfoTip label="Tìm hiểu cơ chế bảo mật tóm tắt sao kê">{PRIVACY_INFOTIP_VI}</InfoTip>
          </div>
          <p className="text-sm text-muted">
            Tổng hợp nhanh dòng tiền thu/chi, tỷ lệ chứng từ đối soát và các điểm cần lưu ý chỉ với 1 chạm.
          </p>
        </div>

        <Button
          type="button"
          variant="secondary"
          className="min-h-11 shrink-0 gap-2"
          data-ai-summary-trigger
          disabled={isLoading}
          aria-busy={isLoading}
          onClick={handleGenerateSummary}
        >
          {isLoading ? (
            <>
              <SpinnerIcon />
              <span>Đang tổng hợp sao kê...</span>
            </>
          ) : (
            <>
              <SparkIcon width={16} height={16} className="shrink-0 text-primary" />
              <span>Tóm tắt sao kê bằng AI (1 chạm)</span>
            </>
          )}
        </Button>
      </div>

      <p className="sr-only" aria-live="polite" data-ai-summary-live>
        {liveMessage}
      </p>

      {errorVi ? (
        <div
          role="alert"
          data-ai-summary-error
          className="rounded border border-warning bg-warning-soft px-3 py-2.5 text-sm text-fg"
        >
          {errorVi}
        </div>
      ) : null}

      {summary ? (
        <div data-ai-summary-result className="space-y-4 rounded-md border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {summary.provider === "dosclaw" ? (
              <Badge tone="brand" data-ai-summary-provider="dosclaw">
                Give AI · DOS Claw
              </Badge>
            ) : (
              <Badge tone="info" data-ai-summary-provider="deterministic">
                Tóm tắt chuẩn tự động
              </Badge>
            )}

            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11 gap-1.5"
              data-ai-summary-copy
              onClick={handleCopySummary}
            >
              {copied ? (
                <>
                  <CheckIcon width={16} height={16} className="shrink-0 text-accent" />
                  <span>Đã sao chép tóm tắt</span>
                </>
              ) : (
                <>
                  <LinkIcon width={16} height={16} className="shrink-0 text-muted" />
                  <span>Sao chép tóm tắt</span>
                </>
              )}
            </Button>
          </div>

          <div className="space-y-2">
            <p data-ai-summary-headline className="text-base font-semibold text-fg tabular-nums">
              {summary.headlineVi}
            </p>
            <p data-ai-summary-digest className="text-sm text-fg tabular-nums">
              {summary.inflowOutflowDigestVi}
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold tracking-wider text-muted uppercase">Điểm sáng minh bạch</p>
            <ul data-ai-summary-highlights className="space-y-1.5 text-sm text-fg tabular-nums">
              {summary.transparencyHighlightsVi.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <CheckBadgeIcon width={16} height={16} className="mt-0.5 shrink-0 text-accent" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {summary.watchoutsVi.length > 0 ? (
            <div
              data-ai-summary-watchouts
              className="space-y-1.5 rounded border border-warning bg-warning-soft p-3 text-sm text-fg tabular-nums"
            >
              <p className="flex items-center gap-1.5 text-xs font-semibold text-warning">
                <AlertCircleIcon width={16} height={16} className="shrink-0" />
                <span>Điểm cần lưu ý đối soát</span>
              </p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-fg">
                {summary.watchoutsVi.map((watchout) => (
                  <li key={watchout}>{watchout}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <p data-ai-summary-decree93 className="border-t border-border pt-3 text-xs text-muted">
            {summary.decree93NoteVi}
          </p>
        </div>
      ) : null}
    </Card>
  )
}
