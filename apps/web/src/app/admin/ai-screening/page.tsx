import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { InfoTip } from "@/components/ui/InfoTip"
import { getCachedAdminRoles } from "@/lib/admin-queues"
import { maskBankAccountForDisplay, maskPhoneForDisplay } from "@/lib/ai-screening/types"
import { requireSession } from "@/lib/auth/session"
import { bankLabel } from "@/lib/banks"
import { CAMPAIGN_REPORT_COLUMNS, REPORT_REASON_LABELS, type CampaignReport } from "@/lib/campaign-reports"
import type { CampaignStatus, CampaignType, Db, OrganizerKind, VerificationStatus } from "@/lib/campaigns"
import { isUuid } from "@/lib/ids"
import { accountNameMatches, activeBinding, campaignRefs, listAccountsToReview } from "@/lib/receiving-accounts"
import { dbAs } from "@/lib/supabase"

import { AdminPage } from "../_components/ui"
import {
  runAdHocAdminScreeningAction,
  screenCampaignForAdminAction,
  screenReceivingAccountForAdminAction,
} from "./actions"
import { AiScreeningWorkbench } from "./AiScreeningWorkbench"
import type {
  AdminScreeningInitialTarget,
  AdminScreeningTab,
  QueueAccountSummary,
  QueueCampaignSummary,
  QueueReportSummary,
} from "./types"

export const maxDuration = 90

export const metadata: Metadata = {
  title: "Thẩm định AI & DOSafe",
  robots: { index: false, follow: false },
}

/**
 * Route-scoped A4 portrait print stylesheet for `/admin/ai-screening`
 * (DOS/Give#1357). Kept static and local inside `[data-admin-ai-screening-root]`
 * so `globals.css` stays untouched, unmounts cleanly on navigation, enforces A4
 * portrait margins and dark-on-white ink, hides the `AdminLayout` sidebar, tab
 * navigation chrome, InfoTip triggers, ad-hoc/org-verification/chat forms, and
 * interactive action buttons/links in print, keeps repeating `thead`/`tfoot`
 * and multi-page pagination rules intact, and avoids splitting headings or
 * individual queue items across pages.
 */
const ADMIN_AI_SCREENING_A4_PRINT_CSS = [
  "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }",
  "@media print {",
  "  [data-admin-ai-screening-root] {",
  "    background: #ffffff !important;",
  "    color: #111827 !important;",
  "    -webkit-print-color-adjust: exact;",
  "    print-color-adjust: exact;",
  "  }",
  "  .container-page:has([data-admin-ai-screening-root]) {",
  "    display: block !important;",
  "    max-width: none !important;",
  "    padding-inline: 0 !important;",
  "    padding-block: 0 !important;",
  "  }",
  "  .container-page:has([data-admin-ai-screening-root]) > div:not(:has([data-admin-ai-screening-root])) {",
  "    display: none !important;",
  "  }",
  "  .container-page:has([data-admin-ai-screening-root]) > div:has([data-admin-ai-screening-root]) {",
  "    margin-top: 0 !important;",
  "    width: 100% !important;",
  "  }",
  '  [data-admin-ai-screening-root] div:has(> [role="tablist"]),',
  '  [data-admin-ai-screening-root] [role="tablist"],',
  '  [data-admin-ai-screening-root] [data-slot="infotip"],',
  "  [data-admin-ai-screening-root] [data-assistant-quick-prompts],",
  "  [data-admin-ai-screening-root] form,",
  "  [data-admin-ai-screening-root] button,",
  '  [data-admin-ai-screening-root] a[href="/admin"],',
  '  [data-admin-ai-screening-root] a[href="/admin/accounts"],',
  '  [data-admin-ai-screening-root] a[href="/admin/reports"],',
  '  [data-admin-ai-screening-root] a[href^="/chien-dich/"] {',
  "    display: none !important;",
  "  }",
  "  [data-admin-ai-screening-root] .overflow-x-auto,",
  '  [data-admin-ai-screening-root] [data-slot="table-container"],',
  '  [data-admin-ai-screening-root] [role="tabpanel"],',
  "  [data-admin-ai-screening-root] [data-assistant-transcript] {",
  "    max-height: none !important;",
  "    overflow: visible !important;",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-ai-screening-root] section.card,",
  "  [data-admin-ai-screening-root] ul,",
  "  [data-admin-ai-screening-root] table {",
  "    break-inside: auto !important;",
  "    page-break-inside: auto !important;",
  "  }",
  "  [data-admin-ai-screening-root] table {",
  "    min-width: 0 !important;",
  "    width: 100% !important;",
  "  }",
  "  [data-admin-ai-screening-root] th,",
  "  [data-admin-ai-screening-root] td {",
  "    min-width: 0 !important;",
  "    max-width: none !important;",
  "  }",
  "  [data-admin-ai-screening-root] thead {",
  "    display: table-header-group;",
  "  }",
  "  [data-admin-ai-screening-root] tfoot {",
  "    display: table-footer-group;",
  "  }",
  "  [data-admin-ai-screening-root] h1,",
  "  [data-admin-ai-screening-root] h2,",
  "  [data-admin-ai-screening-root] h3 {",
  "    break-after: avoid;",
  "    page-break-after: avoid;",
  "  }",
  "  [data-admin-ai-screening-root] ul > li,",
  "  [data-admin-ai-screening-root] tr {",
  "    break-inside: avoid;",
  "    page-break-inside: avoid;",
  "  }",
  "}",
].join("\n")

