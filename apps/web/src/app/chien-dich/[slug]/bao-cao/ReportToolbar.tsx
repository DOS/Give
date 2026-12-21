"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"

import { Button, buttonClass } from "@/components/ui/Button"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  CheckIcon,
  ChevronDownIcon,
  CodeIcon,
  DownloadIcon,
  LedgerIcon,
  LinkIcon,
  PrinterIcon,
} from "@/components/ui/icons"
import { DECREE_93_SCHEMA_VERSION } from "@/lib/decree-93-report"

export interface ReportToolbarProps {
  /** Campaign slug used to link the complete Decree 93 `.zip` dossier download. */
  slug: string
  /** Optional suggested ASCII filename for the `.zip` dossier download. */
  dossierZipFilename?: string
  /** Full canonical public report URL copied to clipboard. */
  canonicalReportUrl: string
  /** Relative or absolute link to the live campaign statement (`/chien-dich/[slug]/sao-ke`). */
  statementUrl: string
  /** Download endpoint for the campaign's public statement CSV. */
  csvDownloadUrl: string
  /** Suggested download filename for the statement CSV. */
  csvFilename?: string
  /** Pre-built, deterministic, zero-PII Decree 93 JSON summary from the server. */
  summaryExportJson: string
  /** Safe ASCII filename for the browser-local JSON download. */
  jsonFilename: string
}

const FEEDBACK_RESET_MS = 3_000
const OBJECT_URL_REVOKE_MS = 1_000

/**
 * Screen-only (`print:hidden`) interactive report toolbar for
 * `/chien-dich/[slug]/bao-cao` (DOS/Give#648).
 *
 * Security, accessibility & boundary invariants:
 * - Imports client-safe modules ONLY (`@/lib/decree-93-report` + UI primitives;
 *   zero `@/server/*` or `@/lib/supabase` imports, passing `client-boundary.test.ts`).
 * - Consumes immutable SSR props so hydration never drifts.
 * - Follows WAI-ARIA APG & `modern-web-guidance` `copy-button`:
 *   - `role="group"` container for standard Tab navigation across mixed
 *     buttons/links, explicit `type="button"`, >= 44px (`min-h-11`) tap
 *     targets, never disables the copy button during feedback.
 *   - Polite live region (`role="status"`, `aria-live="polite"`) stays mounted
 *     outside the buttons and deduplicates repeated VoiceOver announcements.
 * - JSON summary export runs 100% browser-locally via `Blob` + `URL.createObjectURL`
 *   with guaranteed `URL.revokeObjectURL` cleanup (zero extra network requests).
 */
