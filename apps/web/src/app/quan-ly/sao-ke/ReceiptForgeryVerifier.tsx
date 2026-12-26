"use client"

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react"

import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button, buttonClass } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { ChevronDownIcon, ShieldIcon, SparkIcon } from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import {
  DOSAFE_DOC_FORGERY_ALLOWED_MIMES,
  VERIFY_RECEIPT_MAX_UPLOAD_BYTES,
  VerifyReceiptResponseSchema,
  type ReceiptValidityCheckStatus,
  type ReceiptValidityTone,
  type VerifyReceiptResponse,
} from "@/lib/dosafe-doc-forgery"
import { cn } from "@/lib/utils"

export interface ReceiptVerifierAccountOption {
  id: string
  label: string
  channel?: string
}

export interface ReceiptForgeryVerifierProps {
  accounts: readonly ReceiptVerifierAccountOption[]
  /** Optional fetch implementation override for unit tests. */
  fetchImpl?: typeof fetch
}

const ALLOWED_MIME_SET = new Set<string>(DOSAFE_DOC_FORGERY_ALLOWED_MIMES)

const RECEIPT_VERIFICATION_DISCLAIMER_VI =
  "Kết quả kiểm tra ảnh chứng từ tự động chỉ mang tính chất sàng lọc hỗ trợ tham khảo, KHÔNG thay thế sao kê gốc từ ngân hàng và KHÔNG phải kết luận pháp lý theo Nghị định 93/2021/NĐ-CP. Người tổ chức và đội tài chính luôn cần đối chiếu trực tiếp với chứng từ gốc."

function stripInternalVendorCopy(text: string): string {
  return text
    .replace(/\s*\(DOSafe\)/gi, "")
    .replace(/\b(Hệ thống|Dịch vụ kiểm tra xác thực chứng từ|Dịch vụ xác thực chứng từ|Dịch vụ)\s+DOSafe\b/gi, "$1")
    .replace(/\s+(?:từ|bằng|qua)\s+DOSafe\b/gi, "")
    .replace(/\b(kiểm tra)\s+DOSafe\b/gi, "$1")
    .replace(/^DOSafe\b/i, "Hệ thống")
    .replace(/(:\s*)DOSafe\b/gi, "$1Hệ thống")
    .replace(/\bDOSafe\b/gi, "hệ thống")
    .replace(/\s{2,}/g, " ")
    .trim()
}

function checkStatusBadge(status: ReceiptValidityCheckStatus): { tone: BadgeTone; label: string } {
  switch (status) {
    case "pass":
      return { tone: "brand", label: "Đạt" }
    case "warn":
      return { tone: "warning", label: "Cần xem lại" }
    case "fail":
      return { tone: "danger", label: "Cảnh báo" }
    case "unknown":
      return { tone: "neutral", label: "Chưa đủ dữ liệu" }
  }
}

function validityCalloutTone(tone: ReceiptValidityTone): "success" | "warning" | "danger" | "neutral" {
  if (tone === "brand") return "success"
  return tone
}

