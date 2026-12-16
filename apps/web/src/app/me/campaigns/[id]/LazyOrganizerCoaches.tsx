"use client"

import dynamic from "next/dynamic"

import type { CampaignPreflightAssistantProps } from "@/components/campaign/CampaignPreflightAssistant"
import type { CampaignUpdateAssistantProps } from "@/components/campaign/CampaignUpdateAssistant"
import type { ClosingImpactAssistantProps } from "@/components/campaign/ClosingImpactAssistant"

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

type LoadableWithPreload = {
  preload?: () => Promise<unknown>
  render?: { preload?: () => Promise<unknown> }
}

function warmDynamicCoach(component: unknown, loadChunk: () => Promise<unknown>): Promise<unknown> {
  if (typeof window === "undefined") return Promise.resolve()
  const target = component as LoadableWithPreload | null | undefined
  const loadablePreload =
    typeof target?.preload === "function"
      ? target.preload()
      : typeof target?.render?.preload === "function"
        ? target.render.preload()
        : Promise.resolve()
  return Promise.all([loadChunk(), loadablePreload])
}

/**
 * Warms all three organizer AI coach chunks via real dynamic `import()` (App Router
 * chunk fetch) and Loadable subscription resolution (Vitest `next/dynamic` tests).
 */
export function preloadOrganizerCoaches(): Promise<unknown[]> {
  return Promise.all([
    warmDynamicCoach(LazyCampaignPreflightAssistant, () => import("@/components/campaign/CampaignPreflightAssistant")),
    warmDynamicCoach(LazyCampaignUpdateAssistant, () => import("@/components/campaign/CampaignUpdateAssistant")),
    warmDynamicCoach(LazyClosingImpactAssistant, () => import("@/components/campaign/ClosingImpactAssistant")),
  ])
}
