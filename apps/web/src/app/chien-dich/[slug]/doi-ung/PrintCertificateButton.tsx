"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"

import { Button, buttonClass } from "@/components/ui/Button"
import { CheckIcon, LedgerIcon, LinkIcon, PrinterIcon } from "@/components/ui/icons"
import { resolveDisplayOrigin } from "@/lib/auth/origin"

export interface PrintCertificateButtonProps {
  /**
   * Raw configured `siteOrigin()` from the server (may be `undefined` or a
   * `*.vercel.app` preview alias so `resolveDisplayOrigin` can upgrade to the
   * active custom browser host such as `https://beta.give.vn`).
   */
  serverOrigin?: string
  /** Guaranteed canonical fallback origin (e.g. `https://give.vn`) when neither origin is set. */
  fallbackOrigin: string
  /** Relative path of this CSR certificate (`/chien-dich/[slug]/doi-ung`). */
  certificatePath: string
  /** Relative path of the live public statement (`/chien-dich/[slug]/sao-ke`). */
  statementPath: string
  /** Relative path of the Decree 93 report (`/chien-dich/[slug]/bao-cao`). */
  reportPath: string
}

const FEEDBACK_RESET_MS = 3_000

/**
 * Screen-only (`print:hidden`) action toolbar for the standalone A4/PDF CSR
 * Impact Certificate (`/chien-dich/[slug]/doi-ung`, DOS/Give#902).
 *
 * Accessibility & boundary invariants:
 * - Client-safe imports only (zero `@/server/*` or `@/lib/supabase`).
 * - Resolves the copied verification URL through `resolveDisplayOrigin` so
 *   preview deployments on custom domains (e.g. `beta.give.vn`) copy their
 *   canonical host while Production stays `https://give.vn`.
 * - Keeps buttons >= 44px (`min-h-11`), 20px button icons (DESIGN.md 6), never
 *   disables the copy button during feedback, and announces status via a
 *   persistent polite live region.
 */
export function PrintCertificateButton({
  serverOrigin,
  fallbackOrigin,
  certificatePath,
  statementPath,
  reportPath,
}: PrintCertificateButtonProps) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle")
  const [statusMessage, setStatusMessage] = useState("")
  const [statusTone, setStatusTone] = useState<"neutral" | "success" | "warning">("neutral")

  const lastMessageRef = useRef("")
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) clearTimeout(resetTimerRef.current)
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

  async function handleCopyLink() {
    const browserOrigin = typeof window !== "undefined" ? window.location.origin : undefined
    const resolvedOrigin = resolveDisplayOrigin(serverOrigin, browserOrigin) ?? fallbackOrigin
    const shareUrl = `${resolvedOrigin.replace(/\/+$/, "")}${certificatePath}`

    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      announce(
        "Trình duyệt không hỗ trợ sao chép tự động. Hãy sao chép đường dẫn trên thanh địa chỉ.",
        "warning",
        "failed"
      )
      return
    }

    try {
      await navigator.clipboard.writeText(shareUrl)
      announce("Đã sao chép đường dẫn xác thực chứng nhận tài trợ đối ứng.", "success", "copied")
    } catch {
      announce("Không thể sao chép tự động. Hãy sao chép đường dẫn trên thanh địa chỉ.", "warning", "failed")
    }
  }

  return (
    <div className="space-y-2 print:hidden" data-csr-certificate-toolbar>
      <div
        role="group"
        aria-label="Tác vụ in và đối chiếu chứng nhận tài trợ đối ứng"
        className="flex flex-wrap items-center gap-2"
      >
        <Button type="button" variant="primary" size="sm" className="min-h-11" onClick={handlePrint}>
          <PrinterIcon />
          <span>In / Lưu chứng nhận PDF (A4)</span>
        </Button>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          data-copy-state={copyState}
          onClick={() => void handleCopyLink()}
        >
          {copyState === "copied" ? <CheckIcon /> : <LinkIcon />}
          <span>{copyState === "copied" ? "Đã sao chép đường dẫn" : "Sao chép đường dẫn xác thực"}</span>
        </Button>

        <Link href={statementPath} className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11" })}>
          <LedgerIcon />
          <span>Mở sao kê gốc</span>
        </Link>

        <Link href={reportPath} className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11" })}>
          <span>Hồ sơ Nghị định 93</span>
        </Link>
      </div>

      <p
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className={
          statusMessage
            ? statusTone === "success"
              ? "text-sm font-medium text-primary"
              : statusTone === "warning"
                ? "text-sm font-medium text-warning"
                : "text-sm text-muted"
            : "sr-only"
        }
      >
        {statusMessage}
      </p>
    </div>
  )
}