function formatBytesVi(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 KB"
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function formatScorePct(score: number): string {
  return `${Math.round(score * 100)}%`
}

/**
 * Automatic receipt & bank voucher forgery verifier powered by DOSafe
 * (`POST /api/me/statements/verify-receipt`, DOS/Give#985).
 *
 * Designed for organizers using banks outside Tingee's 15 real-time banks:
 * uploads a transfer receipt, payment voucher, or bank statement photo to
 * verify image authenticity and cross-check amount / receiving account / `GV…`
 * reference code without writing any image bytes to disk or database.
 */
export function ReceiptForgeryVerifier({ accounts, fetchImpl }: ReceiptForgeryVerifierProps) {
  const defaultAccountId =
    accounts.find((a) => a.channel !== "tingee")?.id ?? (accounts.length === 1 ? accounts[0]!.id : "")

  const [accountId, setAccountId] = useState(defaultAccountId)
  const [expectedAmountVnd, setExpectedAmountVnd] = useState("")
  const [expectedReferenceCode, setExpectedReferenceCode] = useState("")
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [isChecking, setIsChecking] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [result, setResult] = useState<VerifyReceiptResponse | null>(null)
  const [statusAnnouncement, setStatusAnnouncement] = useState("")

  const fileInputRef = useRef<HTMLInputElement>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const requestSeqRef = useRef(0)
  const previewUrlRef = useRef<string | null>(null)

  const revokePreview = useCallback(() => {
    if (previewUrlRef.current) {
      try {
        URL.revokeObjectURL(previewUrlRef.current)
      } catch {
        // Ignore already-revoked object URLs.
      }
      previewUrlRef.current = null
    }
  }, [])

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
      revokePreview()
    }
  }, [revokePreview])

  const handleSelectFile = useCallback(
    (file: File | null) => {
      if (!file) return
      setErrorMsg(null)
      setResult(null)

      const clearSelection = () => {
        revokePreview()
        setPreviewUrl(null)
        setSelectedFile(null)
        if (fileInputRef.current) fileInputRef.current.value = ""
      }

      if (file.size <= 0) {
        clearSelection()
        setErrorMsg("Tệp ảnh chứng từ trống (0 byte). Vui lòng chọn ảnh hợp lệ.")
        return
      }
      if (file.size > VERIFY_RECEIPT_MAX_UPLOAD_BYTES) {
        clearSelection()
        setErrorMsg("Ảnh chứng từ vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc cắt gọn ảnh rồi thử lại.")
        return
      }
      if (file.type && !ALLOWED_MIME_SET.has(file.type.toLowerCase())) {
        clearSelection()
        setErrorMsg("Chỉ hỗ trợ ảnh định dạng JPEG, PNG hoặc WebP.")
        return
      }

      revokePreview()
      const nextUrl = URL.createObjectURL(file)
      previewUrlRef.current = nextUrl
      setPreviewUrl(nextUrl)
      setSelectedFile(file)
      setStatusAnnouncement(`Đã chọn ảnh chứng từ ${file.name}. Bấm Kiểm tra ảnh chứng từ để bắt đầu.`)
    },
    [revokePreview]
  )

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    handleSelectFile(event.target.files?.[0] ?? null)
  }

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!isDragging) setIsDragging(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragging(false)
    }
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    const files = event.dataTransfer?.files
    const file = files?.[0] ?? null
    if (!file) return
    if (fileInputRef.current && files) {
      try {
        fileInputRef.current.files = files
      } catch {
        // Fallback: `selectedFile` state supplies the dropped file on submit.
      }
    }
    handleSelectFile(file)
  }

  const handleCancel = () => {
    requestSeqRef.current += 1
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    setIsChecking(false)
    setStatusAnnouncement("Đã hủy kiểm tra xác thực chứng từ.")
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isChecking) return

    if (!selectedFile) {
      const msg = "Vui lòng chọn ảnh biên lai chuyển khoản hoặc chứng từ ngân hàng trước khi kiểm tra."
      setErrorMsg(msg)
      setStatusAnnouncement(msg)
      return
    }

    abortControllerRef.current?.abort()
    const requestId = ++requestSeqRef.current
    const controller = new AbortController()
    abortControllerRef.current = controller

    setIsChecking(true)
    setErrorMsg(null)
    setResult(null)
    setStatusAnnouncement(`Đang gửi ảnh ${selectedFile.name} để kiểm tra tính xác thực…`)

    const formData = new FormData()
    formData.append("file", selectedFile, selectedFile.name)
    if (accountId.trim()) {
      formData.append("accountId", accountId.trim())
    }
    if (expectedAmountVnd.trim()) {
      formData.append("expectedAmountVnd", expectedAmountVnd.trim())
    }
    if (expectedReferenceCode.trim()) {
      formData.append("expectedReferenceCode", expectedReferenceCode.trim().toUpperCase())
    }

    const activeFetch = fetchImpl ?? fetch

    try {
      const res = await activeFetch("/api/me/statements/verify-receipt", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      })

      let rawBody: unknown = null
      try {
        rawBody = await res.json()
      } catch {
        rawBody = null
      }

      if (requestId !== requestSeqRef.current || controller.signal.aborted) return

      if (!res.ok) {
        const errObj = rawBody as { error?: string } | null
        const msg =
          (typeof errObj?.error === "string" && errObj.error.trim() ? stripInternalVendorCopy(errObj.error) : "") ||
          (res.status === 413
            ? "Ảnh chứng từ vượt quá giới hạn tối đa 4 MB. Vui lòng nén hoặc cắt gọn ảnh rồi thử lại."
            : res.status === 429
              ? "Bạn đã đạt giới hạn lượt kiểm tra chứng từ tạm thời. Vui lòng thử lại sau ít phút."
              : "Không thể kiểm tra chứng từ lúc này. Vui lòng đối chiếu trực tiếp với sao kê ngân hàng gốc.")
        setErrorMsg(msg)
        setStatusAnnouncement(msg)
        return
      }

      const parsed = VerifyReceiptResponseSchema.safeParse(rawBody)
      if (!parsed.success) {
        const msg = "Phản hồi từ hệ thống kiểm tra chứng từ không đúng định dạng. Vui lòng thử lại."
        setErrorMsg(msg)
        setStatusAnnouncement(msg)
        return
      }

      setResult(parsed.data)
      setStatusAnnouncement(
        `Đã hoàn tất kiểm tra ảnh chứng từ: ${stripInternalVendorCopy(parsed.data.validity.badgeLabelVi)}.`
      )
    } catch (error: unknown) {
      if (requestId !== requestSeqRef.current || controller.signal.aborted) return
      if (
        (error instanceof DOMException && error.name === "AbortError") ||
        (typeof error === "object" && error !== null && (error as { name?: string }).name === "AbortError")
      ) {
        return
      }
      const msg = "Không thể kết nối hệ thống kiểm tra chứng từ lúc này. Vui lòng thử lại sau ít phút."
      setErrorMsg(msg)
      setStatusAnnouncement(msg)
    } finally {
      if (requestId === requestSeqRef.current) {
        setIsChecking(false)
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null
        }
      }
    }
  }

  return (
    <div className="max-w-160 space-y-5" data-receipt-forgery-verifier>
      <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
        <span>
          Tải ảnh biên lai chuyển khoản, ủy nhiệm chi hoặc ảnh chụp sao kê để hệ thống kiểm tra tính nguyên vẹn và đối
          chiếu số tiền / mã GV…
        </span>
        <InfoTip label="Cách kiểm tra ảnh chứng từ và lưu ý Nghị định 93" variant="info">
          Ảnh được phân tích trực tiếp trong bộ nhớ (không lưu trữ bản gốc lên máy chủ) để phát hiện dấu hiệu cắt ghép,
          chỉnh sửa chữ số và đối chiếu các thông tin cơ bản. {RECEIPT_VERIFICATION_DISCLAIMER_VI}
        </InfoTip>
      </div>

      <form
        aria-label="Kiểm tra thêm ảnh chứng từ và biên lai ngân hàng"
        className="space-y-4"
        onSubmit={(event) => void handleSubmit(event)}
      >
        <div>
          <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2">
            <label htmlFor="verify-receipt-file" className="label mb-0">
              Ảnh biên lai / ủy nhiệm chi / sao kê
            </label>
            <Badge tone="neutral" wrap>
              JPEG · PNG · WebP · Tối đa 4 MB
            </Badge>
          </div>

          <div
            data-receipt-dropzone
            data-dragging={isDragging ? "true" : "false"}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={cn(
              "rounded-md p-5 transition-colors duration-150 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary motion-reduce:transition-none",
              isDragging ? "bg-primary-soft" : "bg-surface"
            )}
          >
            <input
              ref={fileInputRef}
              id="verify-receipt-file"
              name="file"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              aria-describedby="verify-receipt-file-hint"
              onChange={handleFileChange}
            />

            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                {previewUrl && selectedFile && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={previewUrl}
                    alt={`Xem trước chứng từ ${selectedFile.name}`}
                    className="size-14 shrink-0 rounded border border-border bg-bg object-cover"
                  />
                )}
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold break-words text-fg" data-selected-receipt={selectedFile?.name}>
                    {isDragging
                      ? "Thả ảnh chứng từ (.jpg, .png, .webp) vào đây"
                      : selectedFile
                        ? `${selectedFile.name} (${formatBytesVi(selectedFile.size)})`
                        : "Kéo thả hoặc chọn ảnh biên lai / chứng từ ngân hàng"}
                  </p>
                  <p id="verify-receipt-file-hint" className="text-sm text-muted">
                    Xử lý trực tiếp trong bộ nhớ · tự động ẩn dữ liệu cá nhân nhạy cảm (NĐ 13).
                  </p>
                </div>
              </div>

              <label
                htmlFor="verify-receipt-file"
                className={cn(buttonClass({ variant: "secondary", size: "md" }), "shrink-0 cursor-pointer")}
              >
                {selectedFile ? "Đổi ảnh khác" : "Chọn ảnh chứng từ"}
              </label>
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 [&>*]:min-w-0">
          {accounts.length > 0 && (
            <div className="sm:col-span-2">
              <label htmlFor="verify-receipt-account" className="label">
                Tài khoản nhận đối chiếu <span className="font-normal text-muted">(tùy chọn)</span>
              </label>
              <select
                id="verify-receipt-account"
                name="accountId"
                className="field"
                value={accountId}
                onChange={(event) => setAccountId(event.target.value)}
              >
                <option value="">Không gắn tài khoản cụ thể (chỉ kiểm tra tính xác thực ảnh)</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="verify-receipt-amount" className="label">
              Số tiền VNĐ dự kiến <span className="font-normal text-muted">(tùy chọn)</span>
            </label>
            <input
              id="verify-receipt-amount"
              name="expectedAmountVnd"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Ví dụ: 5.000.000"
              className="field tabular-nums"
              value={expectedAmountVnd}
              onChange={(event) => setExpectedAmountVnd(event.target.value)}
            />
          </div>

          <div>
            <label htmlFor="verify-receipt-ref" className="label">
              Mã ủng hộ / tham chiếu <span className="font-normal text-muted">(tùy chọn)</span>
            </label>
            <input
              id="verify-receipt-ref"
              name="expectedReferenceCode"
              type="text"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="Ví dụ: GV2026ABCD"
              className="field font-mono uppercase"
              value={expectedReferenceCode}
              onChange={(event) => setExpectedReferenceCode(event.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="secondary" className="min-h-11" disabled={isChecking}>
            <SparkIcon width={16} height={16} aria-hidden />
            <span>{isChecking ? "Đang kiểm tra ảnh chứng từ…" : "Kiểm tra ảnh chứng từ"}</span>
          </Button>

          {isChecking && (
            <Button type="button" variant="ghost" className="min-h-11" onClick={handleCancel}>
              Hủy kiểm tra
            </Button>
          )}
        </div>
      </form>

      {errorMsg && (
        <Callout tone="danger" role="alert" data-verify-receipt-error>
          <p className="text-sm">{errorMsg}</p>
        </Callout>
      )}

      {result && (
        <div className="space-y-4 border-t border-border pt-4" data-verify-receipt-result>
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-fg">
              <ShieldIcon width={16} height={16} className="shrink-0 text-primary" aria-hidden />
              <span>Kết quả kiểm tra ảnh chứng từ</span>
            </p>
            <Badge
              tone={result.validity.tone}
              wrap
              data-verify-receipt-status={result.validity.overallStatus}
              data-verify-receipt-verdict={result.validity.dosafe?.verdict ?? "UNAVAILABLE"}
            >
              {stripInternalVendorCopy(result.validity.badgeLabelVi)}
            </Badge>
          </div>

          {result.accountLabel && (
            <p className="text-sm text-muted">
              Tài khoản đối chiếu: <span className="font-medium text-fg">{result.accountLabel}</span>
            </p>
          )}

          <Callout
            tone={validityCalloutTone(result.validity.tone)}
            title={stripInternalVendorCopy(result.validity.headlineVi)}
          >
            <p className="text-sm">{stripInternalVendorCopy(result.validity.summaryVi)}</p>
            {result.validity.dosafe && result.validity.dosafe.tamperRegions.length > 0 && (
              <p className="text-sm font-medium tabular-nums" data-verify-tamper-count>
                Phát hiện {result.validity.dosafe.tamperRegions.length} vùng nghi vấn chỉnh sửa trên ảnh chứng từ.
              </p>
            )}
          </Callout>

          <ul className="divide-y divide-border border-t border-border" data-verify-checks>
            {result.validity.checks.map((check) => {
              const badge = checkStatusBadge(check.status)
              return (
                <li key={check.key} className="min-w-0 space-y-1 py-3">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 text-sm font-medium break-words text-fg">
                      {stripInternalVendorCopy(check.labelVi)}
                    </span>
                    <Badge tone={badge.tone} wrap>
                      {badge.label}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted">{stripInternalVendorCopy(check.detailVi)}</p>
                </li>
              )
            })}
          </ul>

          {result.validity.dosafe && (
            <details className="group/tech border-t border-border pt-3" data-verify-technical-details>
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-medium text-fg select-none [&::-webkit-details-marker]:hidden">
                <span>Xem chi tiết phân tích kỹ thuật</span>
                <ChevronDownIcon
                  width={16}
                  height={16}
                  className="shrink-0 text-muted transition-transform duration-150 group-open/tech:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <div className="mt-3 space-y-3 text-sm">
                <dl className="grid gap-1.5 tabular-nums sm:grid-cols-2 [&>*]:min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-muted">Điểm nghi vấn tổng hợp</dt>
                    <dd className="font-semibold text-fg">{formatScorePct(result.validity.dosafe.finalScore)}</dd>
                  </div>
                  {result.validity.dosafe.layerScores.classical !== undefined && (
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-muted">Phân tích ảnh (Classical)</dt>
                      <dd className="font-semibold text-fg">
                        {formatScorePct(result.validity.dosafe.layerScores.classical)}
                      </dd>
                    </div>
                  )}
                  {result.validity.dosafe.layerScores.vlmSemantic !== undefined && (
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-muted">Ngữ nghĩa chứng từ (VLM)</dt>
                      <dd className="font-semibold text-fg">
                        {formatScorePct(result.validity.dosafe.layerScores.vlmSemantic)}
                      </dd>
                    </div>
                  )}
                  {result.validity.dosafe.layerScores.ruleBased !== undefined && (
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-muted">Quy tắc định dạng</dt>
                      <dd className="font-semibold text-fg">
                        {formatScorePct(result.validity.dosafe.layerScores.ruleBased)}
                      </dd>
                    </div>
                  )}
                  {result.validity.dosafe.layerScores.ttd !== undefined && (
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-muted">Phát hiện sửa chữ số (TTD)</dt>
                      <dd className="font-semibold text-fg">
                        {formatScorePct(result.validity.dosafe.layerScores.ttd)}
                      </dd>
                    </div>
                  )}
                </dl>
                {result.validity.dosafe.reasons.length > 0 && (
                  <ul className="list-disc space-y-1 pl-5 text-muted">
                    {result.validity.dosafe.reasons.map((reason, idx) => (
                      <li key={idx} className="break-words">
                        {stripInternalVendorCopy(reason)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </details>
          )}

          <p className="text-sm text-muted" data-verify-disclaimer>
            {stripInternalVendorCopy(result.validity.disclaimerVi)}
          </p>
        </div>
      )}

      <p className="sr-only" role="status" aria-live="polite" data-verify-status-live>
        {statusAnnouncement}
      </p>
    </div>
  )
}