const PENDING_CAMPAIGN_LIMIT = 30
const PENDING_ACCOUNT_LIMIT = 30
const OPEN_REPORT_ROW_LIMIT = 100

interface RawPendingCampaignRow {
  id: string
  slug: string
  type: CampaignType
  status: CampaignStatus
  title: string
  goal_amount: number
  submitted_at: string | null
  organizer: {
    user_id: string
    kind: OrganizerKind
    legal_name: string
    display_name: string
    phone: string | null
    verification_status: VerificationStatus
  } | null
}

interface RawReportedCampaignRow {
  id: string
  slug: string
  title: string
  status: CampaignStatus
  organizer: {
    display_name: string
  } | null
}

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? ""
  return value ?? ""
}

function buildReturnPath(params: {
  campaignId: string | null
  accountId: string | null
  phone: string
  tab: AdminScreeningTab | null
}): string {
  const qs = new URLSearchParams()
  if (params.campaignId) qs.set("campaignId", params.campaignId)
  if (params.accountId) qs.set("accountId", params.accountId)
  if (params.phone) qs.set("phone", params.phone)
  if (params.tab) qs.set("tab", params.tab)
  const query = qs.toString()
  return query ? `/admin/ai-screening?${query}` : "/admin/ai-screening"
}

async function loadPendingCampaigns(db: Db): Promise<QueueCampaignSummary[]> {
  const { data, error } = await db
    .rpc("managed_campaigns")
    .select(
      "id, slug, type, status, title, goal_amount, submitted_at, organizer:organizers(user_id, kind, legal_name, display_name, phone, verification_status)"
    )
    .eq("status", "in_review")
    .order("submitted_at", { ascending: true })
    .limit(PENDING_CAMPAIGN_LIMIT)

  if (error) throw error
  const rows = (data ?? []) as unknown as RawPendingCampaignRow[]
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    type: row.type,
    status: row.status,
    goalAmount: row.goal_amount,
    submittedAt: row.submitted_at,
    organizerDisplayName: row.organizer?.display_name ?? null,
    organizerLegalName: row.organizer?.legal_name ?? null,
    organizerKind: row.organizer?.kind ?? null,
    organizerVerificationStatus: row.organizer?.verification_status ?? null,
    phoneMasked: row.organizer?.phone ? maskPhoneForDisplay(row.organizer.phone) : null,
  }))
}

async function loadPendingAccounts(db: Db): Promise<QueueAccountSummary[]> {
  const accounts = await listAccountsToReview(db, PENDING_ACCOUNT_LIMIT)
  const boundIds = accounts.flatMap((acc) => {
    const holder = activeBinding(acc)
    return holder ? [holder.campaign_id] : []
  })
  const campaignsById = boundIds.length > 0 ? await campaignRefs(db, boundIds).catch(() => new Map()) : new Map()

  return accounts.map((acc) => {
    const holder = activeBinding(acc)
    const boundCampaign = holder ? campaignsById.get(holder.campaign_id) : undefined
    return {
      id: acc.id,
      bankBin: acc.bank_bin,
      bankLabel: bankLabel(acc.bank_bin),
      accountNumberMasked: maskBankAccountForDisplay(acc.account_number),
      accountName: acc.account_name,
      accountKind: acc.account_kind,
      verificationStatus: acc.verification_status,
      createdAt: acc.created_at,
      organizerDisplayName: acc.organizer?.display_name ?? null,
      organizerLegalName: acc.organizer?.legal_name ?? null,
      organizerVerificationStatus: acc.organizer?.verification_status ?? null,
      nameMatches: accountNameMatches(acc.account_name, acc.organizer?.legal_name),
      boundCampaignTitle: boundCampaign?.title ?? null,
    }
  })
}

