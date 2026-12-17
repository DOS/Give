import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..")
const VERCEL_JSON_PATH = resolve(REPO_ROOT, "apps/web/vercel.json")
const TURBO_JSON_PATH = resolve(REPO_ROOT, "turbo.json")
const NEXT_CONFIG_PATH = resolve(REPO_ROOT, "apps/web/next.config.ts")
const WORKFLOW_PATH = resolve(REPO_ROOT, ".github/workflows/deploy-vercel-prebuilt.yml")

describe("Vercel prebuilt CI offload and branch whitelist contract (DOS/Give#747)", () => {
  it("pins sin1 region, enforces git.deploymentEnabled whitelist, and preserves all 12 crons in vercel.json", () => {
    const config = JSON.parse(readFileSync(VERCEL_JSON_PATH, "utf8")) as {
      $schema?: string
      regions?: string[]
      git?: { deploymentEnabled?: Record<string, boolean> }
      crons?: Array<{ path: string; schedule: string }>
    }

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

  it("removes server secrets from turbo.json build.env and wires NEXT_DEPLOYMENT_ID", () => {
    const turbo = JSON.parse(readFileSync(TURBO_JSON_PATH, "utf8")) as {
      tasks: { build: { env: string[] } }
    }
    expect(turbo.tasks.build.env).toEqual([
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      "NEXT_PUBLIC_SITE_URL",
      "NEXT_PUBLIC_GA_MEASUREMENT_ID",
      "NEXT_DEPLOYMENT_ID",
      "VERCEL_ENV",
    ])

    const nextConfigSource = readFileSync(NEXT_CONFIG_PATH, "utf8")
    expect(nextConfigSource).toContain(
      "...(process.env.NEXT_DEPLOYMENT_ID ? { deploymentId: process.env.NEXT_DEPLOYMENT_ID } : {}),"
    )
  })

  it("hardens deploy-vercel-prebuilt.yml for public-repo zero-secret dos-ci Stage 1", () => {
    const rawWorkflow = readFileSync(WORKFLOW_PATH, "utf8")
    const workflow = rawWorkflow
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("#"))
      .join("\n")

    expect(workflow).not.toContain("pull_request")
    expect(workflow).toContain(
      "runs-on: ${{ (github.event_name == 'push' || github.event_name == 'workflow_dispatch') && vars.DOS_CI_LIGHT_RUNNER || 'ubuntu-24.04' }}"
    )
    expect(workflow).toContain(
      "runs-on: ${{ (github.event_name == 'push' || github.event_name == 'workflow_dispatch') && vars.DOS_CI_RUNNER || 'ubuntu-24.04' }}"
    )
    expect(workflow).toContain("vars.VERCEL_PREBUILT_BETA_ENABLED == 'true'")
    expect(workflow).toContain("vars.VERCEL_PREBUILT_PROD_ENABLED == 'true'")

    const [stage1, stage2] = workflow.split("\n  deploy:\n")
    expect(stage1).toBeDefined()
    expect(stage2).toBeDefined()
    expect(stage1).not.toMatch(/\bsecrets\./)
    expect(stage1).not.toContain("VERCEL_TOKEN")
    expect(stage2).toContain("runs-on: ubuntu-24.04")
    expect(stage2).toContain("actions/checkout@")
    expect(stage2).toContain("${{ secrets.VERCEL_TOKEN }}")
  })

  it("passes the Python scripts/test_vercel_prebuilt.py unittest suite", () => {
    const args = ["-B", "-m", "unittest", "discover", "-s", "scripts", "-p", "test_*.py"]
    const output = execFileSync("python3", args, {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    })
    expect(output).toBeDefined()
  })
})
