"use client"

import { useId, useMemo, useState } from "react"

import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button } from "@/components/ui/Button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card"
import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "@/components/ui/ClientTabs"
import {
  BankIcon,
  CheckBadgeIcon,
  ChevronDownIcon,
  LedgerIcon,
  PrinterIcon,
  QrCodeIcon,
  SearchIcon,
  ShieldIcon,
  SparkIcon,
} from "@/components/ui/icons"
import { Input } from "@/components/ui/Input"
import { Progress } from "@/components/ui/Progress"
import { RefCode } from "@/components/ui/RefCode"
import { Separator } from "@/components/ui/Separator"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import {
  countStatementRowsByFilter,
  DEMO_CAMPAIGN,
  DEMO_STATEMENT_FILTERS,
  DEMO_ZERO_CUSTODY_NOTE,
  filterDemoStatementRows,
  type DemoCampaignDataset,
  type DemoStatementCategory,
  type DemoStatementFilter,
  type DemoStatementRow,
} from "@/lib/demo-campaign"
import { formatDate, formatDateTime, formatVnd } from "@/lib/format"
import { computeSponsorMatchPreview, formatSponsorMatchRatio } from "@/lib/sponsor-matching"
import { cn } from "@/lib/utils"

export const DEMO_SIMULATOR_PRESETS = [100_000, 200_000, 500_000, 1_000_000] as const

type DemoTabValue = "overview" | "statement" | "disbursements" | "dossier"

const MAX_INPUT_DIGITS = 12

function parseVndInput(raw: string): number {
  const digitsOnly = raw.replace(/\D/g, "").slice(0, MAX_INPUT_DIGITS)
  if (!digitsOnly) return 0
  const parsed = Number(digitsOnly)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0
}

function formatInputDigits(amount: number): string {
  if (!(amount > 0)) return ""
  return new Intl.NumberFormat("vi-VN").format(Math.trunc(amount))
}

function categoryMeta(category: DemoStatementCategory): { label: string; tone: BadgeTone } {
  switch (category) {
    case "community_in":
      return { label: "Tiền vào cộng đồng", tone: "info" }
    case "sponsor_match":
      return { label: "Tài trợ đối ứng 1:1", tone: "brand" }
    case "disbursement":
      return { label: "Giải ngân", tone: "neutral" }
  }
}

function reconciliationMeta(row: DemoStatementRow): { label: string; tone: BadgeTone } {
  if (row.reconciliationStatus === "needs_review") {
    return { label: "Cần đối soát", tone: "warning" }
  }
  return { label: "Đã đối soát", tone: "brand" }
}

/**
 * Non-scannable decorative illustration mimicking the layout of a payment QR
 * frame so visitors understand the VietQR experience without ANY real EMVCo
 * QR payload or scannable banking matrix.
 */
function IllustrativeNonScannableQr({ stampText }: { stampText: string }) {
  return (
    <figure data-demo-illustrative-qr className="flex flex-col items-center rounded-md bg-surface p-4 text-center">
      <div className="relative flex w-full max-w-52 items-center justify-center rounded bg-raised p-3">
        <svg
          viewBox="0 0 160 160"
          width={160}
          height={160}
          aria-hidden="true"
          focusable="false"
          className="h-auto w-full max-w-40"
        >
          <rect
            x="4"
            y="4"
            width="152"
            height="152"
            rx="4"
            fill="var(--surface)"
            stroke="var(--border)"
            strokeWidth="2"
          />
          {/* Stylized non-scannable corner frames */}
          <rect x="16" y="16" width="32" height="32" rx="3" fill="none" stroke="var(--text-muted)" strokeWidth="4" />
          <rect x="26" y="26" width="12" height="12" rx="1" fill="var(--text-muted)" />

          <rect x="112" y="16" width="32" height="32" rx="3" fill="none" stroke="var(--text-muted)" strokeWidth="4" />
          <rect x="122" y="26" width="12" height="12" rx="1" fill="var(--text-muted)" />

          <rect x="16" y="112" width="32" height="32" rx="3" fill="none" stroke="var(--text-muted)" strokeWidth="4" />
          <rect x="26" y="122" width="12" height="12" rx="1" fill="var(--text-muted)" />

          {/* Decorative non-matrix bars & diagonal strike indicating non-payable mock */}
          <rect x="64" y="22" width="32" height="8" rx="2" fill="var(--border)" />
          <rect x="64" y="38" width="20" height="8" rx="2" fill="var(--border)" />
          <rect x="22" y="68" width="24" height="8" rx="2" fill="var(--border)" />
          <rect x="114" y="68" width="24" height="8" rx="2" fill="var(--border)" />
          <rect x="64" y="118" width="36" height="8" rx="2" fill="var(--border)" />
          <rect x="64" y="134" width="24" height="8" rx="2" fill="var(--border)" />
          <rect x="114" y="118" width="24" height="24" rx="2" fill="var(--border)" />

          {/* Prominent central stamp banner so it can never be mistaken for a payable QR */}
          <rect
            x="10"
            y="60"
            width="140"
            height="40"
            rx="4"
            fill="var(--warning-soft)"
            stroke="var(--warning)"
            strokeWidth="1.5"
          />
          <line x1="20" y1="74" x2="140" y2="74" stroke="var(--warning)" strokeWidth="1.5" strokeDasharray="4 4" />
          <line x1="20" y1="86" x2="140" y2="86" stroke="var(--warning)" strokeWidth="1.5" strokeDasharray="4 4" />
        </svg>
        <span className="pointer-events-none absolute inset-x-2 top-1/2 -translate-y-1/2 rounded bg-warning-soft px-2 py-1.5 text-xs font-bold tracking-wide text-warning">
          {stampText}
        </span>
      </div>
      <figcaption className="mt-3 text-sm font-medium text-fg">
        {stampText}
        <span className="mt-1 block text-sm font-normal text-muted">
          Hình minh họa tĩnh không thể quét thanh toán — chỉ để xem luồng chuyển thẳng vào tài khoản chiến dịch.
        </span>
      </figcaption>
    </figure>
  )
}

