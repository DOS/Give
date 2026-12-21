"use client"

import Link from "next/link"
import { useEffect, useId, useRef, useState, type ChangeEvent, type DragEvent } from "react"

import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Callout, type CalloutTone } from "@/components/ui/Callout"
import { CheckIcon, LockIcon, ShieldIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { MachineId } from "@/components/ui/RefCode"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import {
  buildSampleDossierZip,
  verifyDossierFiles,
  verifyDossierZip,
  type DossierFileInput,
  type DossierFileVerificationItem,
  type DossierFileVerificationStatus,
  type DossierVerificationResult,
  type DossierVerificationStatus,
  type ParsedDossierManifestIssue,
} from "@/lib/dossier-manifest"
import { formatDateTime } from "@/lib/format"
import { cn } from "@/lib/utils"
import {
  ZIP_MAX_ARCHIVE_BYTES,
  ZIP_MAX_ENTRIES,
  ZIP_MAX_ENTRY_BYTES,
  ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES,
} from "@/lib/zip-store"

const MAX_ARCHIVE_MB = Math.round(ZIP_MAX_ARCHIVE_BYTES / (1024 * 1024))
const MAX_ENTRY_MB = Math.round(ZIP_MAX_ENTRY_BYTES / (1024 * 1024))
const MAX_TOTAL_MB = Math.round(ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES / (1024 * 1024))
const MAX_MALFORMED_LINE_DISPLAY_CHARS = 120

const PRIVACY_INFOTIP_TEXT = `Mọi tệp chỉ được đọc và băm SHA-256 trực tiếp trong bộ nhớ trình duyệt theo Nghị định 13/2023 (0 gửi dữ liệu ra ngoài). Hỗ trợ gói .zip tối đa ${MAX_ARCHIVE_MB} MB hoặc tối đa ${ZIP_MAX_ENTRIES} tệp rời (tổng ≤ ${MAX_TOTAL_MB} MB), tự bỏ qua tệp hệ thống như .DS_Store và __MACOSX.`

const SAMPLE_DEMO_INFOTIP_TEXT =
  "Hai gói .zip minh họa hoàn toàn không chứa dữ liệu cá nhân, được tạo trực tiếp trên trình duyệt. Bản bị sửa chỉ đổi duy nhất 1 chữ số trong tổng giải ngân (120000000 → 120000001) sau khi lập MANIFEST.txt để bạn thấy SHA-256 phát hiện sai lệch ngay lập tức."

const CRYPTO_SCOPE_INFOTIP_TEXT =
  "SHA-256 chứng minh từng byte tệp trong hồ sơ giữ nguyên như thời điểm xuất MANIFEST.txt, nhưng không thay thế việc xem số dư hoặc giao dịch mới phát sinh. Hãy đối chiếu trực tuyến trên trang Báo cáo và Sao kê công khai của chiến dịch trên Give."

interface VerificationRunState {
  sourceLabel: string
  isSample: boolean
  result: DossierVerificationResult
}

interface StatusPresentation {
  title: string
  calloutTone: CalloutTone
}

const STATUS_PRESENTATION: Record<DossierVerificationStatus, StatusPresentation> = {
  valid: { title: "Hồ sơ nguyên vẹn", calloutTone: "success" },
  tampered: { title: "Phát hiện chỉnh sửa", calloutTone: "danger" },
  incomplete: { title: "Hồ sơ chưa đầy đủ", calloutTone: "warning" },
  invalid_manifest: { title: "Không thể xác minh hồ sơ", calloutTone: "danger" },
}

const FILE_STATUS_META: Record<DossierFileVerificationStatus, { label: string; tone: BadgeTone }> = {
  valid: { label: "Nguyên vẹn", tone: "brand" },
  tampered: { label: "Bị sửa đổi", tone: "danger" },
  missing: { label: "Thiếu tệp", tone: "warning" },
  unexpected: { label: "Tệp lạ", tone: "warning" },
}

const MALFORMED_REASON_LABELS: Record<ParsedDossierManifestIssue["reason"], string> = {
  malformed_line: "Sai cú pháp dòng mã băm SHA-256",
  invalid_path: "Đường dẫn tệp không an toàn",
  duplicate_path: "Tên tệp bị lặp trong MANIFEST.txt",
  self_reference: "MANIFEST.txt không được tự tham chiếu chính nó",
}

function formatVerificationSummaryVi(summary: DossierVerificationResult["summary"]): string {
  const parts = [`${summary.validCount}/${summary.totalExpected} tệp hợp lệ`]
  if (summary.tamperedCount > 0) parts.push(`${summary.tamperedCount} bị sửa`)
  if (summary.missingCount > 0) parts.push(`${summary.missingCount} thiếu`)
  if (summary.unexpectedCount > 0) parts.push(`${summary.unexpectedCount} tệp lạ`)
  return parts.join(" · ")
}

function formatMalformedLinePreview(rawLine: string): string {
  if (rawLine.length <= MAX_MALFORMED_LINE_DISPLAY_CHARS) return rawLine
  return `${rawLine.slice(0, MAX_MALFORMED_LINE_DISPLAY_CHARS)}…`
}

function isZipFileName(name: string): boolean {
  return name.trim().toLowerCase().endsWith(".zip")
}

/** Formats byte lengths in Vietnamese tabular style (`B`, `KB`, `MB`). */
export function formatDossierBytesVi(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return "—"
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`
}

/** Formats an ISO-8601 manifest timestamp safely without throwing on untrusted input. */
export function formatManifestTimestampVi(iso: string | null): string {
  if (!iso || iso.trim() === "") return "—"
  const parsed = Date.parse(iso)
  if (!Number.isFinite(parsed)) return iso.trim()
  return formatDateTime(new Date(parsed).toISOString())
}

/** Resolves a File's relative folder path (`webkitRelativePath`) when present, else its filename. */
export function resolveFileEntryPath(file: File): string {
  const relativePath = typeof file.webkitRelativePath === "string" ? file.webkitRelativePath.trim() : ""
  return relativePath !== "" ? relativePath : file.name
}

export type BrowserFileSelectionValidation =
  { ok: true; mode: "zip" | "loose"; sourceLabel: string } | { ok: false; message: string }

/**
 * Enforces memory-safety caps BEFORE allocating `ArrayBuffer` copies from
 * browser `File` objects so oversized archives or folders fail fast cleanly.
 */
export function validateBrowserFilesBeforeRead(files: readonly File[]): BrowserFileSelectionValidation {
  if (files.length === 0) {
    return { ok: false, message: "Chưa có tệp nào được chọn để kiểm chứng." }
  }

  if (files.length === 1 && isZipFileName(files[0].name)) {
    const archive = files[0]
    if (archive.size === 0) {
      return { ok: false, message: "Tệp ZIP trống (0 byte). Vui lòng chọn gói hồ sơ Nghị định 93 hợp lệ." }
    }
    if (archive.size > ZIP_MAX_ARCHIVE_BYTES) {
      return {
        ok: false,
        message: `Tệp ZIP vượt quá giới hạn ${MAX_ARCHIVE_MB} MB để bảo vệ bộ nhớ trình duyệt.`,
      }
    }
    return { ok: true, mode: "zip", sourceLabel: archive.name || "ho-so-nd93.zip" }
  }

  if (files.length > ZIP_MAX_ENTRIES) {
    return {
      ok: false,
      message: `Số tệp (${files.length}) vượt quá giới hạn ${ZIP_MAX_ENTRIES} tệp để bảo vệ bộ nhớ trình duyệt.`,
    }
  }

  let totalBytes = 0
  for (const file of files) {
    if (file.size > ZIP_MAX_ENTRY_BYTES) {
      return {
        ok: false,
        message: `Tệp "${file.name}" vượt quá giới hạn ${MAX_ENTRY_MB} MB cho mỗi tệp.`,
      }
    }
    totalBytes += file.size
    if (totalBytes > ZIP_MAX_TOTAL_UNCOMPRESSED_BYTES) {
      return {
        ok: false,
        message: `Tổng dung lượng các tệp vượt quá giới hạn ${MAX_TOTAL_MB} MB để bảo vệ bộ nhớ trình duyệt.`,
      }
    }
  }

  const sourceLabel = files.length === 1 ? files[0].name || "1 tệp đã chọn" : `${files.length} tệp hồ sơ đã chọn`
  return { ok: true, mode: "loose", sourceLabel }
}

/**
 * 100% browser-local Web Crypto SHA-256 Decree 93 Dossier Integrity Verifier
 * mounted on `/minh-bach#kiem-chung-ho-so` (DOS/Give#709).
 *
 * Security & privacy invariants:
 * - Zero network requests, zero browser storage, zero server/database imports.
 * - Enforces file-count and byte-size guards before reading files into RAM.
 * - Uses a monotonic run-ID ref so stale async Web Crypto hashes never overwrite
 *   newer file selections or resets.
 * - Renders clickable campaign cross-check links strictly from Phase 1 validated
 *   `result.crossCheckPaths` (`/chien-dich/<slug>/bao-cao` & `/sao-ke`), never
 *   from raw manifest origins or arbitrary URLs.
 */
export function DossierIntegrityVerifier() {
  const fileInputId = useId()
  const fileHintId = useId()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const runIdRef = useRef(0)

  // Deep-linking to `/minh-bach#kiem-chung-ho-so` expands the enclosing auditor disclosure automatically.
  useEffect(() => {
    function openIfDeepLinked() {
      if (typeof window === "undefined" || window.location.hash !== "#kiem-chung-ho-so") return
      const disclosure = rootRef.current?.closest("details")
      if (disclosure && !disclosure.open) {
        disclosure.open = true
      }
    }
    openIfDeepLinked()
    window.addEventListener("hashchange", openIfDeepLinked)
    return () => window.removeEventListener("hashchange", openIfDeepLinked)
  }, [])

  const [isDragging, setIsDragging] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [clientError, setClientError] = useState<string | null>(null)
  const [runState, setRunState] = useState<VerificationRunState | null>(null)
  const [announcement, setAnnouncement] = useState("")
  const [copiedManifestHash, setCopiedManifestHash] = useState(false)

  function resetVerifier() {
    runIdRef.current += 1
    setIsDragging(false)
    setVerifying(false)
    setClientError(null)
    setRunState(null)
    setCopiedManifestHash(false)
    setAnnouncement("Đã đặt lại trình kiểm chứng. Bạn có thể chọn hồ sơ Nghị định 93 khác.")
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
  }

  async function processSelectedFiles(selectedFiles: readonly File[]) {
    const validation = validateBrowserFilesBeforeRead(selectedFiles)
    if (!validation.ok) {
      runIdRef.current += 1
      setVerifying(false)
      setRunState(null)
      setCopiedManifestHash(false)
      setClientError(validation.message)
      setAnnouncement("")
      return
    }

    const currentRunId = ++runIdRef.current
    setClientError(null)
    setCopiedManifestHash(false)
    setVerifying(true)
    setAnnouncement(`Đang kiểm chứng SHA-256 cục bộ cho ${validation.sourceLabel}...`)

    try {
      let verificationResult: DossierVerificationResult
      if (validation.mode === "zip") {
        const bytes = new Uint8Array(await selectedFiles[0].arrayBuffer())
        if (runIdRef.current !== currentRunId) return
        verificationResult = await verifyDossierZip(bytes)
      } else {
        const looseInputs: DossierFileInput[] = []
        for (const file of selectedFiles) {
          const buffer = await file.arrayBuffer()
          if (runIdRef.current !== currentRunId) return
          looseInputs.push({
            name: resolveFileEntryPath(file),
            bytes: new Uint8Array(buffer),
          })
        }
        verificationResult = await verifyDossierFiles(looseInputs)
      }

      if (runIdRef.current !== currentRunId) return
      setRunState({
        sourceLabel: validation.sourceLabel,
        isSample: false,
        result: verificationResult,
      })
      setAnnouncement(`${STATUS_PRESENTATION[verificationResult.status].title}. ${verificationResult.message}`)
    } catch {
      if (runIdRef.current !== currentRunId) return
      const fallbackMessage =
        "Không thể đọc tệp từ trình duyệt. Vui lòng kiểm tra quyền truy cập tệp hoặc chọn lại gói hồ sơ."
      setRunState(null)
      setClientError(fallbackMessage)
      setAnnouncement("")
    } finally {
      if (runIdRef.current === currentRunId) {
        setVerifying(false)
      }
    }
  }

  async function runSampleDemo(mode: "valid" | "tampered") {
    const currentRunId = ++runIdRef.current
    setClientError(null)
    setCopiedManifestHash(false)
    setVerifying(true)
    setAnnouncement(
      mode === "valid"
        ? "Đang tạo và kiểm chứng hồ sơ mẫu Nghị định 93 hợp lệ ngay trên trình duyệt..."
        : "Đang tạo và kiểm chứng hồ sơ mẫu bị sửa 1 ký tự ngay trên trình duyệt..."
    )

    try {
      const sample = await buildSampleDossierZip(mode)
      if (runIdRef.current !== currentRunId) return
      const verificationResult = await verifyDossierZip(sample.bytes)
      if (runIdRef.current !== currentRunId) return

      setRunState({
        sourceLabel: sample.filename,
        isSample: true,
        result: verificationResult,
      })
      setAnnouncement(`${STATUS_PRESENTATION[verificationResult.status].title}. ${verificationResult.message}`)
    } catch {
      if (runIdRef.current !== currentRunId) return
      const fallbackMessage = "Trình duyệt hiện tại chưa hỗ trợ tính mã băm SHA-256 cục bộ cho hồ sơ mẫu."
      setRunState(null)
      setClientError(fallbackMessage)
      setAnnouncement("")
    } finally {
      if (runIdRef.current === currentRunId) {
        setVerifying(false)
      }
    }
  }

  async function handleCopyManifestHash(hash: string) {
    const copyRunId = runIdRef.current
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      setCopiedManifestHash(false)
      setAnnouncement("Trình duyệt không hỗ trợ tự động sao chép. Vui lòng chọn và sao chép mã băm SHA-256 thủ công.")
      return
    }
    try {
      await navigator.clipboard.writeText(hash)
      if (runIdRef.current !== copyRunId) return
      setCopiedManifestHash(true)
      setAnnouncement("Đã sao chép mã băm SHA-256 của MANIFEST.txt.")
    } catch {
      if (runIdRef.current !== copyRunId) return
      setCopiedManifestHash(false)
      setAnnouncement("Không thể sao chép tự động. Vui lòng chọn và sao chép mã băm SHA-256 thủ công.")
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files ? Array.from(event.target.files) : []
    event.target.value = ""
    if (picked.length === 0) return
    void processSelectedFiles(picked)
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (!isDragging) setIsDragging(true)
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
      setIsDragging(false)
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    event.stopPropagation()
    setIsDragging(false)
    const dropped = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : []
    if (dropped.length === 0) return
    void processSelectedFiles(dropped)
  }

  const result = runState?.result ?? null
  const statusMeta = result ? STATUS_PRESENTATION[result.status] : null
  const manifestSha256 = result?.metadata.manifestSha256 ?? null

  return (
    <div ref={rootRef} data-dossier-verifier className="min-w-0 space-y-6">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-dossier-live>
        {announcement}
      </div>

      {/* Primary input card: browser-local dropzone + 1-click sample demos */}
      <div className="min-w-0 space-y-4 card p-4 sm:p-6" data-dossier-input-card>
        <div
          data-dossier-dropzone
          data-dragging={isDragging ? "true" : "false"}
          onDragEnter={handleDragOver}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={cn(
            "min-w-0 rounded-md border border-dashed p-6 transition-colors duration-150 motion-reduce:transition-none",
            isDragging ? "border-primary bg-primary-soft" : "border-border bg-surface"
          )}
        >
          <input
            ref={fileInputRef}
            id={fileInputId}
            type="file"
            multiple
            accept=".zip,.txt,.csv,.json,.md"
            onChange={handleFileChange}
            tabIndex={-1}
            className="sr-only"
            aria-label="Chọn tệp .zip hoặc các tệp hồ sơ Nghị định 93"
            aria-describedby={fileHintId}
            data-dossier-input
          />

          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span className="inline-flex size-11 shrink-0 items-center justify-center rounded bg-primary-soft text-primary">
                <ShieldIcon width={24} height={24} />
              </span>
              <div className="min-w-0 space-y-1">
                <p className="text-base font-semibold text-fg">
                  {isDragging
                    ? "Thả tệp .zip hoặc các tệp hồ sơ vào đây để kiểm chứng SHA-256"
                    : "Kéo thả tệp .zip hồ sơ Nghị định 93 hoặc chọn nhiều tệp kèm MANIFEST.txt"}
                </p>
                <div id={fileHintId} className="flex flex-wrap items-center gap-2 text-sm text-muted">
                  <LockIcon width={16} height={16} className="shrink-0 text-primary" />
                  <span>100% cục bộ trên trình duyệt · 0 tải lên máy chủ</span>
                  <InfoTip label="Chi tiết bảo mật Nghị định 13 và giới hạn kiểm chứng cục bộ">
                    {PRIVACY_INFOTIP_TEXT}
                  </InfoTip>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
              <Button
                type="button"
                variant="primary"
                disabled={verifying}
                aria-busy={verifying}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-11 max-sm:w-full"
                data-dossier-pick
              >
                {verifying ? "Đang tính mã băm SHA-256..." : "Chọn tệp .zip hoặc các tệp hồ sơ"}
              </Button>
            </div>
          </div>
        </div>

        {/* 1-click interactive demo controls */}
        <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
            <span className="font-medium text-fg">Hoặc dùng thử ngay với hồ sơ mẫu:</span>
            <InfoTip label="Giải thích hai hồ sơ mẫu kiểm chứng SHA-256" variant="help">
              {SAMPLE_DEMO_INFOTIP_TEXT}
            </InfoTip>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <Button
              type="button"
              variant="secondary"
              disabled={verifying}
              onClick={() => void runSampleDemo("valid")}
              className="min-h-11 max-sm:w-full"
              data-dossier-demo="valid"
            >
              Thử hồ sơ mẫu hợp lệ
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={verifying}
              onClick={() => void runSampleDemo("tampered")}
              className="min-h-11 max-sm:w-full"
              data-dossier-demo="tampered"
            >
              Thử hồ sơ bị sửa 1 ký tự
            </Button>
          </div>
        </div>
      </div>

      {/* Pre-read client guard error */}
      {clientError && (
        <Callout tone="danger" role="alert" title="Không thể đọc tệp hồ sơ" data-dossier-error>
          <p className="max-w-[68ch] text-sm text-fg">{clientError}</p>
          <div className="pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={resetVerifier}
              className="min-h-11 max-sm:w-full"
              data-dossier-reset
            >
              Kiểm tra hồ sơ khác
            </Button>
          </div>
        </Callout>
      )}

      {/* Verification Result Region */}
      {result && statusMeta && (
        <div className="min-w-0 space-y-4" data-dossier-result-panel>
          <Callout tone={statusMeta.calloutTone} data-dossier-result data-verification-status={result.status}>
            <div className="flex flex-wrap items-center gap-2 font-semibold">
              <span>{statusMeta.title}</span>
              <InfoTip label="Phạm vi xác minh của mã băm SHA-256">{CRYPTO_SCOPE_INFOTIP_TEXT}</InfoTip>
            </div>
            <p className="max-w-[68ch] text-sm text-fg" data-dossier-result-message>
              {result.message}
            </p>
            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <p className="flex flex-wrap items-baseline gap-x-1 text-sm text-muted">
                <span>Nguồn kiểm tra:</span>
                <strong className="font-semibold text-fg">{runState?.sourceLabel}</strong>
                {runState?.isSample && <span>· Hồ sơ mẫu minh họa tạo trực tiếp trên trình duyệt</span>}
              </p>
              <Button
                type="button"
                variant="secondary"
                onClick={resetVerifier}
                className="min-h-11 shrink-0 max-sm:w-full"
                data-dossier-reset
              >
                Kiểm tra hồ sơ khác
              </Button>
            </div>
          </Callout>

          {/* Metadata & Anti-phishing cross-check strip */}
          <div className="min-w-0 space-y-4 rounded-md bg-surface p-4 sm:p-6" data-dossier-metadata>
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Mã chiến dịch (slug)</dt>
                <dd className="mt-1 text-sm font-semibold break-all text-fg" data-dossier-campaign-slug>
                  {result.metadata.campaignSlug ?? "—"}
                </dd>
              </div>

              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Thời điểm xuất hồ sơ</dt>
                <dd className="mt-1 text-sm font-semibold text-fg tabular-nums" data-dossier-generated-at>
                  {formatManifestTimestampVi(result.metadata.generatedAtIso)}
                </dd>
              </div>

              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">Tổng hợp kiểm chứng</dt>
                <dd className="mt-1 text-sm font-semibold text-fg tabular-nums" data-dossier-summary>
                  {formatVerificationSummaryVi(result.summary)}
                </dd>
              </div>

              <div className="min-w-0">
                <dt className="text-sm font-medium text-muted">SHA-256 của MANIFEST.txt</dt>
                <dd className="mt-1 space-y-2">
                  {manifestSha256 ? (
                    <>
                      <span className="block" data-dossier-manifest-hash>
                        <MachineId className="block break-all text-fg">{manifestSha256}</MachineId>
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => void handleCopyManifestHash(manifestSha256)}
                        className="px-2 text-sm text-primary"
                        data-dossier-copy-hash
                      >
                        {copiedManifestHash ? (
                          <>
                            <CheckIcon width={16} height={16} />
                            <span>Đã sao chép mã băm</span>
                          </>
                        ) : (
                          "Sao chép mã băm"
                        )}
                      </Button>
                    </>
                  ) : (
                    <span className="text-sm text-muted">—</span>
                  )}
                </dd>
              </div>
            </dl>

            {result.crossCheckPaths && (
              <div
                className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6"
                data-dossier-crosscheck
              >
                <span className="text-sm font-medium text-muted">
                  Đối chiếu trực tuyến trên Give{runState?.isSample ? " (đường dẫn mẫu)" : ""}:
                </span>
                <Link
                  href={result.crossCheckPaths.reportPath}
                  className="inline-flex min-h-11 items-center link"
                  data-crosscheck-report
                >
                  Báo cáo Nghị định 93 →
                </Link>
                <Link
                  href={result.crossCheckPaths.statementPath}
                  className="inline-flex min-h-11 items-center link"
                  data-crosscheck-statement
                >
                  Sao kê công khai →
                </Link>
              </div>
            )}
          </div>

          {/* Malformed manifest lines (when MANIFEST.txt has syntax/path errors) */}
          {result.malformedManifestLines.length > 0 && (
            <div className="min-w-0 space-y-2 rounded-md bg-danger-soft p-4" data-dossier-malformed-lines>
              <p className="text-sm font-semibold text-danger">Chi tiết lỗi định dạng trong MANIFEST.txt</p>
              <ul className="space-y-2 text-sm text-fg">
                {result.malformedManifestLines.map((issue) => (
                  <li key={`${issue.lineNumber}-${issue.reason}`} className="min-w-0 break-words">
                    <span className="font-semibold tabular-nums">Dòng {issue.lineNumber}:</span>{" "}
                    <span>{MALFORMED_REASON_LABELS[issue.reason]}</span>{" "}
                    <span className="text-muted">({formatMalformedLinePreview(issue.rawLine)})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Per-file SHA-256 verification table */}
          {result.files.length > 0 && (
            <div className="overflow-hidden card" data-dossier-files-table>
              <Table
                regionLabel="Bảng kết quả kiểm chứng mã băm SHA-256 từng tệp trong hồ sơ"
                scrollHint
                className="min-w-full border-collapse"
              >
                <TableCaption className="sr-only">
                  Chi tiết tên tệp, dung lượng, trạng thái và mã băm SHA-256 của từng tệp trong hồ sơ Nghị định 93
                </TableCaption>
                <TableHeader>
                  <TableRow className="hover:bg-surface">
                    <TableHead>Tệp trong hồ sơ</TableHead>
                    <TableHead numeric className="whitespace-nowrap">
                      Dung lượng
                    </TableHead>
                    <TableHead className="whitespace-nowrap">Trạng thái</TableHead>
                    <TableHead>Mã băm SHA-256</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.files.map((file) => (
                    <FileVerificationRow key={`${file.status}-${file.name}`} file={file} />
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function FileVerificationRow({ file }: { file: DossierFileVerificationItem }) {
  const meta = FILE_STATUS_META[file.status]

  return (
    <TableRow data-dossier-file-row={file.name} data-file-status={file.status}>
      <TableHead scope="row" className="min-w-48 align-top font-medium break-all text-fg">
        {file.name}
      </TableHead>
      <TableCell numeric className="whitespace-nowrap">
        {formatDossierBytesVi(file.bytes)}
      </TableCell>
      <TableCell className="whitespace-nowrap">
        <Badge tone={meta.tone} data-file-status-badge={file.status}>
          {meta.label}
        </Badge>
      </TableCell>
      <TableCell className="min-w-64">
        {file.status === "tampered" ? (
          <div className="space-y-2 rounded bg-danger-soft p-3" data-hash-mismatch>
            <div className="min-w-0">
              <span className="block text-sm font-semibold text-muted">Kỳ vọng (MANIFEST.txt)</span>
              <MachineId className="block break-all text-fg">{file.expectedSha256}</MachineId>
            </div>
            <div className="min-w-0">
              <span className="block text-sm font-semibold text-danger">Thực tế (tệp đã bị sửa)</span>
              <MachineId className="block font-semibold break-all text-danger">{file.actualSha256}</MachineId>
            </div>
          </div>
        ) : file.status === "missing" ? (
          <div className="min-w-0">
            <span className="block text-sm font-medium text-muted">Kỳ vọng (MANIFEST.txt)</span>
            <MachineId className="block break-all text-muted">{file.expectedSha256}</MachineId>
          </div>
        ) : file.status === "unexpected" ? (
          <div className="min-w-0">
            <span className="block text-sm font-medium text-warning">Không có trong MANIFEST.txt</span>
            <MachineId className="block break-all text-fg">{file.actualSha256}</MachineId>
          </div>
        ) : (
          <MachineId className="block break-all text-fg">{file.actualSha256}</MachineId>
        )}
      </TableCell>
    </TableRow>
  )
}
