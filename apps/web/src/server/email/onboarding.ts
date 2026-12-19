import "server-only"

import { after } from "next/server"

import { dbAs } from "@/lib/supabase"

/**
 * Non-blocking, fail-open scheduling for one-time Give.vn onboarding emails
 * (DOS/Give#962). Every RPC runs under the caller's own verified JWT via
 * `dbAs(accessToken)` inside Next.js `after()` with a tight 3-second abort
 * signal so login redirects and organizer mutations never wait on or fail
 * because of onboarding email queueing.
 *
 * Pre-migration PostgREST / Postgres missing-function codes (`PGRST202`,
 * `42883`) are silently tolerated so the web app can deploy ahead of or
 * alongside the companion DOS.Me migration.
 */

export const ONBOARDING_RPC_TIMEOUT_MS = 3_000

const MISSING_FUNCTION_CODES = new Set(["PGRST202", "42883"])

type OnboardingRpcName = "enqueue_give_welcome_email" | "enqueue_organizer_welcome_email"

function sanitizeCode(code: unknown): string | undefined {
  return typeof code === "string" && /^[A-Za-z0-9_]{1,32}$/.test(code) ? code : undefined
}

function scheduleOnboardingEmail(accessToken: string, rpcName: OnboardingRpcName): void {
  const token = accessToken.trim()
  if (!token) return
  try {
    after(async () => {
      try {
        const { error } = await dbAs(token).rpc(rpcName).abortSignal(AbortSignal.timeout(ONBOARDING_RPC_TIMEOUT_MS))
        if (error && !MISSING_FUNCTION_CODES.has(error.code ?? "")) {
          console.warn("email.onboarding.enqueue_failed", {
            rpc: rpcName,
            code: sanitizeCode(error.code),
          })
        }
      } catch (error) {
        console.warn("email.onboarding.enqueue_failed", {
          rpc: rpcName,
          error: error instanceof Error ? error.name : "UnknownError",
        })
      }
    })
  } catch (error) {
    console.warn("email.onboarding.schedule_failed", {
      rpc: rpcName,
      error: error instanceof Error ? error.name : "UnknownError",
    })
  }
}

/** Schedules the one-time Give.vn welcome email after OIDC login succeeds. */
export function scheduleGiveWelcomeEmail(accessToken: string): void {
  scheduleOnboardingEmail(accessToken, "enqueue_give_welcome_email")
}

/** Schedules the one-time organizer kickoff guide after campaign/account creation succeeds. */
export function scheduleOrganizerWelcomeEmail(accessToken: string): void {
  scheduleOnboardingEmail(accessToken, "enqueue_organizer_welcome_email")
}