async function loadOpenCampaignReports(db: Db): Promise<QueueReportSummary[]> {
  const { data, error } = await db
    .from("campaign_reports")
    .select(CAMPAIGN_REPORT_COLUMNS)
    .eq("status", "open")
    .order("created_at", { ascending: true })
    .limit(OPEN_REPORT_ROW_LIMIT)

  if (error) throw error
  const rows = (data ?? []) as unknown as CampaignReport[]
  if (rows.length === 0) return []

  const grouped = new Map<string, { openCount: number; reasons: Set<string>; earliestReportAt: string | null }>()
  for (const row of rows) {
    const current = grouped.get(row.campaign_id) ?? {
      openCount: 0,
      reasons: new Set<string>(),
      earliestReportAt: row.created_at,
    }
    current.openCount += 1
    current.reasons.add(REPORT_REASON_LABELS[row.reason_code] ?? row.reason_code)
    if (row.created_at && (!current.earliestReportAt || row.created_at < current.earliestReportAt)) {
      current.earliestReportAt = row.created_at
    }
    grouped.set(row.campaign_id, current)
  }

  const campaignIds = [...grouped.keys()]
  const campaignsById = new Map<string, RawReportedCampaignRow>()
  try {
    const { data: campRows, error: campErr } = await db
      .rpc("managed_campaigns")
      .select("id, slug, title, status, organizer:organizers(display_name)")
      .in("id", campaignIds)
    if (!campErr && Array.isArray(campRows)) {
      for (const camp of campRows as unknown as RawReportedCampaignRow[]) {
        campaignsById.set(camp.id, camp)
      }
    }
  } catch {
    // Fall back to campaign_id when campaign metadata lookup fails.
  }

  return campaignIds.map((campaignId) => {
    const entry = grouped.get(campaignId)!
    const campaign = campaignsById.get(campaignId)
    return {
      campaignId,
      campaignSlug: campaign?.slug ?? null,
      campaignTitle: campaign?.title ?? null,
      campaignStatus: campaign?.status ?? null,
      openCount: entry.openCount,
      reasonLabels: [...entry.reasons],
      earliestReportAt: entry.earliestReportAt,
      organizerDisplayName: campaign?.organizer?.display_name ?? null,
    }
  })
}

async function resolveSpotlightTarget(
  db: Db,
  params: { campaignId: string | null; accountId: string | null; phone: string },
  loaded: {
    pendingCampaigns: readonly QueueCampaignSummary[]
    pendingAccounts: readonly QueueAccountSummary[]
    openReports: readonly QueueReportSummary[]
  },
  canFinance: boolean
): Promise<AdminScreeningInitialTarget> {
  if (params.campaignId) {
    const inPending = loaded.pendingCampaigns.find((c) => c.id === params.campaignId)
    if (inPending) {
      return { kind: "campaign", id: inPending.id, label: inPending.title, slug: inPending.slug }
    }
    const inReports = loaded.openReports.find((r) => r.campaignId === params.campaignId)
    if (inReports) {
      return {
        kind: "campaign",
        id: inReports.campaignId,
        label: inReports.campaignTitle ?? inReports.campaignId,
        slug: inReports.campaignSlug,
      }
    }
    try {
      const { data, error } = await db
        .rpc("managed_campaigns", { p_campaign_id: params.campaignId })
        .select("id, slug, title")
        .maybeSingle()
      const row = !error && data ? (data as { id: string; slug: string; title: string }) : null
      if (row) return { kind: "campaign", id: row.id, label: row.title, slug: row.slug }
    } catch {
      // Fallback below
    }
    return { kind: "campaign", id: params.campaignId, label: `Chiến dịch ${params.campaignId}`, slug: null }
  }

  if (params.accountId && canFinance) {
    const inPending = loaded.pendingAccounts.find((a) => a.id === params.accountId)
    if (inPending) {
      return {
        kind: "account",
        id: inPending.id,
        label: `${inPending.bankLabel} ${inPending.accountNumberMasked}`,
      }
    }
    try {
      const { data, error } = await db
        .from("receiving_accounts")
        .select("id, bank_bin, account_number")
        .eq("id", params.accountId)
        .maybeSingle()
      const row =
        !error && data ? (data as { id: string; bank_bin: string | null; account_number: string | null }) : null
      if (row) {
        return {
          kind: "account",
          id: row.id,
          label: `${bankLabel(row.bank_bin)} ${maskBankAccountForDisplay(row.account_number)}`,
        }
      }
    } catch {
      // Fallback below
    }
    return { kind: "account", id: params.accountId, label: `Tài khoản ${params.accountId}` }
  }

  if (params.phone) {
    return { kind: "phone", phone: params.phone }
  }

  return null
}