export interface DemoShowcaseProps {
  dataset?: DemoCampaignDataset
}

/**
 * Interactive 4-tab 60-second transparency showcase for `/demo` (DOS/Give#520).
 *
 * Strictly adheres to DESIGN.md & modern-web-guidance:
 * - Uses Give v15 `ClientTabs`, `Card`, `Badge`, `Table`, `Progress`, `Input`, `Separator`, `RefCode`.
 * - Zero nested bordered cards (single-level `Card` with flat `bg-surface`/`bg-primary-soft` blocks + `Separator`).
 * - Semantic tokens only, 4px/6px radii, 150ms color/opacity motion, `tabular-nums`, `min-h-11` (44px) touch targets.
 * - Zero database queries, zero real bank accounts, zero scannable QR payloads.
 */
export function DemoShowcase({ dataset = DEMO_CAMPAIGN }: DemoShowcaseProps) {
  const uid = useId()
  const [activeTab, setActiveTab] = useState<DemoTabValue>("overview")

  // Tab 1: Interactive 1:1 CSR impact simulator state
  const [simInputText, setSimInputText] = useState<string>(() => formatInputDigits(DEMO_SIMULATOR_PRESETS[1]))
  const donationVnd = parseVndInput(simInputText)
  const simMatch = dataset.simulatorMatch
  const ratioLabel = formatSponsorMatchRatio(simMatch.ratio_num, simMatch.ratio_den)
  const simPreview = computeSponsorMatchPreview(
    donationVnd,
    simMatch.remaining_cap_vnd,
    simMatch.ratio_num,
    simMatch.ratio_den
  )

  // Tab 2: Statement instant reconciliation filter & Vietnamese diacritic-insensitive search
  const [statementFilter, setStatementFilter] = useState<DemoStatementFilter>("all")
  const [searchQuery, setSearchQuery] = useState("")

  const filterCounts = useMemo(() => countStatementRowsByFilter(dataset.statementRows), [dataset.statementRows])
  const filteredRows = useMemo(
    () => filterDemoStatementRows(dataset.statementRows, statementFilter, searchQuery),
    [dataset.statementRows, statementFilter, searchQuery]
  )

  // Tab 3: Expandable milestone proof disclosures (Milestone 1 open by default for instant clarity)
  const [expandedMilestones, setExpandedMilestones] = useState<Record<string, boolean>>(() => ({
    [dataset.milestones[0]?.id ?? "ms-1"]: true,
  }))

  const simInputId = `${uid}-sim-input`
  const simCapHintId = `${uid}-sim-cap`
  const simPresetGroupId = `${uid}-sim-presets`
  const searchInputId = `${uid}-stmt-search`
  const filterGroupId = `${uid}-stmt-filters`

  function jumpToStatement(filter: DemoStatementFilter, query = "") {
    setStatementFilter(filter)
    setSearchQuery(query)
    setActiveTab("statement")
  }

  function toggleMilestoneProof(milestoneId: string) {
    setExpandedMilestones((prev) => ({ ...prev, [milestoneId]: !prev[milestoneId] }))
  }

  const { overview, bankAccount, fulfilledSponsorMatch, milestones, dossier } = dataset
  const hasActiveStatementFilter = statementFilter !== "all" || searchQuery.trim().length > 0

  return (
    <div data-demo-showcase className="min-w-0">
      <ClientTabs value={activeTab} onValueChange={(next) => setActiveTab(next as DemoTabValue)}>
        <ClientTabsList aria-label="Các phần trải nghiệm minh bạch">
          <ClientTabsTrigger value="overview">Tổng quan &amp; Đối ứng 1:1</ClientTabsTrigger>
          <ClientTabsTrigger value="statement">Sao kê đối soát tức thì</ClientTabsTrigger>
          <ClientTabsTrigger value="disbursements">Giải ngân &amp; Chứng từ</ClientTabsTrigger>
          <ClientTabsTrigger value="dossier">Hồ sơ Nghị định 93/2021</ClientTabsTrigger>
        </ClientTabsList>

        {/* TAB 1: Overview & CSR 1:1 Simulator + Illustrative VietQR */}
        <ClientTabsContent value="overview">
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left column (7/12): CSR 1:1 Impact Simulator */}
            <Card className="min-w-0 lg:col-span-7" data-demo-tab-overview-simulator>
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="brand" icon={<SparkIcon width={14} height={14} />}>
                    Tài trợ đối ứng 1:1 · Mô phỏng
                  </Badge>
                  <Badge tone="neutral">Không giữ tiền trung gian</Badge>
                </div>
                <CardTitle as="h3">Mô phỏng tác động đối ứng 1:1 trực tiếp</CardTitle>
                <CardDescription className="max-w-[68ch]">
                  Chọn một mức đóng góp hoặc nhập số tiền bất kỳ để xem doanh nghiệp cam kết đối ứng {ratioLabel} theo
                  đúng cơ chế hạn mức trên Give.vn.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-6">
                {/* Verified Round 1 statement highlight */}
                <div className="rounded-md bg-primary-soft p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-primary">Đợt 1 đã hoàn tất &amp; đối soát sao kê</p>
                    <Badge tone="brand" icon={<CheckBadgeIcon width={14} height={14} />}>
                      Đã đối soát
                    </Badge>
                  </div>
                  <p className="mt-2 text-sm text-fg">
                    <strong className="font-semibold">{fulfilledSponsorMatch.sponsor_name}</strong> đã chuyển khoản trực
                    tiếp{" "}
                    <strong className="font-semibold tabular-nums">
                      {formatVnd(fulfilledSponsorMatch.verified_amount_vnd ?? 0)}
                    </strong>{" "}
                    vào tài khoản chiến dịch ngày {formatDate(fulfilledSponsorMatch.settlement_booked_at)} (tách bạch
                    khỏi {formatVnd(overview.communityRaisedVnd)} cộng đồng quyên góp).
                  </p>
                  <div className="mt-2">
                    <button
                      type="button"
                      className="inline-flex min-h-11 cursor-pointer items-center text-sm link"
                      onClick={() => jumpToStatement("sponsor_match")}
                    >
                      Xem bút toán GV-DEMO-008 trên sao kê →
                    </button>
                  </div>
                </div>

                <Separator />

                {/* Interactive Round 2 simulator controls */}
                <div className="space-y-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p id={simPresetGroupId} className="text-sm font-semibold text-fg">
                      Thử quyên góp kích hoạt đối ứng {ratioLabel} (Đợt 2 mô phỏng)
                    </p>
                    <p id={simCapHintId} className="text-sm text-muted tabular-nums">
                      Hạn mức còn lại:{" "}
                      <strong className="font-semibold text-fg">{formatVnd(simMatch.remaining_cap_vnd)}</strong>
                    </p>
                  </div>

                  <div role="group" aria-labelledby={simPresetGroupId} className="flex flex-wrap gap-2">
                    {DEMO_SIMULATOR_PRESETS.map((preset) => {
                      const active = donationVnd === preset
                      return (
                        <button
                          key={preset}
                          type="button"
                          aria-pressed={active}
                          data-demo-sim-preset={preset}
                          onClick={() => setSimInputText(formatInputDigits(preset))}
                          className={cn(
                            "min-h-11 cursor-pointer rounded px-3 py-2 text-sm font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                            active ? "bg-primary-soft text-primary" : "bg-surface text-fg hover:bg-border"
                          )}
                        >
                          {formatVnd(preset)}
                        </button>
                      )
                    })}
                  </div>

                  <div>
                    <label htmlFor={simInputId} className="label">
                      Hoặc nhập số tiền dự kiến quyên góp (VND)
                    </label>
                    <div className="relative max-w-xs">
                      <Input
                        id={simInputId}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        aria-describedby={simCapHintId}
                        value={simInputText}
                        onChange={(event) => {
                          const raw = event.target.value
                          if (raw.trim() === "") {
                            setSimInputText("")
                            return
                          }
                          const parsed = parseVndInput(raw)
                          setSimInputText(parsed > 0 ? formatInputDigits(parsed) : "")
                        }}
                        placeholder="Ví dụ: 200.000"
                        className="pr-10 tabular-nums"
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted"
                      >
                        ₫
                      </span>
                    </div>
                  </div>

                  {/* Screen-reader polite announcement */}
                  <div className="sr-only" aria-live="polite" aria-atomic="true" data-demo-sim-live>
                    Bạn quyên góp {formatVnd(simPreview.donationVnd)}, doanh nghiệp cam kết đối ứng{" "}
                    {formatVnd(simPreview.sponsorMatchVnd)}, tổng tác động dự kiến{" "}
                    {formatVnd(simPreview.totalImpactVnd)}
                    {simPreview.cappedByRemaining
                      ? `, chạm hạn mức còn lại ${formatVnd(simMatch.remaining_cap_vnd)}.`
                      : "."}
                  </div>

                  <dl className="grid gap-3 sm:grid-cols-3">
                    <div className="min-w-0 rounded-md bg-surface p-4">
                      <dt className="text-sm font-medium text-muted">Bạn quyên góp</dt>
                      <dd data-demo-sim-donation className="mt-1 text-lg font-bold text-fg tabular-nums">
                        {formatVnd(simPreview.donationVnd)}
                      </dd>
                    </div>
                    <div className="min-w-0 rounded-md bg-surface p-4">
                      <dt className="text-sm font-medium text-muted">Doanh nghiệp đối ứng {ratioLabel}</dt>
                      <dd data-demo-sim-match className="mt-1 text-lg font-bold text-primary tabular-nums">
                        +{formatVnd(simPreview.sponsorMatchVnd)}
                      </dd>
                    </div>
                    <div className="min-w-0 rounded-md bg-primary-soft p-4">
                      <dt className="text-sm font-medium text-primary">Tổng tác động dự kiến</dt>
                      <dd data-demo-sim-total className="mt-1 text-lg font-bold text-primary tabular-nums">
                        {formatVnd(simPreview.totalImpactVnd)}
                      </dd>
                    </div>
                  </dl>

                  {simPreview.cappedByRemaining && (
                    <p data-demo-sim-capped className="rounded-md bg-warning-soft p-3 text-sm text-fg tabular-nums">
                      <strong className="font-semibold text-warning">Chạm hạn mức còn lại:</strong> Đợt 2 mô phỏng chỉ
                      còn <strong className="font-semibold">{formatVnd(simMatch.remaining_cap_vnd)}</strong> hạn mức đối
                      ứng, nên phần doanh nghiệp đối ứng được giới hạn tối đa ở{" "}
                      <strong className="font-semibold">{formatVnd(simPreview.sponsorMatchVnd)}</strong>.
                    </p>
                  )}
                </div>

                <div
                  role="note"
                  data-demo-zero-custody
                  className="flex items-start gap-3 rounded-md bg-surface p-4 text-sm text-muted"
                >
                  <ShieldIcon width={16} height={16} className="mt-1 shrink-0 text-primary" />
                  <p className="text-fg">{DEMO_ZERO_CUSTODY_NOTE}</p>
                </div>
              </CardContent>
            </Card>

            {/* Right column (5/12): Illustrative Direct-to-Bank VietQR Card */}
            <Card className="min-w-0 lg:col-span-5" data-demo-tab-overview-qr>
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="warning" icon={<QrCodeIcon width={14} height={14} />}>
                    Minh họa · Không chuyển tiền
                  </Badge>
                </div>
                <CardTitle as="h3">Chuyển thẳng vào tài khoản chiến dịch (VietQR)</CardTitle>
                <CardDescription>
                  Mỗi lượt ủng hộ tạo một mã riêng để sao kê ngân hàng tự động khớp giao dịch mà không qua trung gian
                  giữ tiền.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                <IllustrativeNonScannableQr stampText={bankAccount.qrStampText} />

                <Separator />

                <dl className="space-y-3 text-sm">
                  <div className="min-w-0">
                    <dt className="text-muted">Ngân hàng tiếp nhận (giả lập)</dt>
                    <dd className="mt-1 font-semibold text-fg">{bankAccount.bankName}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-muted">Số tài khoản riêng của chiến dịch (giả lập)</dt>
                    <dd className="mt-1 font-semibold text-fg tabular-nums">{bankAccount.accountNumber}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-muted">Chủ tài khoản</dt>
                    <dd className="mt-1 font-semibold text-warning">{bankAccount.accountHolder}</dd>
                  </div>
                  <div className="min-w-0 rounded-md bg-surface p-3">
                    <dt className="text-muted">Nội dung chuyển khoản tự động khớp mã</dt>
                    <dd className="mt-1">
                      <RefCode size="lg">{bankAccount.sampleTransferMemo}</RefCode>
                    </dd>
                    <p className="mt-1 text-sm text-muted">
                      Khi giao dịch có mã <RefCode size="inline">{bankAccount.sampleTransferMemo}</RefCode> về tài khoản
                      chiến dịch, Give.vn ghi nhận tức thì vào sao kê công khai.
                    </p>
                  </div>
                </dl>
              </CardContent>
            </Card>
          </div>
        </ClientTabsContent>

        {/* TAB 2: Instant Bank-Statement Reconciliation Filter */}
        <ClientTabsContent value="statement">
          <div className="space-y-6" data-demo-tab-statement>
            <div className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-h3 text-fg">Sao kê đối soát tức thì (12 giao dịch minh họa)</h3>
                <p className="text-sm text-muted tabular-nums">
                  Cập nhật mẫu: {formatDateTime(overview.lastStatementAt)}
                </p>
              </div>

              <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                <div className="min-w-0">
                  <p id={filterGroupId} className="label">
                    Lọc theo loại giao dịch
                  </p>
                  <div role="group" aria-labelledby={filterGroupId} className="flex flex-wrap gap-2">
                    {DEMO_STATEMENT_FILTERS.map((item) => {
                      const active = statementFilter === item.value
                      return (
                        <button
                          key={item.value}
                          type="button"
                          aria-pressed={active}
                          data-demo-stmt-filter={item.value}
                          onClick={() => setStatementFilter(item.value)}
                          className={cn(
                            "min-h-11 cursor-pointer rounded px-3 py-2 text-sm font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                            active ? "bg-primary-soft text-primary" : "bg-surface text-fg hover:bg-border"
                          )}
                        >
                          {item.label} ({filterCounts[item.value]})
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="w-full min-w-0 lg:max-w-sm">
                  <label htmlFor={searchInputId} className="label">
                    Tìm theo mã GV-DEMO, tên hoặc nội dung
                  </label>
                  <div className="relative">
                    <SearchIcon
                      width={16}
                      height={16}
                      className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
                    />
                    <Input
                      id={searchInputId}
                      type="search"
                      value={searchQuery}
                      onChange={(event) => setSearchQuery(event.target.value)}
                      placeholder="Thử gõ: doi ung, khanh linh, GV-DEMO-009..."
                      className="pl-9"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted tabular-nums">
                <p data-demo-stmt-count>
                  Đang hiển thị <strong className="font-semibold text-fg">{filteredRows.length}</strong> /{" "}
                  {dataset.statementRows.length} giao dịch minh họa
                </p>
                {hasActiveStatementFilter && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="min-h-11"
                    onClick={() => {
                      setStatementFilter("all")
                      setSearchQuery("")
                    }}
                  >
                    Đặt lại bộ lọc
                  </Button>
                )}
              </div>

              <div className="sr-only" aria-live="polite" aria-atomic="true" data-demo-stmt-live>
                Tìm thấy {filteredRows.length} trên {dataset.statementRows.length} giao dịch sao kê minh họa.
              </div>
            </div>

            <Card className="p-0 sm:p-0">
              {filteredRows.length === 0 ? (
                <div className="flex flex-col items-center px-4 py-12 text-center">
                  <LedgerIcon width={40} height={40} className="text-muted" />
                  <h4 className="mt-4 text-h3 text-fg">Không tìm thấy giao dịch phù hợp</h4>
                  <p className="mt-2 max-w-[46ch] text-sm text-muted">
                    Thử xóa từ khóa tìm kiếm hoặc chuyển về chế độ xem tất cả 12 giao dịch sao kê minh họa.
                  </p>
                  <Button
                    variant="secondary"
                    size="md"
                    className="mt-4"
                    onClick={() => {
                      setStatementFilter("all")
                      setSearchQuery("")
                    }}
                  >
                    Xem tất cả giao dịch
                  </Button>
                </div>
              ) : (
                <Table regionLabel="Bảng sao kê đối soát minh họa chiến dịch Nước sạch Vùng cao Bản Mây">
                  <TableCaption className="sr-only">
                    Sao kê đối soát minh họa gồm tiền vào cộng đồng, tài trợ đối ứng 1:1, giải ngân và giao dịch cần đối
                    soát
                  </TableCaption>
                  <TableHeader>
                    <TableRow className="hover:bg-surface">
                      <TableHead scope="col" className="whitespace-nowrap">
                        Thời gian &amp; Mã
                      </TableHead>
                      <TableHead scope="col" className="whitespace-nowrap">
                        Phân loại &amp; Trạng thái
                      </TableHead>
                      <TableHead scope="col">Nội dung sao kê &amp; Giải trình</TableHead>
                      <TableHead scope="col" numeric className="whitespace-nowrap">
                        Số tiền (VND)
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredRows.map((row) => {
                      const cat = categoryMeta(row.category)
                      const status = reconciliationMeta(row)
                      const isInbound = row.direction === "in"

                      return (
                        <TableRow key={row.id} data-demo-stmt-row={row.refCode}>
                          <TableCell className="whitespace-nowrap">
                            <div className="flex flex-col gap-1">
                              <RefCode size="inline">{row.refCode}</RefCode>
                              <span className="text-sm text-muted tabular-nums">{formatDateTime(row.bookedAt)}</span>
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <div className="flex flex-col items-start gap-1.5">
                              <Badge tone={cat.tone}>{cat.label}</Badge>
                              <Badge tone={status.tone}>{status.label}</Badge>
                            </div>
                          </TableCell>
                          <TableCell className="min-w-[16rem] break-words">
                            <p className="font-semibold text-fg">{row.counterpartyLabel}</p>
                            <p className="mt-1 text-sm text-muted">{row.memo}</p>
                            <p className="mt-1 text-sm text-fg">
                              {row.auditNote}
                              {row.voucherCode ? ` · Chứng từ: ${row.voucherCode}` : ""}
                            </p>
                          </TableCell>
                          <TableCell
                            numeric
                            className={cn("font-bold whitespace-nowrap", isInbound ? "text-primary" : "text-fg")}
                          >
                            {isInbound ? "+" : "−"}
                            {formatVnd(row.amountVnd)}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              )}
            </Card>
          </div>
        </ClientTabsContent>

        {/* TAB 3: Milestone-Linked Disbursements & Proofs */}
        <ClientTabsContent value="disbursements">
          <div className="space-y-6" data-demo-tab-disbursements>
            <dl className="grid gap-4 sm:grid-cols-3">
              <div className="min-w-0 rounded-md bg-surface p-4">
                <dt className="text-sm font-medium text-muted">Đã giải ngân theo mốc</dt>
                <dd className="mt-1 text-h3 font-bold text-fg tabular-nums">
                  {formatVnd(overview.disbursedVnd)}{" "}
                  <span className="text-sm font-normal text-muted">(70% tổng nguồn lực)</span>
                </dd>
              </div>
              <div className="min-w-0 rounded-md bg-surface p-4">
                <dt className="text-sm font-medium text-muted">Tồn quỹ minh bạch còn lại</dt>
                <dd className="mt-1 text-h3 font-bold text-primary tabular-nums">
                  {formatVnd(overview.remainingVnd)}{" "}
                  <span className="text-sm font-normal text-muted">(30% cho giai đoạn cuối)</span>
                </dd>
              </div>
              <div className="min-w-0 rounded-md bg-surface p-4">
                <dt className="text-sm font-medium text-muted">Chứng từ giải trình công khai</dt>
                <dd className="mt-1 text-h3 font-bold text-fg tabular-nums">
                  {overview.evidenceDocumentCount} tài liệu{" "}
                  <span className="text-sm font-normal text-muted">· 0 khoản chi chưa giải trình</span>
                </dd>
              </div>
            </dl>

            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="brand">3 mốc công trình</Badge>
                  <Badge tone="warning">Chứng từ minh họa</Badge>
                </div>
                <CardTitle as="h3">Phân bổ giải ngân theo mốc &amp; chứng từ hóa đơn</CardTitle>
                <CardDescription className="max-w-[68ch]">
                  Mỗi khoản tiền ra trên sao kê đều gắn trực tiếp vào một mốc mục tiêu cụ thể kèm mã chứng từ, nhà cung
                  cấp và tóm tắt hóa đơn/biên bản nghiệm thu.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-6">
                <ol className="space-y-6">
                  {milestones.map((ms, index) => {
                    const isOpen = Boolean(expandedMilestones[ms.id])
                    const panelId = `${uid}-proof-${ms.id}`

                    return (
                      <li key={ms.id} data-demo-milestone={ms.id} className="min-w-0">
                        {index > 0 && <Separator className="mb-6" />}

                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge tone="brand">{ms.statusLabel}</Badge>
                              <span className="text-sm text-muted tabular-nums">
                                Chiếm {ms.shareOfDisbursedPercent}% tổng giải ngân
                              </span>
                            </div>
                            <h4 className="mt-2 text-base font-semibold text-fg">{ms.title}</h4>
                            <p className="mt-1 max-w-[68ch] text-sm text-muted">{ms.summary}</p>
                          </div>

                          <div className="text-left sm:text-right">
                            <p className="text-lg font-bold text-fg tabular-nums">{formatVnd(ms.disbursedVnd)}</p>
                            <p className="text-sm text-muted tabular-nums">
                              / dự toán {formatVnd(ms.budgetVnd)} ({ms.progressPercent}%)
                            </p>
                          </div>
                        </div>

                        <Progress
                          value={ms.progressPercent}
                          max={100}
                          size="md"
                          tone="primary"
                          aria-label={`Tiến độ giải ngân ${ms.title}: ${ms.progressPercent}%`}
                          className="mt-3"
                        />

                        <div className="mt-3 flex flex-wrap items-center gap-4">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            aria-controls={panelId}
                            data-demo-proof-toggle={ms.id}
                            onClick={() => toggleMilestoneProof(ms.id)}
                            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded bg-surface px-3 py-2 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-border motion-reduce:transition-none"
                          >
                            <span>{isOpen ? "Thu gọn chứng từ minh họa" : "Xem chứng từ minh họa"}</span>
                            <ChevronDownIcon
                              width={16}
                              height={16}
                              className={cn(
                                "transition-opacity duration-150 motion-reduce:transition-none",
                                isOpen ? "rotate-180" : ""
                              )}
                            />
                          </button>

                          <Button
                            variant="ghost"
                            size="sm"
                            className="min-h-11 text-primary"
                            onClick={() => jumpToStatement("disbursement", ms.proof.statementRefCode)}
                          >
                            Đối chiếu bút toán {ms.proof.statementRefCode} →
                          </Button>
                        </div>

                        {isOpen && (
                          <div
                            id={panelId}
                            data-demo-proof-panel={ms.id}
                            className="mt-3 rounded-md bg-surface p-4 text-sm"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge tone="warning">Chứng từ minh họa</Badge>
                                <span className="font-semibold text-fg tabular-nums">
                                  Mã chứng từ: {ms.proof.voucherCode}
                                </span>
                              </div>
                              <span className="text-muted tabular-nums">
                                Ngày ghi sổ: {formatDate(ms.proof.issuedAt)}
                              </span>
                            </div>

                            <dl className="mt-3 grid gap-3 sm:grid-cols-3">
                              <div className="min-w-0">
                                <dt className="text-muted">Đơn vị thụ hưởng / cung cấp</dt>
                                <dd className="mt-1 font-medium text-fg">{ms.proof.vendorName}</dd>
                              </div>
                              <div className="min-w-0">
                                <dt className="text-muted">Số tiền khớp sao kê</dt>
                                <dd className="mt-1 font-semibold text-fg tabular-nums">
                                  {formatVnd(ms.proof.amountVnd)}
                                </dd>
                              </div>
                              <div className="min-w-0">
                                <dt className="text-muted">Bút toán liên kết</dt>
                                <dd className="mt-1">
                                  <RefCode size="inline">{ms.proof.statementRefCode}</RefCode>
                                </dd>
                              </div>
                            </dl>

                            <p className="mt-3 text-fg">{ms.proof.summary}</p>
                            <p className="mt-1 text-muted">{ms.proof.evidenceLabel}</p>
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ol>
              </CardContent>
            </Card>
          </div>
        </ClientTabsContent>

        {/* TAB 4: Decree 93/2021 Executive Closing Dossier */}
        <ClientTabsContent value="dossier">
          <Card data-demo-tab-dossier className="space-y-6">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="brand" icon={<BankIcon width={14} height={14} />}>
                    {dossier.decreeReference}
                  </Badge>
                  <Badge tone="warning">Bản xem trước minh họa</Badge>
                </div>
                <span className="text-sm text-muted tabular-nums">Mã hồ sơ mẫu: {dossier.dossierCode}</span>
              </div>
              <CardTitle as="h3">Hồ sơ Công khai Minh bạch &amp; Quyết toán (Nghị định 93/2021)</CardTitle>
              <CardDescription className="max-w-[68ch]">
                Bố cục chuẩn A4 tổng hợp tự động từ sổ cái sao kê ngân hàng, tài trợ đối ứng doanh nghiệp 1:1 và chứng
                từ giải ngân để công bố công khai hoặc lưu trữ kiểm toán.
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-6">
              {/* Section 1: Campaign & Dedicated Account */}
              <section aria-labelledby={`${uid}-dossier-s1`} className="space-y-3">
                <h4 id={`${uid}-dossier-s1`} className="text-base font-semibold text-fg">
                  1. Thông tin chiến dịch &amp; tài khoản tiếp nhận riêng biệt
                </h4>
                <dl className="grid gap-4 rounded-md bg-surface p-4 text-sm sm:grid-cols-2">
                  <div className="min-w-0">
                    <dt className="text-muted">Tên chiến dịch (mẫu)</dt>
                    <dd className="mt-1 font-semibold text-fg">{overview.shortTitle}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-muted">Đơn vị vận động</dt>
                    <dd className="mt-1 font-semibold text-fg">
                      {overview.organizerName} · {overview.organizerKindLabel}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-muted">Thời gian &amp; địa bàn</dt>
                    <dd className="mt-1 font-medium text-fg tabular-nums">
                      {overview.periodLabel} · {overview.locationLabel}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-muted">Tài khoản tiếp nhận riêng biệt (giả lập)</dt>
                    <dd className="mt-1 font-semibold text-fg tabular-nums">
                      {bankAccount.accountNumber} · {bankAccount.bankName}
                    </dd>
                  </div>
                </dl>
                <p className="max-w-[68ch] text-sm text-muted">{dossier.campaignScope}</p>
                <p className="max-w-[68ch] text-sm text-muted">{dossier.receivingAccountNote}</p>
              </section>

              <Separator />

              {/* Section 2: Reconciled Income & Expenditure Summary */}
              <section aria-labelledby={`${uid}-dossier-s2`} className="space-y-4">
                <h4 id={`${uid}-dossier-s2`} className="text-base font-semibold text-fg">
                  2. Tổng hợp thu – chi đối soát trên sao kê
                </h4>

                <Table regionLabel="Bảng tổng hợp thu chi đối soát theo Nghị định 93 minh họa">
                  <TableCaption className="sr-only">
                    Bảng tổng hợp nguồn thu cộng đồng, tài trợ đối ứng 1:1, giải ngân và tồn quỹ minh họa
                  </TableCaption>
                  <TableHeader>
                    <TableRow className="hover:bg-surface">
                      <TableHead scope="col">Khoản mục sổ cái</TableHead>
                      <TableHead scope="col">Ghi chú đối soát</TableHead>
                      <TableHead scope="col" numeric className="whitespace-nowrap">
                        Số tiền (VND)
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow>
                      <TableCell className="font-medium text-fg">Thu từ cộng đồng (khớp mã GV-DEMO)</TableCell>
                      <TableCell className="text-muted">7 giao dịch khớp tự động qua VietQR</TableCell>
                      <TableCell numeric className="font-semibold text-fg">
                        {formatVnd(overview.communityMatchedVnd)}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className="font-medium text-fg">Thu từ cộng đồng (thiếu mã — cần đối soát)</TableCell>
                      <TableCell className="text-muted">1 giao dịch công khai chờ xác nhận (GV-DEMO-012)</TableCell>
                      <TableCell numeric className="font-semibold text-fg">
                        {formatVnd(overview.communityUnmatchedVnd)}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className="font-medium text-fg">
                        Tài trợ đối ứng doanh nghiệp 1:1 (thực nhận)
                      </TableCell>
                      <TableCell className="text-muted">
                        1 giao dịch chuyển thẳng tài khoản chiến dịch (GV-DEMO-008)
                      </TableCell>
                      <TableCell numeric className="font-semibold text-primary">
                        {formatVnd(overview.sponsorMatchedVnd)}
                      </TableCell>
                    </TableRow>
                    <TableRow className="bg-surface hover:bg-surface">
                      <TableCell className="font-bold text-fg">Tổng nguồn lực thực nhận vào tài khoản</TableCell>
                      <TableCell className="text-muted">Đạt 100% mục tiêu {formatVnd(overview.goalVnd)}</TableCell>
                      <TableCell numeric className="font-bold text-fg">
                        {formatVnd(overview.totalResourcesVnd)}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className="font-medium text-fg">Tổng đã giải ngân có chứng từ</TableCell>
                      <TableCell className="text-muted">
                        3 đợt chi theo mốc · {overview.evidenceDocumentCount} tài liệu chứng từ · 0 chưa giải trình
                      </TableCell>
                      <TableCell numeric className="font-semibold text-fg">
                        −{formatVnd(overview.disbursedVnd)}
                      </TableCell>
                    </TableRow>
                    <TableRow className="bg-primary-soft hover:bg-primary-soft">
                      <TableCell className="font-bold text-primary">Số dư tồn quỹ minh bạch còn lại</TableCell>
                      <TableCell className="text-fg">Lưu tại tài khoản tiếp nhận riêng của chiến dịch</TableCell>
                      <TableCell numeric className="font-bold text-primary">
                        {formatVnd(overview.remainingVnd)}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>

                {/* Section 2.1: Corporate Sponsor Match Disclosure */}
                <div className="rounded-md bg-primary-soft p-4">
                  <h4 className="text-base font-semibold text-primary">{dossier.sponsorSectionTitle}</h4>
                  <p className="mt-2 max-w-[68ch] text-sm text-fg">{dossier.sponsorSectionSummary}</p>
                </div>
              </section>

              <Separator />

              {/* Section 3: Disbursement Proof Index & Zero-Custody Notice */}
              <section aria-labelledby={`${uid}-dossier-s3`} className="space-y-4">
                <h4 id={`${uid}-dossier-s3`} className="text-base font-semibold text-fg">
                  3. Danh mục chứng từ giải ngân &amp; công bố không giữ hộ tiền
                </h4>

                <ul className="space-y-3">
                  {milestones.map((ms) => (
                    <li
                      key={ms.id}
                      className="flex flex-wrap items-baseline justify-between gap-2 rounded-md bg-surface p-3 text-sm"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-fg">{ms.proof.voucherCode}</span>
                        <span className="text-muted">
                          {" "}
                          · {ms.title} ({ms.proof.statementRefCode}, ngày {formatDate(ms.proof.issuedAt)})
                        </span>
                      </div>
                      <span className="font-semibold text-fg tabular-nums">{formatVnd(ms.disbursedVnd)}</span>
                    </li>
                  ))}
                </ul>

                <p className="max-w-[68ch] text-sm text-muted">{dossier.remainingBalancePlan}</p>

                <div role="note" className="rounded-md bg-surface p-4 text-sm text-fg">
                  <p className="font-semibold text-fg">Công bố pháp lý &amp; nguyên tắc không giữ tiền</p>
                  <p className="mt-1 max-w-[68ch] text-muted">{dossier.legalDisclaimer}</p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 print:hidden">
                  <Button variant="secondary" size="md" onClick={() => window.print()}>
                    <PrinterIcon width={20} height={20} />
                    <span>In / Lưu bản xem trước PDF</span>
                  </Button>
                  <p className="text-sm text-muted">
                    Chiến dịch thật trên Give.vn xuất tự động bản in A4 &amp; tệp CSV sao kê trực tiếp từ dữ liệu ngân
                    hàng.
                  </p>
                </div>
              </section>
            </CardContent>
          </Card>
        </ClientTabsContent>
      </ClientTabs>
    </div>
  )
}