export function ReportToolbar({
  slug,
  dossierZipFilename,
  canonicalReportUrl,
  statementUrl,
  csvDownloadUrl,
  csvFilename,
  summaryExportJson,
  jsonFilename,
}: ReportToolbarProps) {
  const dossierZipUrl = `/chien-dich/${encodeURIComponent(slug)}/bao-cao/export`
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle")
  const [statusMessage, setStatusMessage] = useState("")
  const [statusTone, setStatusTone] = useState<"neutral" | "success" | "warning">("neutral")

  const lastMessageRef = useRef("")
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingObjectUrlsRef = useRef<Set<string>>(new Set())
  const revokeTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())

  useEffect(() => {
    const pendingUrls = pendingObjectUrlsRef.current
    const revokeTimers = revokeTimersRef.current
    return () => {
      if (resetTimerRef.current !== null) clearTimeout(resetTimerRef.current)
      for (const timer of revokeTimers) clearTimeout(timer)
      revokeTimers.clear()
      for (const url of pendingUrls) {
        if (typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(url)
        }
      }
      pendingUrls.clear()
    }
  }, [])

  function announce(message: string, tone: "neutral" | "success" | "warning", nextCopyState?: "copied" | "failed") {
    if (resetTimerRef.current !== null) {
      clearTimeout(resetTimerRef.current)
      resetTimerRef.current = null
    }
    const text = message === lastMessageRef.current ? `${message}\u00a0` : message
    lastMessageRef.current = text
    setStatusMessage(text)
    setStatusTone(tone)
    if (nextCopyState) setCopyState(nextCopyState)

    resetTimerRef.current = setTimeout(() => {
      setCopyState("idle")
      setStatusMessage("")
      setStatusTone("neutral")
      resetTimerRef.current = null
    }, FEEDBACK_RESET_MS)
  }

  function handlePrint() {
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print()
      return
    }
    announce(
      "Trình duyệt hiện không hỗ trợ mở hộp thoại in tự động. Hãy nhấn Ctrl+P hoặc Cmd+P để lưu PDF A4.",
      "warning"
    )
  }

  function handleDownloadJson() {
    if (typeof URL.createObjectURL !== "function") {
      announce("Trình duyệt không hỗ trợ tạo tệp JSON cục bộ.", "warning")
      return
    }

    let objectUrl: string | null = null
    try {
      const blob = new Blob([summaryExportJson], { type: "application/json;charset=utf-8" })
      objectUrl = URL.createObjectURL(blob)
      pendingObjectUrlsRef.current.add(objectUrl)

      const anchor = document.createElement("a")
      anchor.href = objectUrl
      anchor.download = jsonFilename
      anchor.rel = "noopener"
      document.body.append(anchor)
      anchor.click()
      anchor.remove()

      const capturedUrl = objectUrl
      const timer = setTimeout(() => {
        revokeTimersRef.current.delete(timer)
        if (pendingObjectUrlsRef.current.delete(capturedUrl) && typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(capturedUrl)
        }
      }, OBJECT_URL_REVOKE_MS)
      revokeTimersRef.current.add(timer)

      announce(`Đã tải tóm tắt JSON (${DECREE_93_SCHEMA_VERSION}): ${jsonFilename}.`, "success")
    } catch {
      if (objectUrl && pendingObjectUrlsRef.current.delete(objectUrl) && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(objectUrl)
      }
      announce("Không thể tải tệp tóm tắt JSON trên trình duyệt này.", "warning")
    }
  }

  async function handleCopyLink() {
    try {
      if (
        typeof navigator === "undefined" ||
        !navigator.clipboard ||
        typeof navigator.clipboard.writeText !== "function"
      ) {
        throw new Error("Clipboard API unavailable")
      }
      await navigator.clipboard.writeText(canonicalReportUrl)
      announce("Đã sao chép liên kết đối chiếu báo cáo vào bộ nhớ tạm.", "success", "copied")
    } catch {
      announce(
        `Không thể tự sao chép liên kết. Hãy sao chép thủ công địa chỉ: ${canonicalReportUrl}`,
        "warning",
        "failed"
      )
    }
  }

  return (
    <div className="space-y-3 print:hidden" data-report-toolbar>
      <div
        role="group"
        aria-label="Công cụ xuất và đối chiếu báo cáo Nghị định 93"
        className="flex flex-wrap items-center gap-2"
      >
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="min-h-11"
          data-report-action="print"
          onClick={handlePrint}
        >
          <PrinterIcon aria-hidden />
          <span>In / Lưu PDF</span>
        </Button>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          data-report-action="copy"
          data-copied={copyState === "copied" ? "" : undefined}
          data-failed={copyState === "failed" ? "" : undefined}
          onClick={() => void handleCopyLink()}
        >
          {copyState === "copied" ? <CheckIcon aria-hidden /> : <LinkIcon aria-hidden />}
          <span>{copyState === "copied" ? "Đã sao chép liên kết" : "Sao chép liên kết"}</span>
        </Button>

        <Link
          href={statementUrl}
          data-report-action="statement"
          className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11" })}
        >
          <LedgerIcon aria-hidden />
          <span>Xem sao kê gốc</span>
        </Link>
      </div>

      <details data-report-advanced-exports className="group/advanced-exports rounded-md bg-surface print:hidden">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm font-medium text-fg [&::-webkit-details-marker]:hidden">
          <span>Tải dữ liệu kiểm chứng nâng cao (CSV, JSON, .zip)</span>
          <ChevronDownIcon
            width={18}
            height={18}
            className="shrink-0 text-muted transition-transform duration-150 group-open/advanced-exports:rotate-180 motion-reduce:transition-none"
          />
        </summary>

        <div className="border-t border-border px-3 pt-3 pb-3">
          <div role="group" aria-label="Tải dữ liệu kiểm chứng nâng cao" className="flex flex-wrap items-center gap-2">
            <a
              href={csvDownloadUrl}
              download={csvFilename}
              data-report-action="csv"
              className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11" })}
            >
              <DownloadIcon aria-hidden />
              <span>Tải CSV sao kê</span>
            </a>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              data-report-action="json"
              onClick={handleDownloadJson}
            >
              <CodeIcon aria-hidden />
              <span>Tải tóm tắt JSON</span>
            </Button>

            <span className="inline-flex items-center gap-2 print:hidden">
              <a
                href={dossierZipUrl}
                download={dossierZipFilename ?? true}
                data-report-action="dossier-zip"
                className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11 print:hidden" })}
              >
                <DownloadIcon aria-hidden />
                <span>Tải trọn bộ hồ sơ (.zip)</span>
              </a>
              <InfoTip
                id="report-dossier-zip-info"
                label="Giải thích gói hồ sơ đối chiếu (.zip) và mã kiểm chứng nguyên vẹn"
              >
                Gói .zip gồm bản tóm tắt JSON, bản chữ Markdown, sao kê CSV, phân bổ giải ngân và tệp mã kiểm chứng toàn
                vẹn dữ liệu (SHA-256). Bạn có thể tự kiểm tra trực tiếp trên trình duyệt tại
                /minh-bach#kiem-chung-ho-so.
              </InfoTip>
            </span>
          </div>
        </div>
      </details>

      {/* Live region kept mounted outside the toolbar controls per modern-web-guidance. */}
      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-report-toolbar-status
        className={
          statusMessage
            ? statusTone === "warning"
              ? "text-sm font-medium text-warning"
              : "text-sm font-medium text-primary"
            : "sr-only"
        }
      >
        {statusMessage}
      </p>
    </div>
  )
}