/**
 * Admin 4-Layer AI & DOSafe Screening Workbench (`/admin/ai-screening`, DOS/Give#556).
 *
 * Security invariants:
 * - Strictly `requireSession` + `getCachedAdminRoles` (`roles.moderates || roles.finance`,
 *   else `notFound()` before any queue queries).
 * - Strictly `dbAs(session.accessToken)` ONLY (ZERO `dbService()`).
 * - Preserves reporter anonymity: never queries or renders `reporter_id` or `handled_by`.
 */
export default async function AdminAiScreeningPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
} = {}) {
  const raw = searchParams ? await searchParams : {}
  const rawCampaignId = firstParam(raw.campaignId).trim()
  const rawAccountId = firstParam(raw.accountId).trim()
  const campaignId = isUuid(rawCampaignId) ? rawCampaignId : null
  const accountId = isUuid(rawAccountId) ? rawAccountId : null
  const phone = firstParam(raw.phone).trim().slice(0, 30)
  const rawTab = firstParam(raw.tab).trim()
  const explicitTab: AdminScreeningTab | null =
    rawTab === "queue" || rawTab === "lookup" || rawTab === "assistant" ? rawTab : null

  const returnPath = buildReturnPath({ campaignId, accountId, phone, tab: explicitTab })
  const session = await requireSession(returnPath)
  const roles = await getCachedAdminRoles(session.accessToken)
  if (!roles.moderates && !roles.finance) {
    notFound()
  }

  const db = dbAs(session.accessToken)
  const queueLoadWarnings: string[] = []

  const [pendingCampaigns, pendingAccounts, openReports] = await Promise.all([
    roles.moderates
      ? loadPendingCampaigns(db).catch((e: { code?: string } | null) => {
          console.error("admin ai-screening pending campaigns failed", e?.code ?? "unknown")
          queueLoadWarnings.push("Chưa tải được danh sách chiến dịch chờ duyệt.")
          return [] as QueueCampaignSummary[]
        })
      : Promise.resolve([] as QueueCampaignSummary[]),
    roles.finance
      ? loadPendingAccounts(db).catch((e: { code?: string } | null) => {
          console.error("admin ai-screening pending accounts failed", e?.code ?? "unknown")
          queueLoadWarnings.push("Chưa tải được danh sách tài khoản nhận chờ xác minh.")
          return [] as QueueAccountSummary[]
        })
      : Promise.resolve([] as QueueAccountSummary[]),
    roles.moderates
      ? loadOpenCampaignReports(db).catch((e: { code?: string } | null) => {
          console.error("admin ai-screening open reports failed", e?.code ?? "unknown")
          queueLoadWarnings.push("Chưa tải được danh sách báo cáo chiến dịch đang mở.")
          return [] as QueueReportSummary[]
        })
      : Promise.resolve([] as QueueReportSummary[]),
  ])

  const initialTarget = await resolveSpotlightTarget(
    db,
    { campaignId, accountId, phone },
    { pendingCampaigns, pendingAccounts, openReports },
    roles.finance
  )

  const initialTab: AdminScreeningTab = explicitTab ?? (phone && !campaignId && !accountId ? "lookup" : "queue")

  return (
    <div data-admin-ai-screening-root="" className="min-w-0">
      <style data-admin-ai-screening-print-css="">{ADMIN_AI_SCREENING_A4_PRINT_CSS}</style>
      <AdminPage
        title="Thẩm định AI & DOSafe"
        intro={
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1">
              Đối chiếu 4 lớp (SĐT, tài khoản nhận tiền, người tổ chức và nội dung theo Nghị định 93/2021/NĐ-CP) từ hàng
              chờ thẩm định hoặc tra cứu nhanh.
            </p>
            <InfoTip
              id="admin-ai-screening-rules-info"
              label="Quy định thẩm định AI & DOSafe và phạm vi quyền dữ liệu"
              className="mt-0.5 shrink-0 print:hidden"
            >
              Bàn làm việc kết hợp dữ liệu Give DB theo đúng quyền của bạn, cơ sở dữ liệu cảnh báo lừa đảo DOSafe và
              phân tích AI có cấu trúc. AI &amp; DOSafe chỉ hỗ trợ kiểm duyệt — không tự động từ chối chiến dịch hay
              khóa tài khoản; quyết định cuối cùng thuộc về nhân sự quản trị.
            </InfoTip>
          </div>
        }
      >
        <AiScreeningWorkbench
          canModerate={roles.moderates}
          canFinance={roles.finance}
          initialTab={initialTab}
          initialTarget={initialTarget}
          pendingCampaigns={pendingCampaigns}
          pendingAccounts={pendingAccounts}
          openReports={openReports}
          queueLoadWarnings={queueLoadWarnings}
          screenCampaignAction={screenCampaignForAdminAction}
          screenAccountAction={screenReceivingAccountForAdminAction}
          runAdHocAction={runAdHocAdminScreeningAction}
        />
      </AdminPage>
    </div>
  )
}
