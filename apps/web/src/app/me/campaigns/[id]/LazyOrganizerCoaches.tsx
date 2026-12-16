"use client"

import dynamic from "next/dynamic"

import type { CampaignPreflightAssistantProps } from "@/components/campaign/CampaignPreflightAssistant"
import type { CampaignUpdateAssistantProps } from "@/components/campaign/CampaignUpdateAssistant"
import type { ClosingImpactAssistantProps } from "@/components/campaign/ClosingImpactAssistant"
import { preloadDynamic } from "@/lib/preload-dynamic"

export const LazyCampaignPreflightAssistant = dynamic<CampaignPreflightAssistantProps>(
  () => import("@/components/campaign/CampaignPreflightAssistant").then((mod) => mod.CampaignPreflightAssistant),
  {
    ssr: false,
    loading: () => (
      <div
        id="campaign-preflight-assistant"
        role="status"
        aria-live="polite"
        data-preflight-coach-loading
        className="min-w-0 rounded-md border border-border bg-surface p-4 text-sm text-muted sm:p-6"
      >
        Đang tải trợ lý kiểm tra hồ sơ chiến dịch…
      </div>
    ),
  }
)

export const LazyCampaignUpdateAssistant = dynamic<CampaignUpdateAssistantProps>(
  () => import("@/components/campaign/CampaignUpdateAssistant").then((mod) => mod.CampaignUpdateAssistant),
  {
    ssr: false,
    loading: () => (
      <div
        id="campaign-update-assistant"
        role="status"
        aria-live="polite"
        data-update-coach-loading
        className="min-w-0 rounded-md border border-border bg-surface p-4 text-sm text-muted sm:p-6"
      >
        Đang tải trợ lý kiểm tra cập nhật tiến độ…
      </div>
    ),
  }
)

export const LazyClosingImpactAssistant = dynamic<ClosingImpactAssistantProps>(
  () => import("@/components/campaign/ClosingImpactAssistant").then((mod) => mod.ClosingImpactAssistant),
  {
    ssr: false,
    loading: () => (
      <div
        id="closing-impact-assistant"
        role="status"
        aria-live="polite"
        data-closing-coach-loading
        className="max-w-160 min-w-0 rounded-md border border-border bg-surface p-4 text-sm text-muted sm:p-6"
      >
        Đang tải trợ lý báo cáo tổng kết…
      </div>
    ),
  }
)

/**
 * Warms all three organizer AI coach chunks on client idle/intent or in unit
 * tests without bundling them into initial `/me/campaigns/[id]` hydration.
 */
export function preloadOrganizerCoaches(): Promise<unknown[]> {
  return Promise.all([
    preloadDynamic(LazyCampaignPreflightAssistant),
    preloadDynamic(LazyCampaignUpdateAssistant),
    preloadDynamic(LazyClosingImpactAssistant),
  ])
}
