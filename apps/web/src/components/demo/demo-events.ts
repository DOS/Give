import type { DemoProjectSlug, DemoStatementRow } from "@/lib/demo-campaign-shared"

export type DemoTabValue =
  "story" | "simulator" | "updates" | "faqs" | "comments" | "statement" | "disbursements" | "dossier"

export const DEMO_OPEN_SIMULATOR_EVENT = "give:demo-open-simulator"
export const DEMO_SWITCH_TAB_EVENT = "give:demo-switch-tab"
export const DEMO_SIM_ROWS_EVENT = "give:demo-sim-rows"

export interface DemoSwitchTabDetail {
  tab: DemoTabValue
  scrollToShowcase?: boolean
}

export interface DemoSimRowsDetail {
  slug: DemoProjectSlug
  statementRows: readonly DemoStatementRow[]
}

export function dispatchDemoSwitchTab(tab: DemoTabValue, scrollToShowcase = false): void {
  if (typeof window === "undefined") return
  window.dispatchEvent(
    new CustomEvent<DemoSwitchTabDetail>(DEMO_SWITCH_TAB_EVENT, {
      detail: { tab, scrollToShowcase },
    })
  )
  if (scrollToShowcase) {
    const target = document.getElementById("trai-nghiem")
    if (target && typeof target.scrollIntoView === "function") {
      const reducedMotion =
        typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
      target.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" })
    }
  }
}

export function dispatchDemoSimRows(slug: DemoProjectSlug, statementRows: readonly DemoStatementRow[]): void {
  if (typeof window === "undefined") return
  window.dispatchEvent(
    new CustomEvent<DemoSimRowsDetail>(DEMO_SIM_ROWS_EVENT, {
      detail: { slug, statementRows },
    })
  )
}
