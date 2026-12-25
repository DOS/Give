"use client"

import Link from "next/link"
import { useMemo, useState } from "react"

import { Badge } from "@/components/ui/Badge"
import { BankIcon, ChevronDownIcon, InfoIcon } from "@/components/ui/icons"
import { cn } from "@/lib/utils"

export interface BankExportGuide {
  bin: string
  shortName: string
  appName: string
  formats: string
  steps: readonly [string, string, string]
}

export const BANK_EXPORT_GUIDES: readonly BankExportGuide[] = [
  {
    bin: "970436",
    shortName: "Vietcombank",
    appName: "VCB Digibank",
    formats: "PDF / Excel",
    steps: [
      "Mở app VCB Digibank, chọn Tài khoản rồi bấm vào tài khoản nhận ủng hộ.",
      "Chọn Lịch sử giao dịch, lọc khoảng ngày cần xuất sao kê.",
      "Bấm biểu tượng Tải về / Xuất sao kê để lưu file PDF hoặc Excel gốc về máy.",
    ],
  },
  {
    bin: "970422",
    shortName: "MB Bank",
    appName: "MB Bank",
    formats: "PDF / Excel",
    steps: [
      "Mở app MB Bank, vào mục Tài khoản và chọn tài khoản nhận ủng hộ.",
      "Chọn Lịch sử giao dịch, lọc theo khoảng thời gian cần công khai.",
      "Bấm Xuất sao kê / Gửi email để nhận file PDF hoặc Excel gốc từ ngân hàng.",
    ],
  },
  {
    bin: "970407",
    shortName: "Techcombank",
    appName: "Techcombank Mobile",
    formats: "PDF / Excel / CSV",
    steps: [
      "Mở app Techcombank Mobile, vào Tài khoản & Thẻ rồi chọn tài khoản nhận tiền.",
      "Bấm Lịch sử giao dịch (hoặc biểu tượng ⋯), chọn Xuất sao kê.",
      "Chọn khoảng ngày và tải file PDF, Excel hoặc CSV gốc về máy (hoặc nhận qua email).",
    ],
  },
  {
    bin: "970418",
    shortName: "BIDV",
    appName: "BIDV SmartBanking",
    formats: "PDF / Excel",
    steps: [
      "Mở app BIDV SmartBanking, vào mục Tài khoản và chọn tài khoản nhận ủng hộ.",
      "Chọn Lịch sử giao dịch, nhập ngày bắt đầu và ngày kết thúc.",
      "Bấm Xuất file và chọn định dạng PDF hoặc Excel để lưu sao kê gốc.",
    ],
  },
  {
    bin: "970416",
    shortName: "ACB",
    appName: "ACB ONE",
    formats: "PDF / Excel",
    steps: [
      "Mở app ACB ONE, chọn Tài khoản thanh toán rồi bấm vào số tài khoản nhận ủng hộ.",
      "Vào Lịch sử giao dịch, mở Bộ lọc để đặt khoảng ngày cần xuất.",
      "Bấm Xuất sao kê (hoặc Gửi qua email) để tải file PDF hoặc Excel gốc.",
    ],
  },
  {
    bin: "970432",
    shortName: "VPBank",
    appName: "VPBank NEO",
    formats: "PDF / Excel",
    steps: [
      "Mở app VPBank NEO, vào Tài khoản và mở tài khoản thanh toán nhận ủng hộ.",
      "Chọn Lịch sử giao dịch, lọc khoảng thời gian cần đối soát.",
      "Bấm Xuất sao kê / Gửi email để lưu file PDF hoặc Excel gốc về máy.",
    ],
  },
  {
    bin: "970415",
    shortName: "VietinBank",
    appName: "VietinBank iPay",
    formats: "PDF / Excel",
    steps: [
      "Mở app VietinBank iPay, chọn Tài khoản rồi bấm vào tài khoản nhận tiền.",
      "Mở Lịch sử giao dịch, chọn khoảng ngày cần lấy sao kê.",
      "Bấm Xuất sao kê (hoặc Tải về) ở định dạng PDF hoặc Excel gốc.",
    ],
  },
  {
    bin: "970423",
    shortName: "TPBank",
    appName: "TPBank",
    formats: "PDF / Excel",
    steps: [
      "Mở app TPBank, vào mục Tài khoản và chọn tài khoản nhận ủng hộ.",
      "Chọn Lịch sử giao dịch, lọc theo khoảng ngày cần xuất sao kê.",
      "Bấm Xuất sao kê để tải file PDF hoặc Excel gốc (hoặc nhận qua email).",
    ],
  },
  {
    bin: "970403",
    shortName: "Sacombank",
    appName: "Sacombank",
    formats: "PDF / Excel",
    steps: [
      "Mở app Sacombank Pay (hoặc mBanking), vào Tài khoản và chọn tài khoản nhận tiền.",
      "Vào Lịch sử giao dịch, đặt khoảng thời gian cần xuất sao kê.",
      "Chọn Xuất sao kê / Gửi email để lưu file PDF hoặc Excel gốc về máy.",
    ],
  },
] as const

