"use client"

import { useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react"

import { CopyButton } from "@/components/CopyButton"
import { Badge } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Callout } from "@/components/ui/Callout"
import { Field } from "@/components/ui/Field"
import {
  AlertCircleIcon,
  CheckIcon,
  DownloadIcon,
  ImageIcon,
  LockIcon,
  PrinterIcon,
  QrCodeIcon,
  ShareIcon,
  ShieldIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { FIELD_CONTROL_CLASS, Input } from "@/components/ui/Input"
import { Separator } from "@/components/ui/Separator"
import { toast } from "@/components/ui/Toast"
import { BANKS } from "@/lib/banks"
import {
  getCanShareImageFilesSnapshot,
  getServerCanShareSnapshot,
  subscribeCanShareNoop,
  triggerBlobDownload,
} from "@/lib/client-download"
import { detectTextPiiKinds, formatPiiKindLabels, type PiiKind } from "@/lib/pii-guard"
import { cn } from "@/lib/utils"
import {
  buildPosterCaptions,
  buildPosterSvg,
  buildPresetPosterInput,
  DEMO_WATERMARK_TEXT,
  evaluatePosterInput,
  MAX_TRANSFER_NOTE_ASCII_LENGTH,
  normalizeAccountNumber,
  normalizeTransferNoteAscii,
  POSTER_FORMAT_LIST,
  POSTER_FORMATS,
  POSTER_THEME_LIST,
  type PosterDiagnostic,
  type PosterFormatId,
  type PosterThemeId,
  VIETQR_POSTER_PRESETS,
  type VietQrPosterInput,
  type VietQrPosterPresetId,
} from "@/lib/vietqr-poster"

type PosterCanvasModules = readonly [typeof import("@/lib/canvas-cards"), typeof import("@/lib/vietqr-poster-canvas")]

let cachedPosterCanvasModulesPromise: Promise<PosterCanvasModules> | null = null

function loadPosterCanvasModules(): Promise<PosterCanvasModules> {
  if (!cachedPosterCanvasModulesPromise) {
    cachedPosterCanvasModulesPromise = Promise.all([
      import("@/lib/canvas-cards"),
      import("@/lib/vietqr-poster-canvas"),
    ]).catch((error: unknown) => {
      cachedPosterCanvasModulesPromise = null
      throw error
    })
  }
  return cachedPosterCanvasModulesPromise
}

/** Warms the export chunks on intent so `navigator.share()` still runs within the tap's user activation. */
function preloadPosterCanvasChunks(): void {
  void loadPosterCanvasModules().catch(() => {})
}

const DEFAULT_PRESET_ID: VietQrPosterPresetId = "emergency_medical"

const PRESET_AMOUNT_CHIPS: readonly {
  readonly id: string
  readonly label: string
  readonly value: string
  readonly amountVnd: bigint | null
}[] = [
  { id: "0", label: "Không cố định", value: "", amountVnd: null },
  { id: "100000", label: "100.000 ₫", value: "100.000", amountVnd: 100_000n },
  { id: "200000", label: "200.000 ₫", value: "200.000", amountVnd: 200_000n },
  { id: "500000", label: "500.000 ₫", value: "500.000", amountVnd: 500_000n },
]

const FORMAT_DISPLAY_LABELS: Record<PosterFormatId, string> = {
  feed_4x5: "4:5 Feed",
  story_9x16: "9:16 Story",
  square_1x1: "1:1 Vuông",
}

const THEME_DISPLAY_LABELS: Record<PosterThemeId, string> = {
  emerald: "Give Xanh",
  ink: "Tối giản đậm",
  warm: "Ấm áp cộng đồng",
}

type CaptionTabId = "facebook" | "zalo" | "short"

const CAPTION_TABS: readonly {
  readonly id: CaptionTabId
  readonly label: string
  readonly shortLabel: string
  readonly description: string
  readonly infoLabel: string
  readonly copyLabel: string
  readonly copyName: string
}[] = [
  {
    id: "facebook",
    label: "Facebook (Chuẩn NĐ 93)",
    shortLabel: "Bài đăng đầy đủ chuẩn Nghị định 93/2021",
    description:
      "Đầy đủ mục tiêu vận động, hạn tiếp nhận, nguyên tắc tài khoản riêng Nghị định 93/2021 và cam kết không giữ tiền.",
    infoLabel: "Cấu trúc bài đăng Facebook chuẩn Nghị định 93",
    copyLabel: "Sao chép bài Facebook",
    copyName: "bài đăng Facebook chuẩn Nghị định 93",
  },
  {
    id: "zalo",
    label: "Zalo (Gọn dễ đọc)",
    shortLabel: "Bố cục ngắn gọn cho nhóm Zalo",
    description: "Bố cục từng dòng ngắn gọn, dễ quét mắt khi gửi vào nhóm Zalo hoặc tin nhắn cá nhân.",
    infoLabel: "Cấu trúc tin nhắn Zalo đi kèm poster",
    copyLabel: "Sao chép tin Zalo",
    copyName: "tin nhắn Zalo",
  },
  {
    id: "short",
    label: "Tin nhắn ngắn",
    shortLabel: "Một dòng cho SMS hoặc bình luận",
    description: "Một dòng súc tích cho SMS, bình luận hoặc chú thích nhanh dưới ảnh poster.",
    infoLabel: "Cấu trúc tin nhắn ngắn đi kèm poster",
    copyLabel: "Sao chép tin nhắn ngắn",
    copyName: "tin nhắn ngắn",
  },
]

function createEmptyPosterInput(): VietQrPosterInput {
  return {
    bankBin: BANKS[0]?.bin ?? "970436",
    accountNumber: "",
    accountHolderName: "",
    campaignTitle: "",
    organizerName: "",
    targetAmountVnd: "",
    presetAmountVnd: "",
    transferNote: "",
    deadlineDate: "",
    dedicatedAccountDeclared: true,
    beneficiaryNote: "",
  }
}

function findFieldDiagnostic(
  diagnostics: readonly PosterDiagnostic[],
  field: keyof VietQrPosterInput,
  severity: PosterDiagnostic["severity"]
): PosterDiagnostic | undefined {
  return diagnostics.find((item) => item.field === field && item.severity === severity)
}

function buildExportFilename(format: PosterFormatId, theme: PosterThemeId, ext: "png" | "svg"): string {
  const formatSlug = format.replace(/_/g, "-")
  return `give-poster-vietqr-${formatSlug}-${theme}.${ext}`
}

const POSTER_PRIVACY_TOOLTIP =
  "100% xử lý trong bộ nhớ tạm theo Nghị định 13/2023/NĐ-CP. Số tài khoản, tên chủ tài khoản, mã VietQR và tệp ảnh PNG/SVG được tạo trực tiếp trên thiết bị của bạn; Give.vn không gửi máy chủ, không lưu lại khi đóng trang và không thu hộ / không giữ tiền."

export interface PosterStudioClientProps {
  /** Optional ISO date (`YYYY-MM-DD`) used for deterministic initial preset deadlines and Decree 93 checks. */
  initialTodayIso?: string
}

/**
 * 100% browser-local RAM-only Transparent VietQR Poster Studio (`/tao-poster-qr`, DOS/Give#586).
 *
 * Strict invariants:
 * - Decree 13/2023/NĐ-CP RAM-only: all bank details, campaign metadata, format, and theme
 *   live exclusively in React `useState` with zero browser storage writes and zero network calls.
 * - Safe SVG live preview via `data:image/svg+xml` on `<img>` (zero raw HTML injection) +
 *   offscreen HTML5 Canvas 2D high-resolution 1080px PNG export.
 * - Single `.btn-primary` in the workspace (`Tải ảnh Poster PNG`), zero nested `.card .card`,
 *   semantic Give tokens only, and clean A4 print output.
 */
export function PosterStudioClient({ initialTodayIso }: PosterStudioClientProps) {
  const [activePresetId, setActivePresetId] = useState<VietQrPosterPresetId | null>(DEFAULT_PRESET_ID)
  const [form, setForm] = useState<VietQrPosterInput>(() => buildPresetPosterInput(DEFAULT_PRESET_ID, initialTodayIso))
  const [format, setFormat] = useState<PosterFormatId>("feed_4x5")
  const [theme, setTheme] = useState<PosterThemeId>("emerald")
  const [activeCaptionTab, setActiveCaptionTab] = useState<CaptionTabId>("facebook")
  const [isExportingPng, setIsExportingPng] = useState(false)
  const [liveNote, setLiveNote] = useState("")

  const supportsFileShare = useSyncExternalStore(
    subscribeCanShareNoop,
    getCanShareImageFilesSnapshot,
    getServerCanShareSnapshot
  )

  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  const evaluation = useMemo(() => evaluatePosterInput(form, initialTodayIso), [form, initialTodayIso])
  const { model, diagnostics, isValid, isDemoPlaceholder } = evaluation

  // Scan public text fields only; explicitly exclude accountNumber required for VietQR generation.
  const detectedPiiKinds = useMemo<PiiKind[]>(() => {
    const kinds = new Set<PiiKind>()
    for (const value of [
      form.campaignTitle,
      form.organizerName ?? "",
      form.transferNote ?? "",
      form.beneficiaryNote ?? "",
    ]) {
      for (const kind of detectTextPiiKinds(value)) {
        kinds.add(kind)
      }
    }
    return Array.from(kinds)
  }, [form.campaignTitle, form.organizerName, form.transferNote, form.beneficiaryNote])

  const formatSpec = POSTER_FORMATS[format]

  const posterSvg = useMemo(() => {
    if (!model) return null
    return buildPosterSvg(model, { format, theme })
  }, [model, format, theme])

  const svgDataUrl = useMemo(() => {
    if (!posterSvg) return null
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(posterSvg)}`
  }, [posterSvg])

  const captions = useMemo(() => {
    if (!model) return null
    return buildPosterCaptions(model)
  }, [model])

  const normalizedAccountPreview = useMemo(() => normalizeAccountNumber(form.accountNumber), [form.accountNumber])
  const hasNormalizedAccountDiff = Boolean(normalizedAccountPreview) && normalizedAccountPreview !== form.accountNumber
  const asciiNotePreview = useMemo(
    () => normalizeTransferNoteAscii(form.transferNote ?? "", MAX_TRANSFER_NOTE_ASCII_LENGTH),
    [form.transferNote]
  )

  const bankError = findFieldDiagnostic(diagnostics, "bankBin", "error")
  const accountError = findFieldDiagnostic(diagnostics, "accountNumber", "error")
  const accountLengthWarning = diagnostics.find((item) => item.code === "account_number_napas_length_warning")
  const holderError = findFieldDiagnostic(diagnostics, "accountHolderName", "error")
  const titleError = findFieldDiagnostic(diagnostics, "campaignTitle", "error")
  const targetError = findFieldDiagnostic(diagnostics, "targetAmountVnd", "error")
  const presetError = findFieldDiagnostic(diagnostics, "presetAmountVnd", "error")
  const presetExceedsWarning = diagnostics.find((item) => item.code === "preset_exceeds_target")
  const deadlineError = findFieldDiagnostic(diagnostics, "deadlineDate", "error")
  const decree93Warnings = diagnostics.filter(
    (item) => item.code === "decree93_exceeds_90_days" || item.code === "deadline_in_past"
  )
  const dedicatedAccountReminder = diagnostics.find((item) => item.code === "dedicated_account_reminder")
  const transferNoteInfo = diagnostics.find(
    (item) => item.code === "transfer_note_truncated" || item.code === "transfer_note_normalized"
  )

  const canExport = isValid && model !== null && posterSvg !== null

  function updateField<K extends keyof VietQrPosterInput>(key: K, value: VietQrPosterInput[K]) {
    setForm((prev) => ({ ...prev, [key]: value }))
    setActivePresetId(null)
    setLiveNote("")
  }

  function handleSelectPreset(presetId: VietQrPosterPresetId) {
    const preset = VIETQR_POSTER_PRESETS.find((item) => item.id === presetId) ?? VIETQR_POSTER_PRESETS[0]
    setForm(buildPresetPosterInput(preset.id, initialTodayIso))
    setActivePresetId(preset.id)
    setLiveNote(
      `Đã nạp mẫu "${preset.label}". Đang dùng tài khoản mẫu minh họa — hãy thay bằng số tài khoản nhận thật trước khi chia sẻ.`
    )
  }

  function handleClearAll() {
    setForm(createEmptyPosterInput())
    setActivePresetId(null)
    setLiveNote("Đã xóa sạch toàn bộ thông tin khỏi bộ nhớ tạm trình duyệt.")
  }

  function reportPngExportFailure() {
    setLiveNote("Trình duyệt không thể tạo tệp ảnh PNG lúc này. Bạn có thể dùng nút Tải file SVG sắc nét.")
    toast({ title: "Không tạo được ảnh PNG — hãy thử tải file SVG", tone: "danger" })
  }

  async function handleExportPng(preferShare: boolean) {
    if (!canExport || !model || isExportingPng) return
    setIsExportingPng(true)
    try {
      const [{ shareOrDownloadCanvasPng, waitForCanvasFonts }, { renderPosterToCanvas }] =
        await loadPosterCanvasModules()
      await waitForCanvasFonts()
      const canvas = document.createElement("canvas")
      renderPosterToCanvas(canvas, model, { format, theme })
      const filename = buildExportFilename(format, theme, "png")
      const outcome = await shareOrDownloadCanvasPng(canvas, { filename, title: model.campaignTitle, preferShare })
      if (outcome === "shared") {
        setLiveNote(`Đã mở bảng chia sẻ ảnh Poster PNG (${formatSpec.width}×${formatSpec.height}px): ${filename}.`)
        toast({ title: "Đã mở bảng chia sẻ ảnh Poster PNG", tone: "success" })
      } else if (outcome === "downloaded") {
        setLiveNote(`Đã tải ảnh Poster PNG (${formatSpec.width}×${formatSpec.height}px): ${filename}.`)
        toast({ title: "Đã tải ảnh Poster PNG sắc nét", tone: "success" })
      } else if (outcome === null) {
        reportPngExportFailure()
      }
    } catch {
      reportPngExportFailure()
    } finally {
      setIsExportingPng(false)
    }
  }

  function handleDownloadSvg() {
    if (!canExport || !posterSvg) return
    const filename = buildExportFilename(format, theme, "svg")
    const blob = new Blob([posterSvg], { type: "image/svg+xml;charset=utf-8" })
    triggerBlobDownload(blob, filename)
    setLiveNote(`Đã tải file SVG sắc nét: ${filename}.`)
    toast({ title: "Đã tải file SVG sắc nét", tone: "success" })
  }

  function handlePrintPoster() {
    if (!canExport) return
    if (typeof window !== "undefined" && typeof window.print === "function") {
      window.print()
      setLiveNote("Đã mở hộp thoại in Poster A4.")
    }
  }

  function handleCaptionTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex: number | null = null
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % CAPTION_TABS.length
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + CAPTION_TABS.length) % CAPTION_TABS.length
    } else if (event.key === "Home") {
      nextIndex = 0
    } else if (event.key === "End") {
      nextIndex = CAPTION_TABS.length - 1
    }

    if (nextIndex !== null) {
      event.preventDefault()
      const nextTab = CAPTION_TABS[nextIndex]
      if (nextTab) {
        setActiveCaptionTab(nextTab.id)
        tabRefs.current[nextIndex]?.focus()
      }
    }
  }

  const liveAnnouncement =
    liveNote ||
    (model
      ? `Poster VietQR đã sẵn sàng (${FORMAT_DISPLAY_LABELS[format]}, ${THEME_DISPLAY_LABELS[theme]}): ${model.bankShortName} số tài khoản ${model.accountNumber}.${isDemoPlaceholder ? ` ${DEMO_WATERMARK_TEXT}.` : ""}`
      : "Vui lòng nhập đầy đủ ngân hàng, số tài khoản, chủ tài khoản và tiêu đề chiến dịch để tạo Poster VietQR.")

  return (
    <div data-poster-studio className="space-y-6 print:space-y-0">
      {/* Centralized polite live region for screen-reader announcements */}
      <p className="sr-only" aria-live="polite" aria-atomic="true" data-poster-live-region>
        {liveAnnouncement}
      </p>

      {/* Decree 13/2023 RAM-only compact privacy bar + one-tap wipe button (hidden in print) */}
      <div
        role="note"
        data-privacy-notice
        className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-primary-soft px-4 py-3 print:hidden"
      >
        <div className="flex min-w-0 items-center gap-2">
          <LockIcon width={16} height={16} className="shrink-0 text-primary" />
          <span className="text-sm font-medium text-fg">
            Xử lý cục bộ trên trình duyệt — không gửi dữ liệu lên máy chủ
          </span>
          <InfoTip
            id="poster-privacy-details"
            label="Chi tiết bảo mật Nghị định 13/2023 và nguyên tắc không lưu dữ liệu"
          >
            {POSTER_PRIVACY_TOOLTIP}
          </InfoTip>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={handleClearAll}
          data-clear-all
          className="shrink-0 max-sm:w-full"
        >
          Xóa trắng
        </Button>
      </div>

      {/* Demo placeholder safety warning whenever a synthetic placeholder account is active */}
      {isDemoPlaceholder && (
        <div
          role="status"
          data-demo-warning
          className="flex flex-wrap items-center gap-2 rounded-md bg-warning-soft px-4 py-3 text-sm text-fg print:hidden"
        >
          <AlertCircleIcon width={16} height={16} className="shrink-0 text-warning" />
          <span className="font-semibold">Đang dùng tài khoản mẫu — KHÔNG CHUYỂN TIỀN.</span>
          <span className="text-muted">Thay bằng số tài khoản thật trước khi chia sẻ.</span>
          <InfoTip id="poster-demo-warning-info" label="Giải thích dấu mẫu minh họa trên poster" variant="help">
            Mã QR hiện tại gắn dấu đỏ &ldquo;{DEMO_WATERMARK_TEXT}&rdquo; để tránh chuyển nhầm. Khi bạn nhập số tài
            khoản thật vào ô Số tài khoản nhận và Tên chủ tài khoản, dấu cảnh báo sẽ tự động biến mất.
          </InfoTip>
        </div>
      )}

      {/* Step 1: 4 Vietnamese quick-start compact preset chips (hidden in print) */}
      <div className="min-w-0 space-y-3 print:hidden">
        <div className="flex items-center gap-2">
          <h3 className="text-h3 text-fg">1. Mẫu xem nhanh</h3>
          <InfoTip id="poster-presets-info" label="Thông tin về 4 kịch bản mẫu xem nhanh" variant="help">
            Chọn nhanh 1 trong 4 kịch bản gây quỹ phổ biến tại Việt Nam. Mọi mẫu đều dùng tài khoản giả định an toàn —
            chỉ cần thay bằng thông tin nhận tiền thật của chiến dịch.
          </InfoTip>
        </div>

        <div
          role="group"
          aria-label="Chọn mẫu poster VietQR nhanh"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          {VIETQR_POSTER_PRESETS.map((preset) => {
            const active = activePresetId === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                data-poster-preset={preset.id}
                title={preset.description}
                onClick={() => handleSelectPreset(preset.id)}
                className={cn(
                  "flex min-h-11 min-w-0 cursor-pointer flex-col items-start gap-1.5 rounded border px-3 py-2.5 text-left transition-colors duration-150 motion-reduce:transition-none",
                  active
                    ? "border-primary bg-primary-soft text-fg"
                    : "border-border bg-surface text-fg hover:border-muted"
                )}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className={cn("text-sm font-semibold", active ? "text-primary" : "text-fg")}>
                    {preset.label}
                  </span>
                  {active && <CheckIcon width={16} height={16} className="shrink-0 text-primary" />}
                </span>
                <Badge tone={active ? "brand" : "neutral"}>{preset.badge}</Badge>
              </button>
            )
          })}
        </div>
      </div>

      {/* Main 2-column workspace: Form (left, hidden in print) + Live Poster Preview (right, full A4 in print) */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start print:block">
        {/* Left column: Browser-local Form */}
        <div className="min-w-0 lg:col-span-5 print:hidden">
          <form
            onSubmit={(event) => event.preventDefault()}
            aria-labelledby="poster-form-heading"
            className="space-y-6 card p-4 sm:p-6"
            data-poster-form
            noValidate
          >
            <div className="flex items-center gap-2">
              <h3 id="poster-form-heading" className="text-h3 text-fg">
                2. Thông tin tài khoản &amp; chiến dịch
              </h3>
              <InfoTip id="poster-form-info" label="Cách cập nhật xem trước poster" variant="help">
                Mã VietQR chuẩn ngân hàng Việt Nam và bản xem trước poster cập nhật tức thì ngay khi bạn nhập thông tin.
              </InfoTip>
            </div>

            {/* Fieldset A: Receiving Bank Account */}
            <fieldset className="space-y-4">
              <legend className="text-sm font-semibold text-fg">Tài khoản ngân hàng nhận ủng hộ</legend>

              <Field
                htmlFor="poster-bank-bin"
                label="Ngân hàng nhận"
                info="Hỗ trợ 47 ngân hàng tại Việt Nam. Chọn đúng ngân hàng phát hành tài khoản nhận để ứng dụng ngân hàng quét VietQR chính xác."
                infoLabel="Giải thích chọn ngân hàng nhận VietQR"
                error={bankError?.message}
              >
                <select
                  id="poster-bank-bin"
                  name="bank_bin"
                  value={form.bankBin}
                  onChange={(event) => updateField("bankBin", event.target.value)}
                  className={cn(FIELD_CONTROL_CLASS, "cursor-pointer")}
                >
                  {BANKS.map((bank) => (
                    <option key={bank.bin} value={bank.bin}>
                      {bank.shortName} — {bank.name} ({bank.bin})
                    </option>
                  ))}
                </select>
              </Field>

              <Field
                htmlFor="poster-account-number"
                label="Số tài khoản nhận"
                info="Nhập 6–20 ký tự chữ số hoặc chữ cái không dấu. Khoảng trắng và dấu gạch ngang sẽ tự động được bỏ khi nhúng vào mã VietQR."
                infoLabel="Định dạng số tài khoản nhận VietQR"
                infoVariant="help"
                hint={hasNormalizedAccountDiff ? `Chuẩn hóa nhúng vào VietQR: ${normalizedAccountPreview}` : undefined}
                hintId={hasNormalizedAccountDiff ? "poster-account-number-hint" : undefined}
                error={accountError?.message}
              >
                <Input
                  id="poster-account-number"
                  name="account_number"
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={24}
                  required
                  value={form.accountNumber}
                  onChange={(event) => updateField("accountNumber", event.target.value)}
                  placeholder="VD: 1029384756"
                />
              </Field>

              {accountLengthWarning && (
                <Callout tone="warning" role="status" title={accountLengthWarning.title}>
                  <p className="text-sm text-fg">{accountLengthWarning.message}</p>
                </Callout>
              )}

              <Field
                htmlFor="poster-account-holder"
                label="Tên chủ tài khoản"
                info="Hiển thị in hoa trên poster để người ủng hộ đối chiếu đúng tên người nhận trước khi bấm chuyển tiền."
                infoLabel="Giải thích tên chủ tài khoản trên poster"
                error={holderError?.message}
              >
                <Input
                  id="poster-account-holder"
                  name="account_holder_name"
                  type="text"
                  autoComplete="off"
                  maxLength={80}
                  required
                  value={form.accountHolderName}
                  onChange={(event) => updateField("accountHolderName", event.target.value)}
                  placeholder="VD: NGUYEN VAN AN"
                />
              </Field>
            </fieldset>

            <Separator />

            {/* Fieldset B: Campaign & Transfer Info */}
            <fieldset className="space-y-4">
              <legend className="text-sm font-semibold text-fg">Chiến dịch &amp; nội dung chuyển khoản</legend>

              <Field
                htmlFor="poster-campaign-title"
                label="Tiêu đề chiến dịch"
                info="Nêu ngắn gọn mục đích gây quỹ và người thụ hưởng (tối đa 140 ký tự) để hiển thị rõ trên poster và bài đăng."
                infoLabel="Hướng dẫn viết tiêu đề chiến dịch"
                error={titleError?.message}
              >
                <Input
                  id="poster-campaign-title"
                  name="campaign_title"
                  type="text"
                  maxLength={140}
                  required
                  value={form.campaignTitle}
                  onChange={(event) => updateField("campaignTitle", event.target.value)}
                  placeholder="VD: Hỗ trợ viện phí phẫu thuật cho bé Minh An"
                />
              </Field>

              <Field htmlFor="poster-organizer-name" label="Đơn vị / Người phát động (tùy chọn)">
                <Input
                  id="poster-organizer-name"
                  name="organizer_name"
                  type="text"
                  autoComplete="organization"
                  maxLength={80}
                  value={form.organizerName ?? ""}
                  onChange={(event) => updateField("organizerName", event.target.value)}
                  placeholder="VD: Nhóm Thiện Nguyện Bếp Ấm"
                />
              </Field>

              <Field
                htmlFor="poster-transfer-note"
                label="Nội dung chuyển khoản"
                info="Tự động bỏ dấu tiếng Việt và rút gọn tối đa 25 ký tự không dấu để mọi ứng dụng ngân hàng đọc ổn định và giúp bạn lọc sao kê nhanh."
                infoLabel="Vì sao nội dung chuyển khoản giới hạn 25 ký tự không dấu"
                infoVariant="help"
              >
                <Input
                  id="poster-transfer-note"
                  name="transfer_note"
                  type="text"
                  autoComplete="off"
                  maxLength={80}
                  value={form.transferNote ?? ""}
                  onChange={(event) => updateField("transferNote", event.target.value)}
                  placeholder="VD: Ung ho vien phi Minh An"
                  aria-describedby="poster-transfer-note-preview"
                />
              </Field>

              <div
                id="poster-transfer-note-preview"
                data-transfer-note-preview
                className="rounded-md bg-surface p-3 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-muted">Nhúng vào VietQR (không dấu):</span>
                  <span className="font-semibold text-primary tabular-nums">
                    {asciiNotePreview.length}/{MAX_TRANSFER_NOTE_ASCII_LENGTH} ký tự
                  </span>
                </div>
                <p className="mt-1 font-mono text-base font-semibold break-all text-fg">
                  {asciiNotePreview || "(Không đặt sẵn — người ủng hộ tự ghi)"}
                </p>
                {transferNoteInfo && <p className="mt-1 text-sm text-muted">{transferNoteInfo.message}</p>}
              </div>
            </fieldset>

            <Separator />

            {/* Fieldset C: Amounts & Decree 93 Transparency */}
            <fieldset className="space-y-4">
              <legend className="text-sm font-semibold text-fg">Số tiền &amp; minh bạch Nghị định 93/2021</legend>

              <Field
                htmlFor="poster-target-vnd"
                label="Mục tiêu vận động (VNĐ, tùy chọn)"
                info="Nhập số nguyên dương tính bằng đồng (VD: 80.000.000). Có thể để trống nếu vận động theo nhu cầu thực tế."
                infoLabel="Hướng dẫn nhập mục tiêu vận động"
                error={targetError?.message}
              >
                <Input
                  id="poster-target-vnd"
                  name="target_amount_vnd"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={form.targetAmountVnd ?? ""}
                  onChange={(event) => updateField("targetAmountVnd", event.target.value)}
                  placeholder="VD: 80.000.000"
                />
              </Field>

              <div className="space-y-2">
                <Field
                  htmlFor="poster-preset-vnd"
                  label="Số tiền gợi ý trong VietQR (tùy chọn)"
                  info="Để trống để tạo VietQR tĩnh (người gửi tự nhập số tiền), hoặc chọn mức gợi ý bên dưới để tạo VietQR động."
                  infoLabel="Phân biệt VietQR tĩnh và VietQR động"
                  infoVariant="help"
                  error={presetError?.message}
                >
                  <Input
                    id="poster-preset-vnd"
                    name="preset_amount_vnd"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={form.presetAmountVnd ?? ""}
                    onChange={(event) => updateField("presetAmountVnd", event.target.value)}
                    placeholder="VD: 200.000 (hoặc để trống)"
                  />
                </Field>

                <div role="group" aria-label="Chọn nhanh số tiền gợi ý trên VietQR" className="flex flex-wrap gap-2">
                  {PRESET_AMOUNT_CHIPS.map((chip) => {
                    const active =
                      chip.amountVnd === null
                        ? (form.presetAmountVnd ?? "").trim() === ""
                        : model?.presetAmountVnd === chip.amountVnd
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        aria-pressed={active}
                        data-preset-amount-chip={chip.id}
                        onClick={() => {
                          updateField("presetAmountVnd", chip.value)
                          setLiveNote(
                            chip.amountVnd === null
                              ? "Đã chuyển sang VietQR tĩnh (không cố định số tiền)."
                              : `Đã đặt số tiền gợi ý trên VietQR: ${chip.label}.`
                          )
                        }}
                        className={cn(
                          "min-h-11 cursor-pointer rounded border px-3 py-1.5 text-sm font-medium tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                          active
                            ? "border-primary bg-primary-soft text-primary"
                            : "border-border bg-surface text-fg hover:border-muted"
                        )}
                      >
                        {chip.label}
                      </button>
                    )
                  })}
                </div>

                {presetExceedsWarning && (
                  <Callout tone="warning" role="status" title={presetExceedsWarning.title}>
                    <p className="text-sm text-fg">{presetExceedsWarning.message}</p>
                  </Callout>
                )}
              </div>

              <Field
                htmlFor="poster-deadline-date"
                label="Hạn kết thúc tiếp nhận"
                info="Mốc 90 ngày (Khoản 2 Điều 8 NĐ 93/2021) áp dụng cho cơ quan, tổ chức thuộc Điều 6 cứu trợ thiên tai, dịch bệnh, sự cố tính từ ngày phát động — trừ cam kết với bên đóng góp hoặc quyết định kéo dài của Ban Vận động cấp tỉnh trở lên (đơn vị không tự gia hạn; dừng nhận/đóng tài khoản theo Điều 9). Cá nhân thực hiện riêng theo Điều 17 & Mẫu số 01; hỗ trợ bệnh hiểm nghèo hay mục đích khác vẫn theo quy định và thời hạn cam kết."
                infoLabel="Quy định hạn tiếp nhận 90 ngày theo Khoản 2 Điều 8 Nghị định 93/2021"
                infoVariant="help"
                error={deadlineError?.message}
              >
                <Input
                  id="poster-deadline-date"
                  name="deadline_date"
                  type="date"
                  value={form.deadlineDate ?? ""}
                  onChange={(event) => updateField("deadlineDate", event.target.value)}
                />
              </Field>

              {decree93Warnings.map((warning) => (
                <Callout
                  key={warning.code}
                  tone="warning"
                  role="status"
                  data-decree93-warning={warning.code}
                  title={warning.title}
                >
                  <p className="text-sm text-fg">{warning.message}</p>
                </Callout>
              ))}

              <Field
                htmlFor="poster-beneficiary-note"
                label="Ghi chú minh bạch (tùy chọn)"
                info="In ở dải minh bạch trên poster (VD: Công khai hóa đơn viện phí & sao kê hằng tuần)."
                infoLabel="Vị trí hiển thị ghi chú minh bạch trên poster"
              >
                <Input
                  id="poster-beneficiary-note"
                  name="beneficiary_note"
                  type="text"
                  maxLength={140}
                  value={form.beneficiaryNote ?? ""}
                  onChange={(event) => updateField("beneficiaryNote", event.target.value)}
                  placeholder="VD: Công khai sao kê hằng tuần và biên lai giải ngân"
                />
              </Field>

              <div className="space-y-2">
                <div className="flex min-h-11 items-center justify-between gap-2 rounded-md bg-surface px-3 py-2">
                  <label
                    htmlFor="poster-dedicated-account"
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-sm font-medium text-fg"
                  >
                    <input
                      id="poster-dedicated-account"
                      name="dedicated_account_declared"
                      type="checkbox"
                      checked={form.dedicatedAccountDeclared !== false}
                      onChange={(event) => updateField("dedicatedAccountDeclared", event.target.checked)}
                      className="size-4 shrink-0 accent-primary"
                    />
                    <span className="min-w-0">Dùng tài khoản ngân hàng riêng cho đợt vận động</span>
                  </label>
                  <InfoTip
                    id="poster-dedicated-account-info"
                    label="Quy định tài khoản riêng theo Điều 17 Nghị định 93/2021"
                    variant="help"
                  >
                    Theo Điều 17 Nghị định 93/2021/NĐ-CP, người vận động cần mở tài khoản riêng cho mỗi đợt để tách bạch
                    hoàn toàn dòng tiền từ thiện và chi tiêu cá nhân.
                  </InfoTip>
                </div>

                {dedicatedAccountReminder && (
                  <Callout
                    tone="warning"
                    role="status"
                    data-dedicated-account-warning
                    title={dedicatedAccountReminder.title}
                  >
                    <p className="text-sm text-fg">{dedicatedAccountReminder.message}</p>
                  </Callout>
                )}
              </div>
            </fieldset>
          </form>
        </div>

        {/* Right column: Format/Theme controls, Live Poster Preview & Export Actions, Tabbed Caption Kit */}
        <div className="min-w-0 space-y-6 lg:col-span-7 print:space-y-0">
          {/* Live Poster Preview & Export Card */}
          <div className="space-y-5 card p-4 sm:p-6 print:border-0 print:p-0">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:hidden">
              <div className="min-w-0">
                <h3 className="text-h3 text-fg">3. Xem trước &amp; tải xuống</h3>
                <p className="mt-1 text-sm text-muted tabular-nums">
                  {formatSpec.width} × {formatSpec.height}px · {model?.isDynamicQr ? "VietQR động" : "VietQR tĩnh"}
                </p>
              </div>
              <Badge
                tone={isDemoPlaceholder ? "warning" : isValid ? "brand" : "danger"}
                icon={<QrCodeIcon width={14} height={14} />}
              >
                {isDemoPlaceholder ? "Bản mẫu minh họa" : isValid ? "Sẵn sàng xuất" : "Cần bổ sung thông tin"}
              </Badge>
            </div>

            {/* Format & Theme selectors (hidden in print) */}
            <div className="grid gap-4 sm:grid-cols-2 print:hidden">
              <fieldset className="min-w-0 space-y-2">
                <legend className="text-sm font-medium text-fg">Khổ ảnh poster</legend>
                <div className="grid grid-cols-3 gap-2">
                  {POSTER_FORMAT_LIST.map((item) => {
                    const checked = format === item.id
                    const inputId = `poster-format-${item.id}`
                    return (
                      <label
                        key={item.id}
                        htmlFor={inputId}
                        data-poster-format={item.id}
                        className={cn(
                          "flex min-h-11 cursor-pointer flex-col items-center justify-center rounded border px-2 py-2 text-center text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none",
                          checked
                            ? "border-primary bg-primary-soft text-primary"
                            : "border-border bg-surface text-fg hover:border-muted"
                        )}
                      >
                        <input
                          id={inputId}
                          type="radio"
                          name="poster_format"
                          value={item.id}
                          checked={checked}
                          onChange={() => {
                            setFormat(item.id)
                            setLiveNote(`Đã đổi khổ poster sang ${FORMAT_DISPLAY_LABELS[item.id]}.`)
                          }}
                          className="sr-only"
                        />
                        <span>{FORMAT_DISPLAY_LABELS[item.id]}</span>
                        <span className="text-xs font-normal text-muted tabular-nums">
                          {item.width}×{item.height}
                        </span>
                      </label>
                    )
                  })}
                </div>
              </fieldset>

              <fieldset className="min-w-0 space-y-2">
                <legend className="text-sm font-medium text-fg">Bảng màu poster</legend>
                <div className="grid grid-cols-3 gap-2">
                  {POSTER_THEME_LIST.map((item) => {
                    const checked = theme === item.id
                    const inputId = `poster-theme-${item.id}`
                    return (
                      <label
                        key={item.id}
                        htmlFor={inputId}
                        data-poster-theme={item.id}
                        className={cn(
                          "flex min-h-11 cursor-pointer flex-col items-center justify-center rounded border px-2 py-2 text-center text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none",
                          checked
                            ? "border-primary bg-primary-soft text-primary"
                            : "border-border bg-surface text-fg hover:border-muted"
                        )}
                      >
                        <input
                          id={inputId}
                          type="radio"
                          name="poster_theme"
                          value={item.id}
                          checked={checked}
                          onChange={() => {
                            setTheme(item.id)
                            setLiveNote(`Đã đổi bảng màu poster sang ${THEME_DISPLAY_LABELS[item.id]}.`)
                          }}
                          className="sr-only"
                        />
                        <span>{THEME_DISPLAY_LABELS[item.id]}</span>
                      </label>
                    )
                  })}
                </div>
              </fieldset>
            </div>

            {/* Always-mounted polite Decree 13 PII warning + Export toolbar (hidden in print) */}
            <div className="print:hidden">
              <div role="status" aria-live="polite" data-poster-pii-status>
                {detectedPiiKinds.length > 0 && (
                  <Callout
                    id="poster-pii-warning"
                    tone="warning"
                    title={`Lưu ý bảo vệ dữ liệu cá nhân: ${formatPiiKindLabels(detectedPiiKinds)}`}
                    data-public-pii-warning="true"
                    className="mb-4 text-sm"
                  >
                    <p className="max-w-[68ch]">
                      Nội dung tiêu đề, đơn vị phát động, nội dung chuyển khoản và ghi chú minh bạch sẽ hiển thị công
                      khai trên poster và bộ bài đăng đi kèm. Để bảo vệ quyền riêng tư theo Nghị định 13/2023/NĐ-CP, hãy
                      xóa SĐT, số tài khoản phụ, CCCD/CMND hoặc email cá nhân khỏi các ô văn bản này trước khi xuất ảnh
                      hay sao chép. Bạn vẫn có thể xuất ảnh hoặc sao chép nếu chắc chắn muốn công khai.
                    </p>
                  </Callout>
                )}
              </div>

              {/* Export toolbar: STRICTLY ONE .btn-primary in the entire studio */}
              <div className="flex flex-wrap items-center gap-2">
                {supportsFileShare && (
                  <Button
                    variant="primary"
                    disabled={!canExport || isExportingPng}
                    onPointerEnter={preloadPosterCanvasChunks}
                    onFocus={preloadPosterCanvasChunks}
                    onTouchStart={preloadPosterCanvasChunks}
                    onClick={() => void handleExportPng(true)}
                    data-share-png
                    className="min-h-11 max-sm:w-full"
                  >
                    <ShareIcon width={20} height={20} />
                    {isExportingPng ? "Đang tạo ảnh PNG..." : "Chia sẻ / Lưu ảnh"}
                  </Button>
                )}
                <Button
                  variant={supportsFileShare ? "secondary" : "primary"}
                  disabled={!canExport || isExportingPng}
                  onPointerEnter={preloadPosterCanvasChunks}
                  onFocus={preloadPosterCanvasChunks}
                  onTouchStart={preloadPosterCanvasChunks}
                  onClick={() => void handleExportPng(false)}
                  data-download-png
                  className="min-h-11 max-sm:w-full"
                >
                  <DownloadIcon width={20} height={20} />
                  {!supportsFileShare && isExportingPng ? "Đang tạo ảnh PNG..." : "Tải ảnh Poster PNG"}
                </Button>
                <Button
                  variant="secondary"
                  disabled={!canExport}
                  onClick={handleDownloadSvg}
                  data-download-svg
                  className="min-h-11"
                >
                  <ImageIcon width={20} height={20} />
                  Tải file SVG sắc nét
                </Button>
                <Button
                  variant="secondary"
                  disabled={!canExport}
                  onClick={handlePrintPoster}
                  data-print-poster
                  className="min-h-11"
                >
                  <PrinterIcon width={20} height={20} />
                  In Poster A4
                </Button>
              </div>
            </div>

            {/* Live Poster Preview Stage (prints cleanly as single A4 sheet) */}
            {svgDataUrl && model ? (
              <figure data-poster-preview-stage className="rounded-md bg-surface p-3 sm:p-4 print:bg-bg print:p-0">
                <div
                  className={cn(
                    "mx-auto w-full",
                    format === "story_9x16" ? "max-w-sm" : "max-w-lg",
                    "print:max-w-none"
                  )}
                >
                  {/* Intentional raw <img> for local data:image/svg+xml payload — zero external requests, zero raw HTML injection */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={svgDataUrl}
                    alt={`Xem trước Poster VietQR ${model.campaignTitle} — ${model.bankShortName} ${model.accountNumber}`}
                    width={formatSpec.width}
                    height={formatSpec.height}
                    data-poster-preview-img
                    className="mx-auto block h-auto w-full rounded border border-border print:max-h-[265mm] print:w-auto print:border-0"
                  />
                </div>
                <figcaption className="mt-3 text-center text-sm text-muted print:hidden">
                  Quét thử bằng ứng dụng ngân hàng trước khi phát hành.
                </figcaption>
              </figure>
            ) : (
              <div
                data-poster-empty-preview
                className="flex flex-col items-center justify-center gap-3 rounded-md bg-surface p-8 text-center print:hidden"
              >
                <AlertCircleIcon width={32} height={32} className="text-muted" />
                <p className="text-base font-semibold text-fg">Chưa đủ thông tin để tạo mã VietQR</p>
                <p className="max-w-[46ch] text-sm text-muted">
                  Vui lòng chọn ngân hàng và nhập số tài khoản hợp lệ (6–20 ký tự), hoặc bấm một trong 4 mẫu gợi ý phía
                  trên để xem trước ngay.
                </p>
              </div>
            )}

            <div className="flex items-center gap-2 text-sm text-muted print:hidden">
              <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
              <span>Poster gắn sẵn lưu ý minh bạch không thu hộ.</span>
              <InfoTip id="poster-shield-disclaimer-info" label="Chi tiết lưu ý minh bạch in sẵn trên poster">
                Mọi poster xuất ra đều gắn sẵn ghi chú minh bạch: Give.vn không thu hộ / không giữ tiền và không xác
                minh tài khoản ngoài nền tảng — người ủng hộ tự đối chiếu sao kê độc lập với người gây quỹ.
              </InfoTip>
            </div>
          </div>

          {/* Step 4: Accessible W3C Tabbed Zalo / Facebook / Short Caption Kit (hidden in print) */}
          <section
            aria-labelledby="poster-captions-heading"
            data-caption-kit
            className="space-y-4 card p-4 sm:p-6 print:hidden"
          >
            <div className="flex items-center gap-2">
              <h3 id="poster-captions-heading" className="text-h3 text-fg">
                4. Bộ bài đăng đi kèm
              </h3>
              <InfoTip id="poster-captions-info" label="Thông tin về bộ bài đăng đi kèm poster" variant="help">
                Văn bản thuần đồng bộ sẵn số tài khoản, nội dung chuyển khoản không dấu và thông tin minh bạch theo Nghị
                định 93/2021 cho Facebook, Zalo và tin nhắn ngắn.
              </InfoTip>
            </div>

            <div className="border-b border-border">
              <div
                role="tablist"
                aria-label="Chọn nền tảng sao chép bài đăng"
                className="-mx-1 -mb-px flex [scrollbar-width:none] items-center gap-6 overflow-x-auto px-1"
              >
                {CAPTION_TABS.map((tab, index) => {
                  const active = activeCaptionTab === tab.id
                  return (
                    <button
                      key={tab.id}
                      ref={(node) => {
                        tabRefs.current[index] = node
                      }}
                      type="button"
                      role="tab"
                      id={`caption-tab-${tab.id}`}
                      aria-selected={active}
                      aria-controls={`caption-panel-${tab.id}`}
                      tabIndex={active ? 0 : -1}
                      data-caption-tab={tab.id}
                      onClick={() => setActiveCaptionTab(tab.id)}
                      onKeyDown={(event) => handleCaptionTabKeyDown(event, index)}
                      className={cn(
                        "relative -mx-1 inline-flex h-11 shrink-0 cursor-pointer items-center px-1 pb-0.5 text-base font-semibold whitespace-nowrap transition-colors duration-150 focus-visible:-outline-offset-2 motion-reduce:transition-none",
                        "after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:transition-colors after:duration-150 motion-reduce:after:transition-none",
                        active ? "text-fg after:bg-primary" : "text-muted hover:text-fg hover:after:bg-border"
                      )}
                    >
                      {tab.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {CAPTION_TABS.map((tab) => {
              const active = activeCaptionTab === tab.id
              const text = captions ? captions[tab.id] : ""
              return (
                <div
                  key={tab.id}
                  role="tabpanel"
                  id={`caption-panel-${tab.id}`}
                  aria-labelledby={`caption-tab-${tab.id}`}
                  hidden={!active}
                  data-caption-panel={tab.id}
                  className="space-y-4"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="text-sm text-muted">{tab.shortLabel}</span>
                      <InfoTip id={`caption-tab-${tab.id}-info`} label={tab.infoLabel}>
                        {tab.description}
                      </InfoTip>
                    </div>
                    {text && <CopyButton value={text} label={tab.copyLabel} name={tab.copyName} />}
                  </div>

                  {text ? (
                    <pre
                      data-caption-text={tab.id}
                      className="max-h-72 overflow-auto rounded-md bg-surface p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap text-fg"
                    >
                      {text}
                    </pre>
                  ) : (
                    <div className="rounded-md bg-surface p-4 text-sm text-muted">
                      Nhập số tài khoản hợp lệ hoặc chọn mẫu phía trên để tạo bài đăng sẵn sàng sao chép.
                    </div>
                  )}
                </div>
              )
            })}
          </section>
        </div>
      </div>
    </div>
  )
}
