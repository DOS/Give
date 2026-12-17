import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

const VERCEL_JSON_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "../../vercel.json")

interface VercelConfig {
  $schema?: string
  regions?: string[]
  git?: {
    deploymentEnabled?: Record<string, boolean>
  }
  crons?: Array<{
    path: string
    schedule: string
  }>
}

describe("apps/web/vercel.json configuration (DOS/Give#766)", () => {
  it("pins Vercel Functions to Singapore (sin1) next to Supabase and preserves all 12 cron schedules", () => {
    const raw = readFileSync(VERCEL_JSON_PATH, "utf8")
    const config = JSON.parse(raw) as VercelConfig

    expect(config.$schema).toBe("https://openapi.vercel.sh/vercel.json")
    expect(config.regions).toEqual(["sin1"])
    expect(config.git?.deploymentEnabled).toEqual({
      "**": false,
      main: true,
      dev: true,
    })
    expect(config.crons).toEqual([
      { path: "/api/cron/activate", schedule: "*/5 * * * *" },
      { path: "/api/cron/finalize-ended", schedule: "*/5 * * * *" },
      { path: "/api/cron/reprocess-inbound", schedule: "*/5 * * * *" },
      { path: "/api/cron/remind-unexplained", schedule: "0 2 * * *" },
      { path: "/api/cron/lapse-pledges", schedule: "0 * * * *" },
      { path: "/api/cron/remind-pledges", schedule: "30 * * * *" },
      { path: "/api/cron/remind-closing", schedule: "20 * * * *" },
      { path: "/api/cron/send-outbox", schedule: "* * * * *" },
      { path: "/api/cron/purge-outbox", schedule: "15 3 * * *" },
      { path: "/api/cron/issue-plan-donations", schedule: "10 * * * *" },
      { path: "/api/cron/plan-notices", schedule: "*/10 * * * *" },
      { path: "/api/cron/reconcile-accounts", schedule: "0 19 * * *" },
    ])
  })
})