const GUIDE_BY_BIN = new Map<string, BankExportGuide>(BANK_EXPORT_GUIDES.map((guide) => [guide.bin, guide]))

export const BANK_STATEMENT_EXPORT_TIP_VI = "Tải file PDF/Excel gốc từ app ngân hàng — không chụp ảnh màn hình."

/**
 * Resolves the normalized set of linked bank BINs that match our supported
 * export guides, preserving the caller's priority order.
 */
export function resolveLinkedBankBins(linkedBankBins: readonly (string | null | undefined)[] | undefined): string[] {
  if (!linkedBankBins || linkedBankBins.length === 0) return []
  const seen = new Set<string>()
  const matched: string[] = []
  for (const raw of linkedBankBins) {
    const bin = raw?.trim()
    if (!bin || seen.has(bin) || !GUIDE_BY_BIN.has(bin)) continue
    seen.add(bin)
    matched.push(bin)
  }
  return matched
}

export function resolveInitialBankBin(linkedBankBins: readonly (string | null | undefined)[] | undefined): string {
  const matched = resolveLinkedBankBins(linkedBankBins)
  return matched[0] ?? BANK_EXPORT_GUIDES[0]!.bin
}

export interface BankStatementExportGuideProps {
  /** Receiving-account bank BINs already loaded on `/quan-ly/sao-ke` (zero extra DB queries). */
  linkedBankBins?: readonly (string | null | undefined)[]
  /** Whether the `<details>` disclosure starts open (defaults to `true`). */
  defaultOpen?: boolean
  /** Whether to show the `/kiem-tra-sao-ke` cross-link in the tip bar (defaults to `true`). */
  showTryCheckerLink?: boolean
  /** Landmark element to render as the root wrapper (defaults to `"section"`). */
  as?: "section" | "aside"
  /** Optional className merged onto the root wrapper. */
  className?: string
}

/**
 * Compact, progressive-disclosure per-bank statement export guide (DOS/Give#1192, DOS/Give#1215).
 *
 * Renders as a single flat `card` without nested bordered boxes (DESIGN.md 1.2 & 5),
 * auto-highlighting the organizer's own receiving bank(s) from already-loaded accounts
 * and offering 1-tap switching across 9 major Vietnamese mobile banking apps.
 */
