"use client"

import Link from "next/link"
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react"

import { CampaignDisclosure } from "@/components/campaign/CampaignDisclosure"
import { ProductionTimelineCard } from "@/components/campaign/ProductionTimelineCard"
import { TransparentProductionTrustBlock } from "@/components/campaign/TransparentProductionTrustBlock"
import { DemoCommentsPanel } from "@/components/demo/DemoCommentsPanel"
import {
  DEMO_OPEN_SIMULATOR_EVENT,
  DEMO_SIM_ROWS_EVENT,
  DEMO_SWITCH_TAB_EVENT,
  dispatchDemoSimRows,
  type DemoSwitchTabDetail,
  type DemoTabValue,
} from "@/components/demo/demo-events"
import { DemoFaqPanel } from "@/components/demo/DemoFaqPanel"
import { DemoStoryPanel } from "@/components/demo/DemoStoryPanel"
import { DemoUpdatesPanel } from "@/components/demo/DemoUpdatesPanel"
import { ProgressBar } from "@/components/ProgressBar"
import { StretchGoalProgressCard } from "@/components/StretchGoalProgressCard"
import { Badge, type BadgeTone } from "@/components/ui/Badge"
import { Button, ButtonLink } from "@/components/ui/Button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card"
import { ClientTabs, ClientTabsContent, ClientTabsList, ClientTabsTrigger } from "@/components/ui/ClientTabs"
import {
  BankIcon,
  CheckBadgeIcon,
  ChevronDownIcon,
  ClockIcon,
  CodeIcon,
  LedgerIcon,
  PrinterIcon,
  QrCodeIcon,
  SearchIcon,
  ShieldIcon,
  SparkIcon,
} from "@/components/ui/icons"
import { InfoTip } from "@/components/ui/InfoTip"
import { Input } from "@/components/ui/Input"
import { Progress } from "@/components/ui/Progress"
import { RefCode } from "@/components/ui/RefCode"
import { ScrollRow } from "@/components/ui/ScrollRow"
import { Separator } from "@/components/ui/Separator"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/Table"
import { buildVerificationQrSvgData } from "@/lib/decree-93-report"
import {
  countStatementRowsByFilter,
  createInitialDemoSimulationState,
  DEMO_MAX_SIMULATED_STEPS,
  DEMO_SAMPLE_BADGE,
  DEMO_STATEMENT_FILTERS,
  DEMO_ZERO_CUSTODY_NOTE,
  demoCampaignHref,
  filterDemoStatementRows,
  simulateDemoContribution,
  type DemoCampaignDataset,
  type DemoSimulationState,
  type DemoStatementFilter,
  type DemoStatementRow,
} from "@/lib/demo-campaign-shared"
import { formatDate, formatDateTime, formatVnd, progressPercent } from "@/lib/format"
import { computeSponsorMatchPreview, formatSponsorMatchRatio } from "@/lib/sponsor-matching"
import { SAFE_MODE_TINGEE_SUMMARY, type PublicTingeeRealtimeSummary } from "@/lib/tingee-public-copy"
import { cn } from "@/lib/utils"

export const DEMO_SIMULATOR_PRESETS = [100_000, 200_000, 500_000, 1_000_000] as const

export { DEMO_OPEN_SIMULATOR_EVENT, DEMO_SIM_ROWS_EVENT, DEMO_SWITCH_TAB_EVENT }

type ActiveDemoTab = "story" | "simulator" | "statement" | "dossier"
type StorySubDisclosure = "updates" | "faqs" | "comments"

function normalizeDemoTab(tab: DemoTabValue): { tab: ActiveDemoTab; storyDisclosure?: StorySubDisclosure } {
  switch (tab) {
    case "story":
      return { tab: "story" }
    case "updates":
      return { tab: "story", storyDisclosure: "updates" }
    case "faqs":
      return { tab: "story", storyDisclosure: "faqs" }
    case "comments":
      return { tab: "story", storyDisclosure: "comments" }
    case "simulator":
      return { tab: "simulator" }
    case "statement":
    case "disbursements":
      return { tab: "statement" }
    case "dossier":
      return { tab: "dossier" }
  }
}

const VALID_DEMO_TABS = new Set<DemoTabValue>([
  "story",
  "simulator",
  "updates",
  "faqs",
  "comments",
  "statement",
  "disbursements",
  "dossier",
])

function resolveTabFromHash(hash: string): DemoTabValue | null {
  switch (hash) {
    case "#mo-phong-ung-ho":
      return "simulator"
    case "#cap-nhat":
      return "updates"
    case "#hoi-dap":
      return "faqs"
    case "#binh-luan":
      return "comments"
    case "#sao-ke":
      return "statement"
    case "#giai-ngan":
      return "disbursements"
    case "#ho-so-nd93":
      return "dossier"
    case "#cau-chuyen":
      return "story"
    default:
      return null
  }
}

const FOCUS_RING_PILL = [
  "outline-none focus:outline-none",
  "focus-visible:outline-solid",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
] as const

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

function rowSublineMeta(row: DemoStatementRow): { badge?: { label: string; tone: BadgeTone }; plainLabel?: string } {
  if (row.isSimulated) {
    return { badge: { label: "Mô phỏng", tone: "warning" } }
  }
  if (row.reconciliationStatus === "needs_review") {
    return { badge: { label: "Chờ xác nhận", tone: "warning" } }
  }
  if (row.category === "sponsor_match") {
    return { badge: { label: "Doanh nghiệp tặng thêm", tone: "brand" } }
  }
  if (row.voucherCode) {
    return { badge: { label: `Hóa đơn ${row.voucherCode}`, tone: "neutral" } }
  }
  return { plainLabel: row.category === "disbursement" ? "Đã chi" : "Tiền ủng hộ" }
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
          Hình minh họa không thể quét — chỉ xem luồng chuyển thẳng vào tài khoản dự án.
        </span>
      </figcaption>
    </figure>
  )
}

function PrintSafeDetails({
  summary,
  summaryClassName,
  dataAttr,
  children,
}: {
  summary: string
  summaryClassName?: string
  dataAttr: string
  children: ReactNode
}) {
  const detailsRef = useRef<HTMLDetailsElement>(null)
  const wasClosedBeforePrintRef = useRef(false)

  useEffect(() => {
    const details = detailsRef.current
    if (!details) return

    const onBeforePrint = () => {
      if (!details.open) {
        wasClosedBeforePrintRef.current = true
        details.open = true
      }
    }
    const onAfterPrint = () => {
      if (wasClosedBeforePrintRef.current) {
        wasClosedBeforePrintRef.current = false
        details.open = false
      }
    }

    window.addEventListener("beforeprint", onBeforePrint)
    window.addEventListener("afterprint", onAfterPrint)
    return () => {
      window.removeEventListener("beforeprint", onBeforePrint)
      window.removeEventListener("afterprint", onAfterPrint)
    }
  }, [])

  return (
    <details
      ref={detailsRef}
      data-demo-dossier-details={dataAttr}
      className={cn(
        "rounded-md bg-surface px-4 py-3 text-sm",
        "print:[&::details-content]:block print:[&::details-content]:opacity-100 print:[&::details-content]:[block-size:auto] print:[&::details-content]:[content-visibility:visible]"
      )}
    >
      <summary
        className={cn(
          "flex cursor-pointer list-none items-center font-medium [&::-webkit-details-marker]:hidden",
          FOCUS_RING_PILL,
          summaryClassName
        )}
      >
        {summary}
      </summary>
      <div className="mt-2 space-y-2 text-muted">{children}</div>
    </details>
  )
}

export interface DemoShowcaseProps {
  dataset: DemoCampaignDataset
  realtimeSummary?: PublicTingeeRealtimeSummary
}

/**
 * Interactive Kickstarter + GoFundMe campaign showcase for `/trai-nghiem/[slug]`
 * (DOS/Give#520, #536, #912 & #984).
 *
 * Defaults to the editorial `Câu chuyện` (Story + Sticky TOC) tab so each of
 * the 6 sample projects opens with distinct, rich domain content while keeping
 * the 60-second transparency simulator, VietQR preview, updates, FAQs,
 * community comments, reconciled statement, milestone proofs, and Decree 93
 * dossier one click away.
 */
