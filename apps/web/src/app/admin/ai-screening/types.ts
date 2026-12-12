import type { ScreeningReport } from "@/lib/ai-screening/types"
import type { CampaignStatus, CampaignType, OrganizerKind, VerificationStatus } from "@/lib/campaigns"
import type { AccountKind, AccountStatus } from "@/lib/receiving-accounts"

/**
 * Client-safe shared types for `/admin/ai-screening` (DOS/Give#556).
 *
 * INVARIANT: Pure TypeScript + client-safe type imports ONLY. NEVER import
 * from `server-only`, `@/server/*`, `@/lib/supabase`, or `./actions`.
 */

export type AdminScreeningActionResult =
  | {
      ok: true
      report: ScreeningReport
      targetLabel: string
      remaining: number
      limit: number
    }
  | {
      ok: false
      error: string
      retryAfterSeconds?: number
    }

export interface QueueCampaignSummary {
  id: string
  slug: string
  title: string
  type: CampaignType
  status: CampaignStatus
  goalAmount: number
  submittedAt: string | null
  organizerDisplayName: string | null
  organizerLegalName: string | null
  organizerKind: OrganizerKind | null
  organizerVerificationStatus: VerificationStatus | null
  phoneMasked: string | null
}

export interface QueueAccountSummary {
  id: string
  bankBin: string | null
  bankLabel: string
  accountNumberMasked: string
  accountName: string | null
  accountKind: AccountKind | null
  verificationStatus: AccountStatus
  createdAt: string
  organizerDisplayName: string | null
  organizerLegalName: string | null
  organizerVerificationStatus: VerificationStatus | null
  nameMatches: boolean
  boundCampaignTitle: string | null
}

export interface QueueReportSummary {
  campaignId: string
  campaignSlug: string | null
  campaignTitle: string | null
  campaignStatus: CampaignStatus | null
  openCount: number
  reasonLabels: string[]
  earliestReportAt: string | null
  organizerDisplayName: string | null
}

export type AdminScreeningTab = "queue" | "lookup" | "assistant"

export type AdminScreeningInitialTarget =
  | { kind: "campaign"; id: string; label: string; slug: string | null }
  | { kind: "account"; id: string; label: string }
  | { kind: "phone"; phone: string }
  | null