export function BankStatementExportGuide({
  linkedBankBins,
  defaultOpen = true,
  showTryCheckerLink = true,
  as = "section",
  className,
}: BankStatementExportGuideProps) {
  const matchedLinkedBins = useMemo(() => resolveLinkedBankBins(linkedBankBins), [linkedBankBins])
  const linkedSet = useMemo(() => new Set(matchedLinkedBins), [matchedLinkedBins])
  const orderedGuides = useMemo(() => {
    if (matchedLinkedBins.length === 0) return BANK_EXPORT_GUIDES
    const linkedFirst = matchedLinkedBins
      .map((bin) => GUIDE_BY_BIN.get(bin))
      .filter((guide): guide is BankExportGuide => Boolean(guide))
    const remaining = BANK_EXPORT_GUIDES.filter((guide) => !linkedSet.has(guide.bin))
    return [...linkedFirst, ...remaining]
  }, [matchedLinkedBins, linkedSet])

  const [selectedBin, setSelectedBin] = useState<string>(() => resolveInitialBankBin(linkedBankBins))
  const [isOpen, setIsOpen] = useState<boolean>(defaultOpen)

  const activeGuide = GUIDE_BY_BIN.get(selectedBin) ?? orderedGuides[0]!
  const isActiveLinked = linkedSet.has(activeGuide.bin)
  const Wrapper = as

  return (
    <Wrapper
      id="export-guide"
      aria-label="Hướng dẫn xuất file sao kê từ app ngân hàng"
      data-bank-export-guide
      className={cn("min-w-0 scroll-mt-24 card p-4 sm:p-6", className)}
    >
      <details
        className="group/export-guide"
        data-bank-export-guide-disclosure
        open={isOpen}
        onToggle={(event) => setIsOpen(event.currentTarget.open)}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-semibold text-fg transition-colors duration-150 hover:text-primary motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <BankIcon width={18} height={18} className="shrink-0 text-primary" />
            <span>Cách xuất file sao kê từ app ngân hàng (3 bước)</span>
            {matchedLinkedBins.length > 0 && (
              <Badge tone="brand" wrap>
                {GUIDE_BY_BIN.get(matchedLinkedBins[0]!)?.shortName}
                {matchedLinkedBins.length > 1 ? ` +${matchedLinkedBins.length - 1}` : ""}
              </Badge>
            )}
          </span>
          <ChevronDownIcon
            width={16}
            height={16}
            className="shrink-0 text-muted transition-transform duration-150 group-open/export-guide:rotate-180 motion-reduce:transition-none"
          />
        </summary>

        <div className="mt-4 space-y-4 border-t border-border pt-4">
          <div
            role="group"
            aria-label="Chọn ngân hàng để xem hướng dẫn xuất sao kê"
            className="flex flex-wrap items-center gap-2"
          >
            {orderedGuides.map((guide) => {
              const selected = guide.bin === activeGuide.bin
              const isLinked = linkedSet.has(guide.bin)
              return (
                <button
                  key={guide.bin}
                  type="button"
                  aria-pressed={selected}
                  data-bank-bin={guide.bin}
                  data-bank-linked={isLinked ? "true" : undefined}
                  onClick={() => setSelectedBin(guide.bin)}
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded px-3 py-2 text-sm transition-colors duration-150 motion-reduce:transition-none",
                    selected
                      ? "bg-primary-soft font-semibold text-primary"
                      : "bg-surface font-medium text-fg hover:bg-border"
                  )}
                >
                  <span>{guide.shortName}</span>
                  {isLinked && <span className="size-1.5 shrink-0 rounded bg-primary" aria-hidden="true" />}
                </button>
              )
            })}
          </div>

          <div className="min-w-0 space-y-3" data-active-bank-bin={activeGuide.bin}>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p className="min-w-0 text-sm font-semibold text-fg">
                {activeGuide.shortName === activeGuide.appName
                  ? activeGuide.shortName
                  : `${activeGuide.shortName} (${activeGuide.appName})`}
              </p>
              <Badge tone="neutral" wrap>
                {activeGuide.formats}
              </Badge>
              {isActiveLinked && (
                <Badge tone="brand" wrap>
                  Tài khoản của bạn
                </Badge>
              )}
            </div>

            <ol className="space-y-2 text-sm text-fg">
              {activeGuide.steps.map((step, index) => (
                <li key={step} className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded bg-primary-soft text-sm font-semibold text-primary tabular-nums"
                  >
                    {index + 1}
                  </span>
                  <span className="max-w-[68ch] min-w-0 leading-relaxed">{step}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-surface px-4 py-3 text-sm">
            <p className="flex min-w-0 items-start gap-2 text-fg">
              <InfoIcon width={18} height={18} className="mt-0.5 shrink-0 text-primary" />
              <span className="min-w-0">{BANK_STATEMENT_EXPORT_TIP_VI}</span>
            </p>
            {showTryCheckerLink && (
              <Link href="/kiem-tra-sao-ke" className="inline-flex min-h-11 shrink-0 items-center link font-medium">
                Kiểm thử file sao kê cục bộ →
              </Link>
            )}
          </div>
        </div>
      </details>
    </Wrapper>
  )
}