export function DemoShowcase({ dataset, realtimeSummary = SAFE_MODE_TINGEE_SUMMARY }: DemoShowcaseProps) {
  const uid = useId()
  const [activeTab, setActiveTab] = useState<ActiveDemoTab>("story")
  const [disclosureSignals, setDisclosureSignals] = useState<Record<StorySubDisclosure, number>>({
    updates: 0,
    faqs: 0,
    comments: 0,
  })
  const statementSectionRef = useRef<HTMLDivElement>(null)

  // 100% client-only in-memory simulation state (zero network calls, synthetic GV-DEMO-9xx only)
  const [simState, setSimState] = useState<DemoSimulationState>(() => createInitialDemoSimulationState(dataset))
  const [simResetAnnounced, setSimResetAnnounced] = useState(false)
  const simRunButtonRef = useRef<HTMLButtonElement>(null)
  const stmtAllFilterRef = useRef<HTMLButtonElement>(null)

  const activeSimState = useMemo(
    () => (simState.baseDataset === dataset ? simState : createInitialDemoSimulationState(dataset)),
    [simState, dataset]
  )
  const { overview, simulatorMatch, statementRows, entries: simEntries } = activeSimState
  const {
    bankAccount,
    fulfilledSponsorMatch,
    rewardTiers,
    milestones,
    dossier,
    storySections,
    updates,
    faqs,
    comments,
  } = dataset
  const isBack = overview.type === "back"
  const latestSimEntry = simEntries[0] ?? null
  const hasSimulated = simEntries.length > 0
  const reachedSimLimit = simEntries.length >= DEMO_MAX_SIMULATED_STEPS
  const realtimeBreakdownSuffix = realtimeSummary.breakdownSummary ? ` (${realtimeSummary.breakdownSummary})` : ""
  const demoVerificationUrl = `https://give.vn${demoCampaignHref(overview.slug)}`
  const demoVerificationQr = useMemo(() => buildVerificationQrSvgData(demoVerificationUrl), [demoVerificationUrl])

  // Tab 1 (give): Interactive 1:1 CSR impact simulator state
  const [simInputText, setSimInputText] = useState<string>(() => formatInputDigits(DEMO_SIMULATOR_PRESETS[1]))
  const donationVnd = parseVndInput(simInputText)
  const ratioLabel = simulatorMatch
    ? formatSponsorMatchRatio(simulatorMatch.ratio_num, simulatorMatch.ratio_den)
    : "1:1"
  const simPreview = simulatorMatch
    ? computeSponsorMatchPreview(
        donationVnd,
        simulatorMatch.remaining_cap_vnd,
        simulatorMatch.ratio_num,
        simulatorMatch.ratio_den
      )
    : null

  // Tab 1 (back): Selected reward tier preview state
  const [selectedTierId, setSelectedTierId] = useState<string>(() => rewardTiers[0]?.id ?? "")
  const selectedTier = rewardTiers.find((t) => t.id === selectedTierId) ?? rewardTiers[0] ?? null

  // Tab 2: Statement instant reconciliation filter & Vietnamese diacritic-insensitive search
  const [statementFilter, setStatementFilter] = useState<DemoStatementFilter>("all")
  const [searchQuery, setSearchQuery] = useState("")

  const filterCounts = useMemo(() => countStatementRowsByFilter(statementRows), [statementRows])
  const visibleStatementFilters = useMemo(
    () => DEMO_STATEMENT_FILTERS.filter((item) => item.value !== "sponsor_match" || filterCounts.sponsor_match > 0),
    [filterCounts.sponsor_match]
  )
  const filteredRows = useMemo(
    () => filterDemoStatementRows(statementRows, statementFilter, searchQuery),
    [statementRows, statementFilter, searchQuery]
  )

  // Tab 3: Expandable milestone proof disclosures (Milestone 1 open by default for instant clarity)
  const [expandedMilestones, setExpandedMilestones] = useState<Record<string, boolean>>(() => ({
    [dataset.milestones[0]?.id ?? "ms-1"]: true,
  }))

  const simInputId = `${uid}-sim-input`
  const simCapHintId = `${uid}-sim-cap`
  const simPresetGroupId = `${uid}-sim-presets`
  const searchInputId = `${uid}-stmt-search`

  useEffect(() => {
    dispatchDemoSimRows(overview.slug, statementRows)
  }, [overview.slug, statementRows])

  useEffect(() => {
    let cancelled = false

    const scrollToShowcaseIfPresent = () => {
      const target = document.getElementById("trai-nghiem")
      if (target && typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ behavior: "auto", block: "start" })
      }
    }

    const applyTabTarget = (targetTab: DemoTabValue) => {
      const resolved = normalizeDemoTab(targetTab)
      setActiveTab(resolved.tab)
      if (resolved.storyDisclosure) {
        const target = resolved.storyDisclosure
        setDisclosureSignals((prev) => ({ ...prev, [target]: prev[target] + 1 }))
      }
    }

    const initialTab = resolveTabFromHash(window.location.hash)
    if (initialTab) {
      queueMicrotask(() => {
        if (cancelled) return
        applyTabTarget(initialTab)
        scrollToShowcaseIfPresent()
      })
    }

    const openSimulator = () => {
      setActiveTab("simulator")
    }
    const onSwitchTab = (event: Event) => {
      const customEvent = event as CustomEvent<DemoSwitchTabDetail>
      const requestedTab = customEvent.detail?.tab
      if (requestedTab && VALID_DEMO_TABS.has(requestedTab)) {
        applyTabTarget(requestedTab)
      }
    }
    const onHashChange = () => {
      const nextTab = resolveTabFromHash(window.location.hash)
      if (nextTab) {
        applyTabTarget(nextTab)
        scrollToShowcaseIfPresent()
      }
    }
    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target
      if (target instanceof Element && target.closest("[data-demo-hero-cta]")) {
        setActiveTab("simulator")
      }
    }
    window.addEventListener(DEMO_OPEN_SIMULATOR_EVENT, openSimulator)
    window.addEventListener(DEMO_SWITCH_TAB_EVENT, onSwitchTab)
    window.addEventListener("hashchange", onHashChange)
    document.addEventListener("click", onDocumentClick)
    return () => {
      cancelled = true
      window.removeEventListener(DEMO_OPEN_SIMULATOR_EVENT, openSimulator)
      window.removeEventListener(DEMO_SWITCH_TAB_EVENT, onSwitchTab)
      window.removeEventListener("hashchange", onHashChange)
      document.removeEventListener("click", onDocumentClick)
    }
  }, [])

  function jumpToStatement(filter: DemoStatementFilter, query = "") {
    setStatementFilter(filter)
    setSearchQuery(query)
    setActiveTab("statement")
    const target = statementSectionRef.current
    if (target && typeof target.scrollIntoView === "function") {
      const reducedMotion =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      target.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" })
    }
  }

  function toggleMilestoneProof(milestoneId: string) {
    setExpandedMilestones((prev) => ({ ...prev, [milestoneId]: !prev[milestoneId] }))
  }

  function handleRunSimulation(amountVnd: number) {
    if (amountVnd <= 0 || reachedSimLimit) return
    setSimState((prev) =>
      simulateDemoContribution(
        prev.baseDataset === dataset ? prev : createInitialDemoSimulationState(dataset),
        amountVnd
      )
    )
    setSimResetAnnounced(false)
  }

  function handleResetSimulation(focusTarget: "sim" | "statement" = "sim") {
    setSimState(createInitialDemoSimulationState(dataset))
    setSimResetAnnounced(true)
    if (focusTarget === "statement") {
      stmtAllFilterRef.current?.focus()
    } else {
      simRunButtonRef.current?.focus()
    }
  }

  const hasActiveStatementFilter = statementFilter !== "all" || searchQuery.trim().length > 0
  const disbursedPct = progressPercent(overview.disbursedVnd, overview.totalResourcesVnd)
  const remainingPct = Math.max(0, 100 - disbursedPct)
  const goalPct = progressPercent(overview.totalResourcesVnd, overview.goalVnd)
  const matchProgressPct = simulatorMatch
    ? progressPercent(simulatorMatch.matched_commitment_vnd, simulatorMatch.match_cap_vnd)
    : 0

  // Dynamic audit notes for Section 2 dossier summary
  const matchedCommunityRows = statementRows.filter(
    (r) => r.category === "community_in" && r.reconciliationStatus === "reconciled"
  )
  const needsReviewRows = statementRows.filter((r) => r.reconciliationStatus === "needs_review")
  const sponsorRows = statementRows.filter((r) => r.category === "sponsor_match")
  const firstSponsorRef = sponsorRows[0]?.refCode ?? null
  const firstReviewRef = needsReviewRows[0]?.refCode ?? null

  return (
    <div data-demo-showcase className="min-w-0">
      <ClientTabs value={activeTab} onValueChange={(next) => setActiveTab(next as ActiveDemoTab)}>
        <ScrollRow fadeClassName="bottom-px" className="[&>*]:min-w-full [&>*]:shrink-0">
          <ClientTabsList
            data-demo-tabs-list
            aria-label="Các phần trải nghiệm và hồ sơ dự án mẫu"
            className="mx-0 overflow-x-visible px-1"
          >
            <ClientTabsTrigger value="story">Câu chuyện</ClientTabsTrigger>
            <ClientTabsTrigger value="simulator">Ủng hộ thử</ClientTabsTrigger>
            <ClientTabsTrigger value="statement">Thu chi</ClientTabsTrigger>
            <ClientTabsTrigger value="dossier">Báo cáo</ClientTabsTrigger>
          </ClientTabsList>
        </ScrollRow>

        {/* TAB 1 (DEFAULT): Editorial Story + Sticky TOC + Secondary Disclosures */}
        <ClientTabsContent value="story">
          <div className="space-y-8">
            <DemoStoryPanel
              isBack={isBack}
              sections={storySections}
              onOpenSimulator={() => setActiveTab("simulator")}
            />
            <div className="space-y-4">
              <CampaignDisclosure
                slot="demo-updates"
                title="Cập nhật"
                count={updates.length}
                openSignal={disclosureSignals.updates}
              >
                <DemoUpdatesPanel projectTitle={overview.title} isBack={isBack} updates={updates} />
              </CampaignDisclosure>
              <CampaignDisclosure
                slot="demo-faqs"
                title="Hỏi đáp"
                count={faqs.length}
                openSignal={disclosureSignals.faqs}
              >
                <DemoFaqPanel projectTitle={overview.title} faqs={faqs} />
              </CampaignDisclosure>
              <CampaignDisclosure
                slot="demo-comments"
                title="Bình luận"
                count={comments.length}
                openSignal={disclosureSignals.comments}
              >
                <DemoCommentsPanel isBack={isBack} comments={comments} />
              </CampaignDisclosure>
            </div>
          </div>
        </ClientTabsContent>

        {/* TAB 2: Interactive CSR 1:1 Simulator / Reward Tiers + Illustrative VietQR */}
        <ClientTabsContent value="simulator">
          <div className="grid gap-6 lg:grid-cols-12">
            {isBack ? (
              /* Left column (7/12): Back Creative Project Reward Tiers */
              <Card className="min-w-0 lg:col-span-7" data-demo-tab-overview-rewards>
                <CardHeader>
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Badge tone="accent" icon={<SparkIcon width={14} height={14} />}>
                      {rewardTiers.length} gói quà tri ân
                    </Badge>
                    <Badge tone="warning" data-demo-sample-badge>
                      {DEMO_SAMPLE_BADGE}
                    </Badge>
                    <Badge tone="neutral" wrap>
                      Chỉ chuyển tiền khi đạt mục tiêu
                    </Badge>
                  </div>
                  <CardTitle as="h3">Chọn gói đồng hành &amp; quyền lợi tri ân</CardTitle>
                  <CardDescription className="max-w-[68ch]">
                    Chỉ chuyển thẳng vào tài khoản dự án khi đạt 100% mục tiêu.
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-4">
                  {overview.stretchGoalVnd && overview.stretchGoalVnd > overview.goalVnd && (
                    <StretchGoalProgressCard
                      goalAmount={overview.goalVnd}
                      stretchGoalAmount={overview.stretchGoalVnd}
                      committedAmount={overview.totalResourcesVnd}
                    />
                  )}
                  <div role="group" aria-label="Danh sách gói quà tri ân" className="space-y-3">
                    {rewardTiers.map((tier) => {
                      const active = selectedTier?.id === tier.id
                      return (
                        <button
                          key={tier.id}
                          type="button"
                          aria-pressed={active}
                          data-demo-reward-tier={tier.id}
                          onClick={() => setSelectedTierId(tier.id)}
                          className={cn(
                            "block min-h-11 w-full cursor-pointer rounded-md p-4 text-left transition-colors duration-150 motion-reduce:transition-none",
                            FOCUS_RING_PILL,
                            active ? "bg-accent-soft text-fg" : "bg-surface text-fg hover:bg-border"
                          )}
                        >
                          {(tier.isEarlyBird || tier.isCombo) && (
                            <div className="mb-1.5 flex min-w-0 flex-wrap items-center gap-1.5">
                              {tier.isEarlyBird && (
                                <Badge tone="warning" wrap>
                                  Early Bird
                                  {tier.earlyBirdEndsAt ? ` · Hạn ${formatDate(tier.earlyBirdEndsAt)}` : ""}
                                </Badge>
                              )}
                              {tier.isCombo && (
                                <Badge tone="accent" wrap>
                                  Combo tiết kiệm
                                </Badge>
                              )}
                            </div>
                          )}
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-base font-semibold text-fg">{tier.title}</span>
                            <span className="text-lg font-bold text-accent tabular-nums">
                              {formatVnd(tier.amountVnd)}
                            </span>
                          </div>
                          <p className="mt-2 max-w-[68ch] text-sm text-muted">{tier.description}</p>
                          {tier.includesItems && tier.includesItems.length > 0 && (
                            <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-fg">
                              {tier.includesItems.map((item) => (
                                <li key={item}>{item}</li>
                              ))}
                            </ul>
                          )}
                          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted tabular-nums">
                            <span>{tier.backersCount} người đồng hành</span>
                            <span>{tier.deliveryLabel}</span>
                            {tier.limitedSlots !== null && <span>Giới hạn {tier.limitedSlots} suất</span>}
                          </p>
                        </button>
                      )
                    })}
                  </div>

                  {selectedTier && (
                    <div
                      data-demo-selected-tier-summary
                      aria-live="polite"
                      className="rounded-md bg-accent-soft p-4 text-sm text-fg"
                    >
                      <p className="font-semibold text-accent">Đang chọn xem thử: {selectedTier.title}</p>
                      <p className="mt-1 tabular-nums">
                        Mức cam kết: <strong className="font-semibold">{formatVnd(selectedTier.amountVnd)}</strong> ·{" "}
                        {selectedTier.deliveryLabel} (không phát sinh thanh toán thật).
                      </p>
                    </div>
                  )}

                  {selectedTier && (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center gap-3">
                        <Button
                          ref={simRunButtonRef}
                          type="button"
                          variant="primary"
                          size="md"
                          data-demo-sim-run
                          disabled={reachedSimLimit}
                          onClick={() => handleRunSimulation(selectedTier.amountVnd)}
                        >
                          {realtimeSummary.isRealtimeEnabled ? (
                            <ClockIcon width={20} height={20} />
                          ) : (
                            <LedgerIcon width={20} height={20} />
                          )}
                          <span>
                            {realtimeSummary.isRealtimeEnabled
                              ? "Thử mô phỏng đối soát <60 giây"
                              : "Thử mô phỏng đối soát sao kê"}
                          </span>
                        </Button>
                        {hasSimulated && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="md"
                            data-demo-sim-reset
                            onClick={() => handleResetSimulation("sim")}
                          >
                            Đặt lại mô phỏng
                          </Button>
                        )}
                        <InfoTip
                          label={
                            realtimeSummary.isRealtimeEnabled
                              ? "Giải thích cơ chế mô phỏng đối soát dưới 60 giây"
                              : "Giải thích cơ chế mô phỏng đối soát sao kê"
                          }
                        >
                          Dữ liệu mẫu sử dụng mã giả lập GV-DEMO-*, không tạo giao dịch chuyển khoản thật.
                        </InfoTip>
                      </div>

                      {reachedSimLimit && (
                        <p data-demo-sim-limit-notice className="text-sm text-muted tabular-nums">
                          Đã đạt giới hạn {DEMO_MAX_SIMULATED_STEPS} lượt mô phỏng trong phiên này — nhấn &ldquo;Đặt lại
                          mô phỏng&rdquo; để thử lại từ đầu.
                        </p>
                      )}

                      <div data-demo-sim-progress className="space-y-3 rounded-md bg-surface p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-fg">Tiến độ dự án mẫu sau mô phỏng</p>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone="warning">{DEMO_SAMPLE_BADGE}</Badge>
                            {hasSimulated && (
                              <span className="text-sm font-semibold text-primary tabular-nums">
                                +{simEntries.length} lượt mô phỏng
                              </span>
                            )}
                          </div>
                        </div>
                        <div data-demo-sim-raised-progress className="space-y-2">
                          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm tabular-nums">
                            <span className="text-muted">Tổng cam kết thực nhận mẫu</span>
                            <span className="font-semibold text-fg">
                              {formatVnd(overview.totalResourcesVnd)} / {formatVnd(overview.goalVnd)} ({goalPct}%) ·{" "}
                              {overview.supportersCount} lượt đồng hành
                            </span>
                          </div>
                          <ProgressBar
                            percent={goalPct}
                            label={`Tiến độ dự án mẫu ${overview.shortTitle}: ${goalPct}%`}
                            size="sm"
                          />
                        </div>
                        <p data-demo-sim-realtime-note className="text-sm text-muted">
                          {realtimeSummary.isRealtimeEnabled
                            ? `Chiến dịch thật đối soát tự động <60 giây cho ${realtimeSummary.scopePhrase}${realtimeBreakdownSuffix} và sao kê các ngân hàng Việt Nam.`
                            : "Chiến dịch thật hiện đối soát sao kê CSV/Excel từ các ngân hàng Việt Nam, không giữ tiền trung gian."}
                        </p>
                      </div>

                      {latestSimEntry && (
                        <div
                          data-demo-sim-result
                          className="space-y-2 rounded-md bg-primary-soft p-4 motion-safe:transition-colors motion-safe:duration-150 motion-reduce:transition-none"
                        >
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            {realtimeSummary.isRealtimeEnabled ? (
                              <Badge tone="brand" wrap icon={<ClockIcon width={14} height={14} />}>
                                Khớp tự động sau {latestSimEntry.reconciledInSeconds} giây (mô phỏng)
                              </Badge>
                            ) : (
                              <Badge tone="brand" wrap icon={<CheckBadgeIcon width={14} height={14} />}>
                                Đã đối soát sao kê (mô phỏng)
                              </Badge>
                            )}
                            <Badge tone="warning">{DEMO_SAMPLE_BADGE}</Badge>
                          </div>
                          <p className="text-sm text-fg tabular-nums">
                            Mã mẫu <RefCode size="inline">{latestSimEntry.refCode}</RefCode> ghi nhận{" "}
                            <strong className="font-semibold">+{formatVnd(latestSimEntry.donationVnd)}</strong> vào bảng
                            sao kê ({statementRows.length} giao dịch).
                          </p>
                          <button
                            type="button"
                            data-demo-sim-jump-statement
                            className={cn(
                              "inline-flex min-h-11 cursor-pointer items-center text-sm link",
                              FOCUS_RING_PILL
                            )}
                            onClick={() => jumpToStatement("all")}
                          >
                            Xem {latestSimEntry.refCode} trên bảng sao kê tức thì →
                          </button>
                        </div>
                      )}

                      <div className="sr-only" aria-live="polite" aria-atomic="true" data-demo-sim-status-live>
                        {latestSimEntry
                          ? realtimeSummary.isRealtimeEnabled
                            ? `Đã mô phỏng đối soát tự động sau ${latestSimEntry.reconciledInSeconds} giây với mã ${latestSimEntry.refCode}, số tiền ${formatVnd(latestSimEntry.donationVnd)}, tổng nguồn lực mẫu ${formatVnd(overview.totalResourcesVnd)}.`
                            : `Đã mô phỏng đối soát sao kê với mã ${latestSimEntry.refCode}, số tiền ${formatVnd(latestSimEntry.donationVnd)}, tổng nguồn lực mẫu ${formatVnd(overview.totalResourcesVnd)}.`
                          : simResetAnnounced
                            ? "Đã đặt lại toàn bộ dữ liệu mô phỏng về trạng thái ban đầu."
                            : ""}
                      </div>
                    </div>
                  )}

                  <div
                    role="note"
                    data-demo-zero-custody
                    className="flex items-center justify-between gap-3 rounded-md bg-surface p-4 text-sm"
                  >
                    <div className="flex items-center gap-2.5">
                      <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
                      <p className="font-medium text-fg">
                        Give.vn không giữ tiền — tiền đi thẳng vào tài khoản riêng của chiến dịch.
                      </p>
                    </div>
                    <InfoTip label="Giải thích nguyên tắc không giữ tiền trên Give.vn">
                      {DEMO_ZERO_CUSTODY_NOTE}
                    </InfoTip>
                  </div>
                </CardContent>
              </Card>
            ) : (
              /* Left column (7/12): CSR 1:1 Impact Simulator for Give Charity Campaigns */
              <Card className="min-w-0 lg:col-span-7" data-demo-tab-overview-simulator>
                <CardHeader>
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Badge tone="brand" wrap icon={<SparkIcon width={14} height={14} />}>
                      Doanh nghiệp tặng thêm 1:1 · Mô phỏng
                    </Badge>
                    <Badge tone="warning" data-demo-sample-badge>
                      {DEMO_SAMPLE_BADGE}
                    </Badge>
                  </div>
                  <CardTitle as="h3">Thử ủng hộ &amp; xem doanh nghiệp tặng thêm</CardTitle>
                  <CardDescription className="max-w-[68ch]">
                    Chọn mức ủng hộ hoặc nhập số tiền bất kỳ để xem doanh nghiệp tặng thêm {ratioLabel}.
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-6">
                  {fulfilledSponsorMatch ? (
                    <div className="rounded-md bg-primary-soft p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-primary">Đợt 1 đã hoàn tất &amp; đối soát sao kê</p>
                        <Badge tone="brand" icon={<CheckBadgeIcon width={14} height={14} />}>
                          Đã đối soát
                        </Badge>
                      </div>
                      <p className="mt-2 text-sm text-fg">
                        <strong className="font-semibold">{fulfilledSponsorMatch.sponsor_name}</strong> đã chuyển khoản
                        trực tiếp{" "}
                        <strong className="font-semibold tabular-nums">
                          {formatVnd(fulfilledSponsorMatch.verified_amount_vnd ?? 0)}
                        </strong>{" "}
                        vào tài khoản chiến dịch ngày {formatDate(fulfilledSponsorMatch.settlement_booked_at)} (tách
                        bạch khỏi {formatVnd(overview.communityRaisedVnd)} cộng đồng quyên góp).
                      </p>
                      {firstSponsorRef && (
                        <div className="mt-2">
                          <button
                            type="button"
                            className="inline-flex min-h-11 cursor-pointer items-center text-sm link"
                            onClick={() => jumpToStatement("sponsor_match")}
                          >
                            Xem giao dịch {firstSponsorRef} trong Thu chi →
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-md bg-surface p-4 text-sm text-fg">
                      <p className="font-semibold text-fg">Chiến dịch 100% từ cộng đồng</p>
                      <p className="mt-1 text-muted">
                        Bạn vẫn có thể thử mô phỏng bên dưới để xem tác động khi có doanh nghiệp tặng thêm 1:1.
                      </p>
                    </div>
                  )}

                  {simulatorMatch && simPreview && (
                    <>
                      <Separator />

                      <div className="space-y-4">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p id={simPresetGroupId} className="text-sm font-semibold text-fg">
                            Thử quyên góp kích hoạt đối ứng {ratioLabel} (
                            {fulfilledSponsorMatch ? "Đợt 2 mô phỏng" : "Mô phỏng CSR"})
                          </p>
                          <p id={simCapHintId} className="text-sm text-muted tabular-nums">
                            Hạn mức còn lại:{" "}
                            <strong className="font-semibold text-fg">
                              {formatVnd(simulatorMatch.remaining_cap_vnd)}
                            </strong>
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
                                  FOCUS_RING_PILL,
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
                            Hoặc nhập số tiền khác (VND)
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
                            ? `, chạm hạn mức còn lại ${formatVnd(simulatorMatch.remaining_cap_vnd)}.`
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
                          <p
                            data-demo-sim-capped
                            className="rounded-md bg-warning-soft p-3 text-sm text-fg tabular-nums"
                          >
                            <strong className="font-semibold text-warning">Chạm hạn mức còn lại:</strong> Đợt mô phỏng
                            chỉ còn{" "}
                            <strong className="font-semibold">{formatVnd(simulatorMatch.remaining_cap_vnd)}</strong> hạn
                            mức đối ứng, nên phần doanh nghiệp đối ứng được giới hạn tối đa ở{" "}
                            <strong className="font-semibold">{formatVnd(simPreview.sponsorMatchVnd)}</strong>.
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-3 pt-1">
                          <Button
                            ref={simRunButtonRef}
                            type="button"
                            variant="primary"
                            size="md"
                            data-demo-sim-run
                            disabled={donationVnd <= 0 || reachedSimLimit}
                            onClick={() => handleRunSimulation(donationVnd)}
                          >
                            {realtimeSummary.isRealtimeEnabled ? (
                              <ClockIcon width={20} height={20} />
                            ) : (
                              <LedgerIcon width={20} height={20} />
                            )}
                            <span>
                              {realtimeSummary.isRealtimeEnabled
                                ? "Thử mô phỏng đối soát <60 giây & đối ứng 1:1"
                                : "Thử mô phỏng đối soát sao kê & đối ứng 1:1"}
                            </span>
                          </Button>
                          {hasSimulated && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="md"
                              data-demo-sim-reset
                              onClick={() => handleResetSimulation("sim")}
                            >
                              Đặt lại mô phỏng
                            </Button>
                          )}
                          <InfoTip
                            label={
                              realtimeSummary.isRealtimeEnabled
                                ? "Giải thích cơ chế mô phỏng đối soát dưới 60 giây và đối ứng 1:1"
                                : "Giải thích cơ chế mô phỏng đối soát sao kê và đối ứng 1:1"
                            }
                          >
                            Dữ liệu mẫu sử dụng mã giả lập GV-DEMO-*, không tạo giao dịch ngân hàng thật và giữ nguyên
                            tắc tách bạch cam kết đối ứng với tiền thực nhận trên sổ cái.
                          </InfoTip>
                        </div>

                        {reachedSimLimit && (
                          <p data-demo-sim-limit-notice className="text-sm text-muted tabular-nums">
                            Đã đạt giới hạn {DEMO_MAX_SIMULATED_STEPS} lượt mô phỏng trong phiên này — nhấn &ldquo;Đặt
                            lại mô phỏng&rdquo; để thử lại từ đầu.
                          </p>
                        )}

                        <div data-demo-sim-progress className="space-y-4 rounded-md bg-surface p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-fg">
                              Tiến độ chiến dịch &amp; đối ứng 1:1 sau mô phỏng
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge tone="warning">{DEMO_SAMPLE_BADGE}</Badge>
                              {hasSimulated && (
                                <span className="text-sm font-semibold text-primary tabular-nums">
                                  +{simEntries.length} lượt mô phỏng
                                </span>
                              )}
                            </div>
                          </div>

                          <div data-demo-sim-raised-progress className="space-y-2">
                            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm tabular-nums">
                              <span className="text-muted">Tổng nguồn lực thực nhận mẫu</span>
                              <span className="font-semibold text-fg">
                                {formatVnd(overview.totalResourcesVnd)} / {formatVnd(overview.goalVnd)} ({goalPct}%) ·{" "}
                                {overview.supportersCount} lượt ủng hộ
                              </span>
                            </div>
                            <ProgressBar
                              percent={goalPct}
                              label={`Tiến độ quỹ mẫu ${overview.shortTitle}: ${goalPct}%`}
                              size="sm"
                            />
                          </div>

                          <div data-demo-sim-match-progress className="space-y-2">
                            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm tabular-nums">
                              <span className="text-muted">Cam kết đối ứng {ratioLabel} đợt mô phỏng</span>
                              <span className="font-semibold text-primary">
                                {formatVnd(simulatorMatch.matched_commitment_vnd)} /{" "}
                                {formatVnd(simulatorMatch.match_cap_vnd)} ({matchProgressPct}%) · Còn lại{" "}
                                {formatVnd(simulatorMatch.remaining_cap_vnd)}
                              </span>
                            </div>
                            <Progress
                              value={matchProgressPct}
                              max={100}
                              size="sm"
                              tone="primary"
                              aria-label={`Tiến độ cam kết đối ứng ${ratioLabel} mẫu: ${matchProgressPct}%`}
                            />
                          </div>

                          <p data-demo-sim-realtime-note className="text-sm text-muted">
                            {realtimeSummary.isRealtimeEnabled
                              ? `Chiến dịch thật đối soát tự động <60 giây cho ${realtimeSummary.scopePhrase}${realtimeBreakdownSuffix} và sao kê các ngân hàng Việt Nam.`
                              : "Chiến dịch thật hiện đối soát sao kê CSV/Excel từ các ngân hàng Việt Nam và tách bạch cam kết đối ứng 1:1."}
                          </p>
                        </div>

                        {latestSimEntry && (
                          <div
                            data-demo-sim-result
                            className="space-y-3 rounded-md bg-primary-soft p-4 motion-safe:transition-colors motion-safe:duration-150 motion-reduce:transition-none"
                          >
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              {realtimeSummary.isRealtimeEnabled ? (
                                <Badge tone="brand" wrap icon={<ClockIcon width={14} height={14} />}>
                                  Khớp tự động sau {latestSimEntry.reconciledInSeconds} giây (mô phỏng)
                                </Badge>
                              ) : (
                                <Badge tone="brand" wrap icon={<CheckBadgeIcon width={14} height={14} />}>
                                  Đã đối soát sao kê (mô phỏng)
                                </Badge>
                              )}
                              <Badge tone="warning">{DEMO_SAMPLE_BADGE}</Badge>
                            </div>
                            <ol className="space-y-2 text-sm text-fg tabular-nums">
                              <li>
                                1. Tạo mã mẫu <RefCode size="inline">{latestSimEntry.refCode}</RefCode> với khoản đóng
                                góp <strong className="font-semibold">+{formatVnd(latestSimEntry.donationVnd)}</strong>{" "}
                                (không phát sinh chuyển tiền thật).
                              </li>
                              <li>
                                2. Ghi nhận tức thì vào bảng sao kê công khai ({statementRows.length} giao dịch) và cập
                                nhật tổng nguồn lực mẫu lên{" "}
                                <strong className="font-semibold">{formatVnd(overview.totalResourcesVnd)}</strong>.
                              </li>
                              <li>
                                3. Cam kết đối ứng {ratioLabel} ghi nhận{" "}
                                <strong className="font-semibold text-primary">
                                  +{formatVnd(latestSimEntry.sponsorMatchVnd)}
                                </strong>{" "}
                                (hạn mức đợt còn lại {formatVnd(simulatorMatch.remaining_cap_vnd)}).
                              </li>
                            </ol>
                            <button
                              type="button"
                              data-demo-sim-jump-statement
                              className={cn(
                                "inline-flex min-h-11 cursor-pointer items-center text-sm link",
                                FOCUS_RING_PILL
                              )}
                              onClick={() => jumpToStatement("all")}
                            >
                              Xem {latestSimEntry.refCode} trong bảng Thu chi →
                            </button>
                          </div>
                        )}

                        <div className="sr-only" aria-live="polite" aria-atomic="true" data-demo-sim-status-live>
                          {latestSimEntry
                            ? realtimeSummary.isRealtimeEnabled
                              ? `Đã mô phỏng đối soát tự động sau ${latestSimEntry.reconciledInSeconds} giây với mã ${latestSimEntry.refCode}, số tiền ${formatVnd(latestSimEntry.donationVnd)}, cam kết đối ứng ${formatVnd(latestSimEntry.sponsorMatchVnd)}, tổng nguồn lực mẫu ${formatVnd(overview.totalResourcesVnd)}.`
                              : `Đã mô phỏng đối soát sao kê với mã ${latestSimEntry.refCode}, số tiền ${formatVnd(latestSimEntry.donationVnd)}, cam kết đối ứng ${formatVnd(latestSimEntry.sponsorMatchVnd)}, tổng nguồn lực mẫu ${formatVnd(overview.totalResourcesVnd)}.`
                            : simResetAnnounced
                              ? "Đã đặt lại toàn bộ dữ liệu mô phỏng về trạng thái ban đầu."
                              : ""}
                        </div>
                      </div>
                    </>
                  )}

                  <div
                    role="note"
                    data-demo-zero-custody
                    className="flex items-center justify-between gap-3 rounded-md bg-surface p-4 text-sm"
                  >
                    <div className="flex items-center gap-2.5">
                      <ShieldIcon width={16} height={16} className="shrink-0 text-primary" />
                      <p className="font-medium text-fg">
                        Give.vn không giữ tiền — tiền đi thẳng vào tài khoản riêng của chiến dịch.
                      </p>
                    </div>
                    <InfoTip label="Giải thích nguyên tắc không giữ tiền trên Give.vn">
                      {DEMO_ZERO_CUSTODY_NOTE}
                    </InfoTip>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Right column (5/12): Illustrative Direct-to-Bank VietQR Card */}
            <Card className="min-w-0 lg:col-span-5" data-demo-tab-overview-qr>
              <CardHeader>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge tone="warning" wrap icon={<QrCodeIcon width={14} height={14} />}>
                    Minh họa · Không chuyển tiền
                  </Badge>
                </div>
                <CardTitle as="h3">
                  {isBack
                    ? "Chuyển thẳng vào tài khoản dự án (VietQR)"
                    : "Chuyển thẳng vào tài khoản chiến dịch (VietQR)"}
                </CardTitle>
                <CardDescription>
                  {isBack
                    ? "Mỗi người đồng hành nhận mã riêng để hệ thống tự ghi nhận khi đạt 100% mục tiêu."
                    : "Mỗi lượt ủng hộ có mã riêng để tự cập nhật vào bảng Thu chi, không qua trung gian."}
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
                  {isBack && selectedTier && (
                    <div className="min-w-0">
                      <dt className="text-muted">Mức gói đang chọn xem thử (minh họa)</dt>
                      <dd className="mt-1 font-semibold text-accent tabular-nums">
                        {formatVnd(selectedTier.amountVnd)} · {selectedTier.title}
                      </dd>
                    </div>
                  )}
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

        {/* TAB 3: Banking-App 3-Column Thu chi Table & Milestone Proofs */}
        <ClientTabsContent value="statement">
          <div ref={statementSectionRef} className="scroll-mt-24 space-y-8" data-demo-tab-statement>
            <div className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <h3 className="text-h3 text-fg">Lịch sử thu chi ({statementRows.length})</h3>
                  {hasSimulated && (
                    <Badge tone="warning" wrap>
                      {DEMO_SAMPLE_BADGE} · +{simEntries.length} mô phỏng
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <p className="text-sm text-muted tabular-nums">
                    Cập nhật: {formatDateTime(overview.lastStatementAt)}
                  </p>
                  {hasSimulated && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="min-h-11"
                      data-demo-stmt-reset
                      onClick={() => handleResetSimulation("statement")}
                    >
                      Đặt lại mô phỏng
                    </Button>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div role="group" aria-label="Lọc giao dịch thu chi" className="flex flex-wrap gap-2">
                  {visibleStatementFilters.map((item) => {
                    const active = statementFilter === item.value
                    return (
                      <button
                        key={item.value}
                        ref={item.value === "all" ? stmtAllFilterRef : undefined}
                        type="button"
                        aria-pressed={active}
                        data-demo-stmt-filter={item.value}
                        onClick={() => setStatementFilter(item.value)}
                        className={cn(
                          "min-h-11 cursor-pointer rounded px-3 py-2 text-sm font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none",
                          FOCUS_RING_PILL,
                          active ? "bg-primary-soft text-primary" : "bg-surface text-fg hover:bg-border"
                        )}
                      >
                        {item.label} ({filterCounts[item.value]})
                      </button>
                    )
                  })}
                </div>

                <div className="flex w-full min-w-0 items-center gap-2 lg:max-w-sm">
                  <label htmlFor={searchInputId} className="sr-only">
                    Tìm giao dịch thu chi
                  </label>
                  <div className="relative flex-1">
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
                      placeholder="Tìm tên, số tiền hoặc mã..."
                      className="pl-9"
                    />
                  </div>
                  {hasActiveStatementFilter && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="min-h-11 shrink-0"
                      onClick={() => {
                        setStatementFilter("all")
                        setSearchQuery("")
                      }}
                    >
                      Xóa lọc
                    </Button>
                  )}
                </div>
              </div>

              <div className="sr-only" aria-live="polite" aria-atomic="true" data-demo-stmt-live>
                Tìm thấy {filteredRows.length} trên {statementRows.length} giao dịch.
              </div>
            </div>

            <Card className="p-0 sm:p-0">
              {filteredRows.length === 0 ? (
                <div className="flex flex-col items-center px-4 py-12 text-center">
                  <LedgerIcon width={40} height={40} className="text-muted" />
                  <h4 className="mt-4 text-h3 text-fg">Không tìm thấy giao dịch phù hợp</h4>
                  <p className="mt-2 max-w-[46ch] text-sm text-muted">
                    Thử xóa từ khóa hoặc xem lại toàn bộ {statementRows.length} giao dịch thu chi.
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
                <Table regionLabel={`Bảng thu chi ${overview.shortTitle}`}>
                  <TableCaption className="sr-only">
                    Lịch sử thu chi gồm tiền ủng hộ, doanh nghiệp tặng thêm, khoản đã chi và giao dịch chờ xác nhận
                  </TableCaption>
                  <TableHeader>
                    <TableRow className="hover:bg-surface">
                      <TableHead scope="col" className="whitespace-nowrap">
                        Ngày
                      </TableHead>
                      <TableHead scope="col">Nội dung</TableHead>
                      <TableHead scope="col" numeric className="whitespace-nowrap">
                        Số tiền
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredRows.map((row) => {
                      const subline = rowSublineMeta(row)
                      const isInbound = row.direction === "in"

                      return (
                        <TableRow
                          key={row.id}
                          data-demo-stmt-row={row.refCode}
                          data-demo-stmt-simulated={row.isSimulated ? "true" : undefined}
                          className={row.isSimulated ? "bg-surface" : undefined}
                        >
                          <TableCell className="align-top text-sm whitespace-nowrap text-muted tabular-nums">
                            {formatDate(row.bookedAt)}
                          </TableCell>
                          <TableCell className="min-w-[14rem] align-top break-words">
                            <p className="font-semibold text-fg">{row.counterpartyLabel}</p>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                              {subline.badge ? (
                                <Badge tone={subline.badge.tone}>{subline.badge.label}</Badge>
                              ) : (
                                <span>{subline.plainLabel}</span>
                              )}
                            </div>
                            <details data-demo-stmt-details={row.refCode} className="mt-1.5 text-sm">
                              <summary
                                className={cn(
                                  "inline-flex min-h-8 cursor-pointer list-none items-center rounded text-sm font-medium text-muted hover:text-fg [&::-webkit-details-marker]:hidden",
                                  FOCUS_RING_PILL
                                )}
                              >
                                Chi tiết
                              </summary>
                              <dl className="mt-2 space-y-1.5 rounded-md bg-surface p-3 text-sm text-muted">
                                <div className="flex flex-wrap items-baseline gap-x-2">
                                  <dt className="font-medium text-fg">Mã giao dịch:</dt>
                                  <dd>
                                    <RefCode size="inline">{row.refCode}</RefCode>
                                  </dd>
                                </div>
                                <div className="flex flex-wrap items-baseline gap-x-2">
                                  <dt className="font-medium text-fg">Thời gian:</dt>
                                  <dd className="tabular-nums">{formatDateTime(row.bookedAt)}</dd>
                                </div>
                                <div className="flex flex-wrap items-baseline gap-x-2">
                                  <dt className="font-medium text-fg">Nội dung chuyển khoản:</dt>
                                  <dd className="break-all">{row.memo}</dd>
                                </div>
                                {row.voucherCode && (
                                  <div className="flex flex-wrap items-baseline gap-x-2">
                                    <dt className="font-medium text-fg">Mã hóa đơn:</dt>
                                    <dd className="tabular-nums">{row.voucherCode}</dd>
                                  </div>
                                )}
                                <div>
                                  <dt className="font-medium text-fg">Ghi chú:</dt>
                                  <dd className="mt-0.5 text-fg">{row.auditNote}</dd>
                                </div>
                              </dl>
                            </details>
                          </TableCell>
                          <TableCell
                            numeric
                            className={cn(
                              "align-top font-bold whitespace-nowrap tabular-nums",
                              isInbound ? "text-primary" : "text-fg"
                            )}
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
            <Separator />

            <div className="space-y-6" data-demo-tab-disbursements>
              <dl className="grid gap-4 sm:grid-cols-3">
                <div className="min-w-0 rounded-md bg-surface p-4">
                  <dt className="text-sm font-medium text-muted">Đã chi theo mốc</dt>
                  <dd className="mt-1 text-h3 font-bold text-fg tabular-nums">
                    {formatVnd(overview.disbursedVnd)}{" "}
                    <span className="text-sm font-normal text-muted">({disbursedPct}%)</span>
                  </dd>
                </div>
                <div className="min-w-0 rounded-md bg-surface p-4">
                  <dt className="text-sm font-medium text-muted">Còn lại trong quỹ</dt>
                  <dd className="mt-1 text-h3 font-bold text-primary tabular-nums">
                    {formatVnd(overview.remainingVnd)}{" "}
                    <span className="text-sm font-normal text-muted">
                      ({remainingPct}% {overview.remainingVnd === 0 ? "đã hoàn tất" : "dành cho mốc tiếp"})
                    </span>
                  </dd>
                </div>
                <div className="min-w-0 rounded-md bg-surface p-4">
                  <dt className="text-sm font-medium text-muted">Hóa đơn &amp; chứng từ</dt>
                  <dd className="mt-1 text-h3 font-bold text-fg tabular-nums">
                    {overview.evidenceDocumentCount} tài liệu{" "}
                    <span className="text-sm font-normal text-muted">
                      · {overview.unexplainedOutCount} khoản chưa có hóa đơn
                    </span>
                  </dd>
                </div>
              </dl>

              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={isBack ? "accent" : "brand"}>
                      {milestones.length} mốc {isBack ? "sản xuất & bàn giao" : "công trình"}
                    </Badge>
                    <InfoTip label="Giải thích liên kết giữa các mốc chi tiền và hóa đơn">
                      Mỗi khoản tiền ra trong bảng Thu chi đều gắn với một mốc cụ thể kèm mã hóa đơn, nhà cung cấp và
                      biên bản nghiệm thu công khai.
                    </InfoTip>
                  </div>
                  <CardTitle as="h3">Chi tiền theo từng mốc &amp; hóa đơn</CardTitle>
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
                                <Badge tone={isBack ? "accent" : "brand"}>{ms.statusLabel}</Badge>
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
                              className={cn(
                                "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded bg-surface px-3 py-2 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-border motion-reduce:transition-none",
                                FOCUS_RING_PILL
                              )}
                            >
                              <span>{isOpen ? "Thu gọn chứng từ" : "Xem chứng từ"}</span>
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
                              Xem giao dịch {ms.proof.statementRefCode} →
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
          </div>

          {isBack && (
            <div className="mt-6 space-y-6">
              <ProductionTimelineCard
                stages={[
                  {
                    id: "prototype",
                    step: 1,
                    title: "Nguyên mẫu",
                    subtitle: "Thiết kế & bản mẫu",
                    status: "completed",
                    dateLabel: "Đã hoàn tất",
                    detail: milestones[0]?.title ?? null,
                  },
                  {
                    id: "pilot",
                    step: 2,
                    title: "Sản xuất thử",
                    subtitle: "Duyệt khuôn & màu in",
                    status: "completed",
                    dateLabel: "Đã duyệt mẫu",
                    detail: "Đã kiểm tra chất lượng bản mẫu tại xưởng.",
                  },
                  {
                    id: "mass-production",
                    step: 3,
                    title: "Sản xuất hàng loạt",
                    subtitle: "Chạy xưởng theo mốc",
                    status: "active",
                    dateLabel: "Đang thực hiện",
                    detail: milestones[1]?.title ?? null,
                  },
                  {
                    id: "fulfillment",
                    step: 4,
                    title: "Đóng gói & Giao hàng",
                    subtitle: "Kiểm kê & gửi quà",
                    status: "upcoming",
                    dateLabel: rewardTiers[0]?.deliveryLabel ?? null,
                    detail: milestones[2]?.title ?? null,
                  },
                ]}
                headingLevel={3}
              />
              <TransparentProductionTrustBlock
                goalAmount={overview.goalVnd}
                customRiskNote={dataset.transparentProductionNote ?? null}
                headingLevel={3}
              />
            </div>
          )}
        </ClientTabsContent>

        {/* TAB 4: Decree 93/2021 Executive Closing Dossier / Back Transparency Report */}
        <ClientTabsContent value="dossier">
          <Card data-demo-tab-dossier className="space-y-6">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge tone={isBack ? "accent" : "brand"} wrap icon={<BankIcon width={14} height={14} />}>
                    {dossier.decreeReference}
                  </Badge>
                  {hasSimulated && (
                    <Badge tone="warning" wrap>
                      {DEMO_SAMPLE_BADGE} · +{simEntries.length} mô phỏng
                    </Badge>
                  )}
                </div>
                <span className="text-sm text-muted tabular-nums">Mã hồ sơ: {dossier.dossierCode}</span>
              </div>
              <CardTitle as="h3">
                {isBack ? "Báo cáo minh bạch & tiến độ dự án" : "Báo cáo thu chi & quyết toán (Nghị định 93/2021)"}
              </CardTitle>
              <CardDescription className="max-w-[68ch]">
                Bản tổng hợp chuẩn A4 tự động từ lịch sử thu chi và hóa đơn để công khai hoặc lưu trữ.
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-6">
              {/* Section 1: Campaign & Dedicated Account */}
              <section aria-labelledby={`${uid}-dossier-s1`} className="space-y-3">
                <h4 id={`${uid}-dossier-s1`} className="text-base font-semibold text-fg">
                  1. Thông tin {isBack ? "dự án" : "chiến dịch"} &amp; tài khoản riêng
                </h4>
                <dl className="grid gap-4 rounded-md bg-surface p-4 text-sm sm:grid-cols-2">
                  <div className="min-w-0">
                    <dt className="text-muted">Tên {isBack ? "dự án" : "chiến dịch"}</dt>
                    <dd className="mt-1 font-semibold text-fg">{overview.shortTitle}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-muted">Đơn vị thực hiện</dt>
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
                    <dt className="text-muted">Tài khoản tiếp nhận riêng (giả lập)</dt>
                    <dd className="mt-1 font-semibold text-fg tabular-nums">
                      {bankAccount.accountNumber} · {bankAccount.bankName}
                    </dd>
                  </div>
                </dl>
                <PrintSafeDetails
                  dataAttr="scope"
                  summary="Chi tiết phạm vi & tài khoản tiếp nhận"
                  summaryClassName="text-muted hover:text-fg"
                >
                  <p className="max-w-[68ch]">{dossier.campaignScope}</p>
                  <p className="max-w-[68ch]">{dossier.receivingAccountNote}</p>
                </PrintSafeDetails>
              </section>

              <Separator />

              {/* Section 2: Reconciled Income & Expenditure Summary */}
              <section aria-labelledby={`${uid}-dossier-s2`} className="space-y-4">
                <h4 id={`${uid}-dossier-s2`} className="text-base font-semibold text-fg">
                  2. Tổng hợp thu chi
                </h4>

                <Table regionLabel={`Bảng tổng hợp thu chi ${overview.shortTitle}`}>
                  <TableCaption className="sr-only">
                    Bảng tổng hợp tiền ủng hộ, doanh nghiệp tặng thêm 1:1, khoản đã chi và số tiền còn lại
                  </TableCaption>
                  <TableHeader>
                    <TableRow className="hover:bg-surface">
                      <TableHead scope="col">Khoản mục</TableHead>
                      <TableHead scope="col">Ghi chú</TableHead>
                      <TableHead scope="col" numeric className="whitespace-nowrap">
                        Số tiền
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow>
                      <TableCell className="font-medium text-fg">Tiền ủng hộ đã xác nhận</TableCell>
                      <TableCell className="text-muted">
                        {matchedCommunityRows.length} giao dịch khớp mã tự động
                      </TableCell>
                      <TableCell numeric className="font-semibold text-fg">
                        {formatVnd(overview.communityMatchedVnd)}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className="font-medium text-fg">Tiền ủng hộ chờ xác nhận</TableCell>
                      <TableCell className="text-muted">
                        {needsReviewRows.length > 0
                          ? `${needsReviewRows.length} giao dịch thiếu mã đang công khai${firstReviewRef ? ` (${firstReviewRef})` : ""}`
                          : "0 giao dịch thiếu mã"}
                      </TableCell>
                      <TableCell numeric className="font-semibold text-fg">
                        {formatVnd(overview.communityUnmatchedVnd)}
                      </TableCell>
                    </TableRow>
                    {!isBack && (
                      <TableRow>
                        <TableCell className="font-medium text-fg">Doanh nghiệp tặng thêm 1:1 (đã nhận)</TableCell>
                        <TableCell className="text-muted">
                          {sponsorRows.length > 0
                            ? `${sponsorRows.length} giao dịch chuyển thẳng tài khoản chiến dịch${firstSponsorRef ? ` (${firstSponsorRef})` : ""}`
                            : "Chưa phát sinh khoản tặng thêm"}
                        </TableCell>
                        <TableCell numeric className="font-semibold text-primary">
                          {formatVnd(overview.sponsorMatchedVnd)}
                        </TableCell>
                      </TableRow>
                    )}
                    <TableRow className="bg-surface hover:bg-surface">
                      <TableCell className="font-bold text-fg">Tổng tiền đã nhận</TableCell>
                      <TableCell className="text-muted">
                        Đạt {goalPct}% mục tiêu {formatVnd(overview.goalVnd)}
                      </TableCell>
                      <TableCell numeric className="font-bold text-fg">
                        {formatVnd(overview.totalResourcesVnd)}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell className="font-medium text-fg">Tổng đã chi (có hóa đơn)</TableCell>
                      <TableCell className="text-muted">
                        {milestones.length} đợt chi · {overview.evidenceDocumentCount} tài liệu chứng từ ·{" "}
                        {overview.unexplainedOutCount} chưa có hóa đơn
                      </TableCell>
                      <TableCell numeric className="font-semibold text-fg">
                        −{formatVnd(overview.disbursedVnd)}
                      </TableCell>
                    </TableRow>
                    <TableRow className="bg-primary-soft hover:bg-primary-soft">
                      <TableCell className="font-bold text-primary">Còn lại trong quỹ</TableCell>
                      <TableCell className="text-fg">
                        {overview.remainingVnd === 0
                          ? "Đã chi và quyết toán 100%"
                          : "Giữ tại tài khoản riêng của chiến dịch"}
                      </TableCell>
                      <TableCell numeric className="font-bold text-primary">
                        {formatVnd(overview.remainingVnd)}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>

                {/* Section 2.1: Corporate Sponsor Match / Milestone Disclosure */}
                <div className={cn("rounded-md p-4", isBack ? "bg-accent-soft" : "bg-primary-soft")}>
                  <h4 className={cn("text-base font-semibold", isBack ? "text-accent" : "text-primary")}>
                    {dossier.sponsorSectionTitle}
                  </h4>
                  <p className="mt-2 max-w-[68ch] text-sm text-fg">{dossier.sponsorSectionSummary}</p>
                </div>
              </section>

              <Separator />

              {/* Section 3: Disbursement Proof Index & Zero-Custody Notice */}
              <section aria-labelledby={`${uid}-dossier-s3`} className="space-y-4">
                <h4 id={`${uid}-dossier-s3`} className="text-base font-semibold text-fg">
                  3. Danh sách hóa đơn &amp; công bố không giữ tiền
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
                          · {ms.title} ({ms.proof.statementRefCode}, {formatDate(ms.proof.issuedAt)})
                        </span>
                      </div>
                      <span className="font-semibold text-fg tabular-nums">{formatVnd(ms.disbursedVnd)}</span>
                    </li>
                  ))}
                </ul>

                <PrintSafeDetails
                  dataAttr="legal"
                  summary="Kế hoạch tồn quỹ & công bố pháp lý"
                  summaryClassName="text-fg"
                >
                  <p className="max-w-[68ch]">{dossier.remainingBalancePlan}</p>
                  <p className="max-w-[68ch]">{dossier.legalDisclaimer}</p>
                </PrintSafeDetails>

                {demoVerificationQr && (
                  <figure
                    data-demo-dossier-verification-qr
                    className="flex flex-col items-start gap-4 rounded-md bg-surface p-4 [print-color-adjust:exact] sm:flex-row sm:items-center"
                  >
                    <svg
                      viewBox={`0 0 ${demoVerificationQr.size} ${demoVerificationQr.size}`}
                      width={112}
                      height={112}
                      shapeRendering="crispEdges"
                      role="img"
                      aria-label={`Mã QR minh họa đường dẫn xem trước trên Give.vn cho ${overview.title} — không phải mã chuyển tiền`}
                      className="size-28 shrink-0 rounded border border-border"
                    >
                      <rect width={demoVerificationQr.size} height={demoVerificationQr.size} fill="#ffffff" />
                      <path d={demoVerificationQr.path} fill="#111318" />
                    </svg>
                    <figcaption className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <Badge tone="warning" wrap>
                          MÃ MINH HỌA — KHÔNG CHUYỂN TIỀN
                        </Badge>
                      </div>
                      <p className="text-sm font-semibold text-fg">Mã QR đối chiếu đường dẫn công khai (bản mẫu)</p>
                      <p className="text-sm break-all text-muted" data-demo-dossier-verification-url>
                        {demoVerificationQr.url}
                      </p>
                      <p className="text-sm text-muted">
                        Chỉ mở trang trải nghiệm công khai trên Give.vn — không chứa thông tin ngân hàng và không phải
                        mã VietQR chuyển khoản.
                      </p>
                    </figcaption>
                  </figure>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 print:hidden">
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    data-demo-dossier-print
                    onClick={() => {
                      if (typeof window !== "undefined" && typeof window.print === "function") {
                        window.print()
                      }
                    }}
                  >
                    <PrinterIcon width={20} height={20} />
                    <span>In / Lưu bản xem trước PDF (A4)</span>
                  </Button>
                  <p className="text-sm text-muted">
                    Chiến dịch thật trên Give.vn xuất tự động bản in A4 &amp; tệp CSV sao kê trực tiếp từ dữ liệu ngân
                    hàng.
                  </p>
                </div>
              </section>

              <Separator />

              {/* Section 4: Standalone 1:1 Matching Impact Certificate (/doi-ung, give-only) & Web Embed Widget */}
              <section aria-labelledby={`${uid}-dossier-s4`} className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 id={`${uid}-dossier-s4`} className="text-base font-semibold text-fg">
                    {isBack
                      ? "4. Tiện ích nhúng trang web"
                      : "4. Chứng nhận tác động đối ứng 1:1 (A4/PDF) & Tiện ích nhúng trang web"}
                  </h4>
                  <Badge tone="warning">{DEMO_SAMPLE_BADGE}</Badge>
                </div>

                <div data-demo-dossier-ecosystem className={cn("grid gap-4", !isBack && "sm:grid-cols-2")}>
                  {!isBack && (
                    <div data-demo-dossier-csr-cert className="min-w-0 space-y-3 rounded-md bg-surface p-4">
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                        <Badge tone="brand" wrap icon={<SparkIcon width={14} height={14} />}>
                          Chứng nhận A4/PDF · /doi-ung
                        </Badge>
                        <InfoTip label="Giải thích Chứng nhận tác động đối ứng 1:1 độc lập trên Give.vn">
                          Chiến dịch có tài trợ đối ứng 1:1 tự động sinh trang chứng nhận in A4/PDF độc lập tại
                          /chien-dich/[slug]/doi-ung, tách bạch khoản doanh nghiệp đã chuyển khớp sao kê với cam kết
                          đang tích lũy và đính kèm mã QR kiểm chứng sổ cái công khai.
                        </InfoTip>
                      </div>
                      <p className="text-base font-semibold text-fg">Chứng nhận tác động đối ứng 1:1 độc lập</p>
                      <p className="text-sm text-muted">
                        Bản chứng nhận chuẩn in A4/PDF tại <span className="font-semibold text-fg">/doi-ung</span> giúp
                        doanh nghiệp lưu hồ sơ ESG và đối chiếu trực tiếp với sao kê ngân hàng của chiến dịch.
                      </p>
                      <dl className="space-y-2 rounded bg-raised p-3 text-sm tabular-nums">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <dt className="text-muted">Đối ứng thực nhận đã khớp sao kê</dt>
                          <dd className="font-semibold text-primary">{formatVnd(overview.sponsorMatchedVnd)}</dd>
                        </div>
                        {simulatorMatch && (
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <dt className="text-muted">Cam kết đợt {ratioLabel} đang tích lũy</dt>
                            <dd className="font-semibold text-fg">
                              {formatVnd(simulatorMatch.matched_commitment_vnd)} /{" "}
                              {formatVnd(simulatorMatch.match_cap_vnd)}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </div>
                  )}

                  <div data-demo-dossier-embed-v2 className="min-w-0 space-y-3 rounded-md bg-surface p-4">
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <Badge tone="info" wrap icon={<CodeIcon width={14} height={14} />}>
                        Tiện ích nhúng trang web · /embed
                      </Badge>
                      <InfoTip label="Giải thích tiện ích nhúng trang web trên Give.vn">
                        Tiện ích nhúng iframe chỉ đọc tại /embed/[slug] và /embed/u/[handle] hỗ trợ giao diện
                        sáng/tối/tự động, chế độ gọn, hiển thị tiến độ đối ứng 1:1, huy hiệu đối soát tự động khi bật và
                        hoàn toàn không đặt cookie theo dõi.
                      </InfoTip>
                    </div>
                    <p className="text-base font-semibold text-fg">Tiện ích nhúng trang web trực tiếp</p>
                    <p className="text-sm text-muted">
                      Nhúng thẻ tiến độ gây quỹ lên website tổ chức, trang nội bộ doanh nghiệp hoặc bài báo với giao
                      diện sáng/tối tự động, chỉ đọc và liên kết thẳng tới sao kê công khai.
                    </p>
                    <div className="space-y-2 rounded bg-raised p-3 text-sm tabular-nums">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-semibold text-fg">{formatVnd(overview.totalResourcesVnd)}</span>
                        <span className="font-semibold text-primary">{goalPct}% mục tiêu</span>
                      </div>
                      <ProgressBar
                        percent={goalPct}
                        label={`Minh họa tiện ích nhúng trang web ${overview.shortTitle}: ${goalPct}%`}
                        size="sm"
                      />
                      <p className="text-sm text-muted">
                        {realtimeSummary.isRealtimeEnabled
                          ? `Đối soát tự động <60 giây (${realtimeSummary.scopeShort}) · Không giữ tiền`
                          : "Sao kê công khai · Không giữ tiền"}
                        {overview.hasSponsorMatch ? " · Đối ứng 1:1" : ""}
                      </p>
                    </div>
                  </div>
                </div>

                <div
                  data-demo-dossier-links
                  className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 text-sm print:hidden"
                >
                  <Link href="/doanh-nghiep" className="inline-flex min-h-11 items-center link">
                    Tài trợ đối ứng cho Doanh nghiệp
                  </Link>
                  <Link href="/de-xuat-csr" className="inline-flex min-h-11 items-center link">
                    Tạo đề xuất đối ứng 1:1 (A4)
                  </Link>
                  <Link href="/tao-chien-dich" className="inline-flex min-h-11 items-center link">
                    Tạo chiến dịch thật miễn phí
                  </Link>
                </div>
              </section>
            </CardContent>
          </Card>
        </ClientTabsContent>
      </ClientTabs>
    </div>
  )
}

/**
 * Thumb-zone sticky mobile bottom CTA bar (`< 1024px`, hidden in print) for `/trai-nghiem`
 * (DOS/Give#761). Displays live funding progress `%` and a primary `"Ủng hộ thử ngay"`
 * button that switches `DemoShowcase` back to the Overview / VietQR simulator tab and
 * jumps smoothly to `#trai-nghiem`. `data-action-bar` activates Give's global
 * `scroll-margin-bottom` keyboard focus clearance (`globals.css`).
 */
export function DemoMobileActionBar({ dataset }: Pick<DemoShowcaseProps, "dataset">) {
  const { overview } = dataset
  const goalPct = progressPercent(overview.totalResourcesVnd, overview.goalVnd)

  return (
    <div
      data-action-bar
      data-demo-mobile-cta
      className="sticky bottom-0 z-30 border-t border-border bg-bg/95 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md lg:hidden print:hidden"
    >
      <div className="container-page flex items-center gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-baseline justify-between gap-2 text-sm tabular-nums">
            <span className="truncate font-bold text-fg">{formatVnd(overview.totalResourcesVnd)}</span>
            <span className="shrink-0 font-semibold text-primary" data-demo-mobile-progress-pct>
              {goalPct}%
            </span>
          </div>
          <ProgressBar percent={goalPct} label={`Tiến độ nguồn lực ${overview.shortTitle}: ${goalPct}%`} size="sm" />
        </div>
        <ButtonLink
          href="#trai-nghiem"
          size="md"
          data-demo-mobile-simulate-cta
          className="shrink-0 whitespace-nowrap"
          onClick={() => {
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent(DEMO_OPEN_SIMULATOR_EVENT))
            }
          }}
        >
          Ủng hộ thử ngay
        </ButtonLink>
      </div>
    </div>
  )
}
