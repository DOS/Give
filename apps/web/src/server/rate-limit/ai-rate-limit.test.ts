import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import { deriveImageScanClientKey } from "@/server/ai-screening/image-scanner"
import { deriveScreeningRateLimitKey } from "@/server/ai-screening/rate-limit"
import { deriveAiColumnMapperClientKey } from "@/server/statement-checker/ai-column-mapper"

import {
  AI_DAILY_CAP_DEFAULTS,
  AI_DAILY_CAP_ENV_KEYS,
  AI_DAILY_WINDOW_SECONDS,
  AI_RATE_LIMIT_BUCKET_RE,
  AI_STORE_UNAVAILABLE_RETRY_AFTER_SECONDS,
  buildAiClientRateLimitBucket,
  buildAiGlobalDailyBucket,
  checkAiRateLimitDryRun,
  consumeAiRateLimit,
  createInMemoryAiRateLimitStore,
  createSupabaseAiRateLimitStore,
  resetDefaultInMemoryAiRateLimitStoreForTests,
  resolveAiDailyCap,
  resolveAiRateLimitHmacSecret,
  setAiRateLimitStoreForTests,
  type AiRateLimitStore,
  type SupabaseRpcClientLike,
} from "./ai-rate-limit"

beforeEach(() => {
  setAiRateLimitStoreForTests(null)
  resetDefaultInMemoryAiRateLimitStoreForTests()
})

afterEach(() => {
  setAiRateLimitStoreForTests(null)
  resetDefaultInMemoryAiRateLimitStoreForTests()
  vi.restoreAllMocks()
})

describe("server/rate-limit/ai-rate-limit (DOS/Give#685)", () => {
  it("builds SQL-compliant, privacy-preserving client and global daily bucket names", () => {
    const env = { GIVE_RATE_LIMIT_SECRET: "shared-secret-across-instances" }
    const clientA = buildAiClientRateLimitBucket("image_scan", "ip:203.0.113.42", env)
    const clientB = buildAiClientRateLimitBucket("image_scan", "ip:203.0.113.42", env)
    const otherEndpoint = buildAiClientRateLimitBucket("column_map", "ip:203.0.113.42", env)
    const globalBucket = buildAiGlobalDailyBucket("image_scan")

    expect(clientA).toBe(clientB)
    expect(clientA).not.toBe(otherEndpoint)
    expect(clientA).not.toContain("203.0.113.42")
    expect(clientA).toMatch(/^ai:image_scan:c:[0-9a-f]{32}$/)
    expect(globalBucket).toBe("ai:image_scan:g:day")
    expect(AI_RATE_LIMIT_BUCKET_RE.test(clientA)).toBe(true)
    expect(AI_RATE_LIMIT_BUCKET_RE.test(globalBucket)).toBe(true)
    expect(clientA).not.toBe(globalBucket)
  })

  it("parses and clamps env-overridable daily caps safely", () => {
    expect(resolveAiDailyCap(AI_DAILY_CAP_ENV_KEYS.imageScan, AI_DAILY_CAP_DEFAULTS.imageScan, {})).toBe(150)
    expect(
      resolveAiDailyCap(AI_DAILY_CAP_ENV_KEYS.campaignPreflight, AI_DAILY_CAP_DEFAULTS.campaignPreflight, {})
    ).toBe(300)
    expect(resolveAiDailyCap(AI_DAILY_CAP_ENV_KEYS.receiptReader, AI_DAILY_CAP_DEFAULTS.receiptReader, {})).toBe(300)
    expect(resolveAiDailyCap(AI_DAILY_CAP_ENV_KEYS.updateCoach, AI_DAILY_CAP_DEFAULTS.updateCoach, {})).toBe(400)
    expect(resolveAiDailyCap(AI_DAILY_CAP_ENV_KEYS.impactCoach, AI_DAILY_CAP_DEFAULTS.impactCoach, {})).toBe(200)
    expect(
      resolveAiDailyCap(AI_DAILY_CAP_ENV_KEYS.campaignPreflight, AI_DAILY_CAP_DEFAULTS.campaignPreflight, {
        [AI_DAILY_CAP_ENV_KEYS.campaignPreflight]: "75",
      })
    ).toBe(75)
    expect(
      resolveAiDailyCap(AI_DAILY_CAP_ENV_KEYS.imageScan, 150, {
        [AI_DAILY_CAP_ENV_KEYS.imageScan]: "42",
      })
    ).toBe(42)
    expect(
      resolveAiDailyCap(AI_DAILY_CAP_ENV_KEYS.imageScan, 150, {
        [AI_DAILY_CAP_ENV_KEYS.imageScan]: "9999999",
      })
    ).toBe(100_000)
    expect(
      resolveAiDailyCap(AI_DAILY_CAP_ENV_KEYS.imageScan, 150, {
        [AI_DAILY_CAP_ENV_KEYS.imageScan]: "0",
      })
    ).toBe(150)
    expect(
      resolveAiDailyCap(AI_DAILY_CAP_ENV_KEYS.imageScan, 150, {
        [AI_DAILY_CAP_ENV_KEYS.imageScan]: "-10",
      })
    ).toBe(150)
    expect(
      resolveAiDailyCap(AI_DAILY_CAP_ENV_KEYS.imageScan, 150, {
        [AI_DAILY_CAP_ENV_KEYS.imageScan]: "not-a-number",
      })
    ).toBe(150)
  })

  it("enforces atomic fixed-window semantics: client check never burns global, global check never burns client, dryRun is read-only", async () => {
    let nowMs = 1_770_000_000_000
    const store = createInMemoryAiRateLimitStore(() => nowMs)
    const env = { GIVE_RATE_LIMIT_SECRET: "atomic-test-secret" }

    // Dry run before any hit leaves counters untouched
    const dry0 = await checkAiRateLimitDryRun({
      endpoint: "image_scan",
      clientKey: "client-1",
      clientLimit: 2,
      clientWindowSeconds: 900,
      globalDailyCap: 3,
      env,
      store,
    })
    expect(dry0).toEqual({ allowed: true, scope: "ok", remaining: 2, retryAfterSeconds: 0 })

    // Client 1 uses its 2 slots (global is now 2/3)
    const hit1 = await consumeAiRateLimit({
      endpoint: "image_scan",
      clientKey: "client-1",
      clientLimit: 2,
      clientWindowSeconds: 900,
      globalDailyCap: 3,
      env,
      store,
    })
    expect(hit1).toEqual({ allowed: true, scope: "ok", remaining: 1, retryAfterSeconds: 0 })

    const hit2 = await consumeAiRateLimit({
      endpoint: "image_scan",
      clientKey: "client-1",
      clientLimit: 2,
      clientWindowSeconds: 900,
      globalDailyCap: 3,
      env,
      store,
    })
    expect(hit2).toEqual({ allowed: true, scope: "ok", remaining: 0, retryAfterSeconds: 0 })

    // Client 1 gets rejected repeatedly — MUST NOT burn global's last remaining slot!
    for (let i = 0; i < 5; i += 1) {
      const rejected = await consumeAiRateLimit({
        endpoint: "image_scan",
        clientKey: "client-1",
        clientLimit: 2,
        clientWindowSeconds: 900,
        globalDailyCap: 3,
        env,
        store,
      })
      expect(rejected.allowed).toBe(false)
      if (!rejected.allowed) {
        expect(rejected.scope).toBe("client")
        expect(rejected.retryAfterSeconds).toBeGreaterThan(0)
      }
    }

    // Client 2 still gets the 3rd global slot
    const client2Hit = await consumeAiRateLimit({
      endpoint: "image_scan",
      clientKey: "client-2",
      clientLimit: 2,
      clientWindowSeconds: 900,
      globalDailyCap: 3,
      env,
      store,
    })
    expect(client2Hit).toEqual({ allowed: true, scope: "ok", remaining: 0, retryAfterSeconds: 0 })

    // Client 3 hits global cap — MUST NOT burn client 3's per-client counter!
    const globalBlocked = await consumeAiRateLimit({
      endpoint: "image_scan",
      clientKey: "client-3",
      clientLimit: 2,
      clientWindowSeconds: 900,
      globalDailyCap: 3,
      env,
      store,
    })
    expect(globalBlocked.allowed).toBe(false)
    if (!globalBlocked.allowed) {
      expect(globalBlocked.scope).toBe("global")
      expect(globalBlocked.retryAfterSeconds).toBeGreaterThan(0)
    }

    // Dry run also sees global exhaustion
    const dryExhausted = await checkAiRateLimitDryRun({
      endpoint: "image_scan",
      clientKey: "client-3",
      clientLimit: 2,
      clientWindowSeconds: 900,
      globalDailyCap: 3,
      env,
      store,
    })
    expect(dryExhausted.allowed).toBe(false)
    if (!dryExhausted.allowed) {
      expect(dryExhausted.scope).toBe("global")
    }

    // Advance past UTC day boundary -> global resets cleanly and Client 3 has full quota
    nowMs += AI_DAILY_WINDOW_SECONDS * 1000
    const nextDay = await consumeAiRateLimit({
      endpoint: "image_scan",
      clientKey: "client-3",
      clientLimit: 2,
      clientWindowSeconds: 900,
      globalDailyCap: 3,
      env,
      store,
    })
    expect(nextDay).toEqual({ allowed: true, scope: "ok", remaining: 1, retryAfterSeconds: 0 })
  })

  it("enforces cross-instance counters across two simulated serverless instances sharing one store", async () => {
    const sharedStore = createInMemoryAiRateLimitStore(() => 1_770_000_000_000)
    const instanceAEnv = { GIVE_RATE_LIMIT_SECRET: "prod-shared-secret" }
    const instanceBEnv = { GIVE_RATE_LIMIT_SECRET: "prod-shared-secret" }

    // 3 hits on Instance A + 2 hits on Instance B for the same IP reach the 5-req per-client cap
    for (let i = 0; i < 3; i += 1) {
      const res = await consumeAiRateLimit({
        endpoint: "image_scan",
        clientKey: "ip:203.0.113.10",
        clientLimit: 5,
        clientWindowSeconds: 900,
        globalDailyCap: 6,
        env: instanceAEnv,
        store: sharedStore,
      })
      expect(res.allowed).toBe(true)
    }

    for (let i = 0; i < 2; i += 1) {
      const res = await consumeAiRateLimit({
        endpoint: "image_scan",
        clientKey: "ip:203.0.113.10",
        clientLimit: 5,
        clientWindowSeconds: 900,
        globalDailyCap: 6,
        env: instanceBEnv,
        store: sharedStore,
      })
      expect(res.allowed).toBe(true)
    }

    // 6th hit on Instance A is immediately blocked by shared client counter
    const blockedClient = await consumeAiRateLimit({
      endpoint: "image_scan",
      clientKey: "ip:203.0.113.10",
      clientLimit: 5,
      clientWindowSeconds: 900,
      globalDailyCap: 6,
      env: instanceAEnv,
      store: sharedStore,
    })
    expect(blockedClient.allowed).toBe(false)
    if (!blockedClient.allowed) {
      expect(blockedClient.scope).toBe("client")
    }

    // Another IP uses the 6th global slot on Instance B
    const lastGlobal = await consumeAiRateLimit({
      endpoint: "image_scan",
      clientKey: "ip:198.51.100.20",
      clientLimit: 5,
      clientWindowSeconds: 900,
      globalDailyCap: 6,
      env: instanceBEnv,
      store: sharedStore,
    })
    expect(lastGlobal.allowed).toBe(true)

    // Third IP on Instance A is blocked by the shared global daily cap
    const blockedGlobal = await consumeAiRateLimit({
      endpoint: "image_scan",
      clientKey: "ip:198.51.100.30",
      clientLimit: 5,
      clientWindowSeconds: 900,
      globalDailyCap: 6,
      env: instanceAEnv,
      store: sharedStore,
    })
    expect(blockedGlobal.allowed).toBe(false)
    if (!blockedGlobal.allowed) {
      expect(blockedGlobal.scope).toBe("global")
    }
  })

  it("calls give.consume_ai_rate_limit with exact SQL RPC parameter names and normalizes array/object rows", async () => {
    const rpcSpy = vi.fn<SupabaseRpcClientLike["rpc"]>()
    const store = createSupabaseAiRateLimitStore({
      clientFactory: () => ({ rpc: rpcSpy }),
    })

    // 1. Array row response (standard PostgREST RETURNS TABLE format)
    rpcSpy.mockResolvedValueOnce({
      data: [{ allowed: true, scope: "ok", remaining: 4, retry_after_seconds: 0 }],
      error: null,
    })

    const okRes = await store.consume({
      clientBucket: "ai:image_scan:c:0123456789abcdef0123456789abcdef",
      clientLimit: 5,
      clientWindowSeconds: 900,
      globalBucket: "ai:image_scan:g:day",
      globalLimit: 150,
      globalWindowSeconds: 86_400,
      dryRun: false,
    })
    expect(okRes).toEqual({ allowed: true, scope: "ok", remaining: 4, retryAfterSeconds: 0 })
    expect(rpcSpy).toHaveBeenCalledWith("consume_ai_rate_limit", {
      p_client_bucket: "ai:image_scan:c:0123456789abcdef0123456789abcdef",
      p_client_limit: 5,
      p_client_window_seconds: 900,
      p_global_bucket: "ai:image_scan:g:day",
      p_global_limit: 150,
      p_global_window_seconds: 86_400,
      p_dry_run: false,
    })

    // 2. Single-row object response (global rejection)
    rpcSpy.mockResolvedValueOnce({
      data: { allowed: false, scope: "global", remaining: 0, retry_after_seconds: 3600 },
      error: null,
    })
    const globalRes = await store.consume({
      clientBucket: "ai:column_map:c:abcdef0123456789abcdef0123456789",
      clientLimit: 5,
      clientWindowSeconds: 900,
      globalBucket: "ai:column_map:g:day",
      globalLimit: 200,
      dryRun: true,
    })
    expect(globalRes).toEqual({ allowed: false, scope: "global", remaining: 0, retryAfterSeconds: 3600 })

    // 3. RPC error -> store_unavailable
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    rpcSpy.mockResolvedValueOnce({
      data: null,
      error: { code: "42883", message: "function consume_ai_rate_limit does not exist" },
    })
    const errRes = await store.consume({
      clientBucket: "ai:image_scan:c:0123456789abcdef0123456789abcdef",
      clientLimit: 5,
      clientWindowSeconds: 900,
    })
    expect(errRes).toEqual({
      allowed: false,
      scope: "store_unavailable",
      remaining: 0,
      retryAfterSeconds: AI_STORE_UNAVAILABLE_RETRY_AFTER_SECONDS,
    })
    expect(errorSpy).toHaveBeenCalled()
  })

  it("fails closed in VERCEL_ENV=production/preview when service-role creds are missing or RPC fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    // Missing SUPABASE_SERVICE_ROLE_KEY in production -> fail closed!
    const missingCredsProd = await consumeAiRateLimit({
      endpoint: "image_scan",
      clientKey: "client-prod",
      clientLimit: 5,
      clientWindowSeconds: 900,
      globalDailyCap: 150,
      failClosedOnStoreError: true,
      env: {
        VERCEL_ENV: "production",
        GIVE_RATE_LIMIT_SECRET: "prod-hmac-secret",
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      },
    })
    expect(missingCredsProd).toEqual({
      allowed: false,
      scope: "store_unavailable",
      remaining: 0,
      retryAfterSeconds: AI_STORE_UNAVAILABLE_RETRY_AFTER_SECONDS,
    })

    // Missing SUPABASE_SERVICE_ROLE_KEY in preview -> fail closed!
    const missingCredsPreview = await consumeAiRateLimit({
      endpoint: "column_map",
      clientKey: "client-preview",
      clientLimit: 5,
      clientWindowSeconds: 900,
      globalDailyCap: 200,
      failClosedOnStoreError: true,
      env: { VERCEL_ENV: "preview", NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co" },
    })
    expect(missingCredsPreview).toEqual({
      allowed: false,
      scope: "store_unavailable",
      remaining: 0,
      retryAfterSeconds: AI_STORE_UNAVAILABLE_RETRY_AFTER_SECONDS,
    })

    // Throwing store in production with failClosedOnStoreError: true -> fail closed!
    const throwingStore: AiRateLimitStore = {
      async consume() {
        throw new Error("connection refused")
      },
    }
    const rpcThrowProd = await consumeAiRateLimit({
      endpoint: "public_screening",
      clientKey: "client-prod",
      clientLimit: 6,
      clientWindowSeconds: 900,
      globalDailyCap: 300,
      failClosedOnStoreError: true,
      env: { VERCEL_ENV: "production", GIVE_RATE_LIMIT_SECRET: "prod-hmac-secret" },
      store: throwingStore,
    })
    expect(rpcThrowProd).toEqual({
      allowed: false,
      scope: "store_unavailable",
      remaining: 0,
      retryAfterSeconds: AI_STORE_UNAVAILABLE_RETRY_AFTER_SECONDS,
    })

    // Opt-in failClosedOnStoreError: false falls back to in-memory
    const fallbackAllowed = await consumeAiRateLimit({
      endpoint: "admin_screening",
      clientKey: "admin-1",
      clientLimit: 60,
      clientWindowSeconds: 3600,
      failClosedOnStoreError: false,
      env: { VERCEL_ENV: "production", GIVE_RATE_LIMIT_SECRET: "prod-hmac-secret" },
      store: throwingStore,
    })
    expect(fallbackAllowed).toEqual({ allowed: true, scope: "ok", remaining: 59, retryAfterSeconds: 0 })
    expect(errorSpy).toHaveBeenCalled()
  })

  it("derives identical cross-instance client buckets in VERCEL_ENV=preview via SUPABASE_SERVICE_ROLE_KEY", () => {
    const previewServiceKey = "preview-shared-service-role-key"
    const instanceAEnv = {
      VERCEL_ENV: "preview",
      SUPABASE_SERVICE_ROLE_KEY: previewServiceKey,
    }
    const instanceBEnv = {
      VERCEL_ENV: "preview",
      SUPABASE_SERVICE_ROLE_KEY: previewServiceKey,
    }
    const headers = new Headers({ "x-vercel-forwarded-for": "203.0.113.77" })

    expect(resolveAiRateLimitHmacSecret(instanceAEnv)).toBe(previewServiceKey)
    expect(resolveAiRateLimitHmacSecret(instanceBEnv)).toBe(previewServiceKey)

    // Compare against explicit secretOverride to prove determinism across separate processes
    const screeningKeyA = deriveScreeningRateLimitKey("public", { headers, env: instanceAEnv })
    const screeningKeyExplicit = deriveScreeningRateLimitKey("public", {
      headers,
      secretOverride: previewServiceKey,
    })
    expect(screeningKeyA).toBe(screeningKeyExplicit)
    expect(buildAiClientRateLimitBucket("public_screening", screeningKeyA, instanceAEnv)).toBe(
      buildAiClientRateLimitBucket("public_screening", screeningKeyExplicit, instanceBEnv)
    )

    const imageKeyA = deriveImageScanClientKey(headers, undefined, instanceAEnv)
    const imageKeyExplicit = deriveImageScanClientKey(headers, previewServiceKey)
    expect(imageKeyA).toBe(imageKeyExplicit)
    expect(buildAiClientRateLimitBucket("image_scan", imageKeyA, instanceAEnv)).toBe(
      buildAiClientRateLimitBucket("image_scan", imageKeyExplicit, instanceBEnv)
    )

    const columnMapKeyA = deriveAiColumnMapperClientKey(headers, undefined, instanceAEnv)
    const columnMapKeyExplicit = deriveAiColumnMapperClientKey(headers, previewServiceKey)
    expect(columnMapKeyA).toBe(columnMapKeyExplicit)
    expect(buildAiClientRateLimitBucket("column_map", columnMapKeyA, instanceAEnv)).toBe(
      buildAiClientRateLimitBucket("column_map", columnMapKeyExplicit, instanceBEnv)
    )
  })

  it("logs an error and fails closed in VERCEL_ENV=production when GIVE_RATE_LIMIT_SECRET is missing", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    const storeConsumeSpy = vi.fn<AiRateLimitStore["consume"]>()
    const store: AiRateLimitStore = { consume: storeConsumeSpy }

    const decision = await consumeAiRateLimit({
      endpoint: "image_scan",
      clientKey: "client-prod-no-secret",
      clientLimit: 5,
      clientWindowSeconds: 900,
      globalDailyCap: 150,
      failClosedOnStoreError: true,
      env: {
        VERCEL_ENV: "production",
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: "srv-key-present-but-hmac-secret-missing",
      },
      store,
    })

    expect(decision).toEqual({
      allowed: false,
      scope: "store_unavailable",
      remaining: 0,
      retryAfterSeconds: AI_STORE_UNAVAILABLE_RETRY_AFTER_SECONDS,
    })
    expect(storeConsumeSpy).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledWith(
      "ai rate limit: GIVE_RATE_LIMIT_SECRET is missing in production",
      expect.objectContaining({ endpoint: "image_scan" })
    )
  })

  it("enforces SQL upper bounds and rejects mismatched globalBucket/globalLimit pairs", async () => {
    const store = createInMemoryAiRateLimitStore(() => 1_770_000_000_000)
    const validClientBucket = "ai:image_scan:c:0123456789abcdef0123456789abcdef"
    const validGlobalBucket = "ai:image_scan:g:day"

    await expect(
      store.consume({
        clientBucket: validClientBucket,
        clientLimit: 100_001,
        clientWindowSeconds: 900,
      })
    ).rejects.toThrow(/Invalid client rate limit/)

    await expect(
      store.consume({
        clientBucket: validClientBucket,
        clientLimit: 5,
        clientWindowSeconds: AI_DAILY_WINDOW_SECONDS + 1,
      })
    ).rejects.toThrow(/Invalid client rate limit window/)

    await expect(
      store.consume({
        clientBucket: validClientBucket,
        clientLimit: 5,
        clientWindowSeconds: 900,
        globalBucket: validGlobalBucket,
        globalLimit: 100_001,
      })
    ).rejects.toThrow(/Invalid global rate limit/)

    await expect(
      store.consume({
        clientBucket: validClientBucket,
        clientLimit: 5,
        clientWindowSeconds: 900,
        globalBucket: validGlobalBucket,
        globalLimit: 150,
        globalWindowSeconds: AI_DAILY_WINDOW_SECONDS + 1,
      })
    ).rejects.toThrow(/Invalid global rate limit window/)

    await expect(
      store.consume({
        clientBucket: validClientBucket,
        clientLimit: 5,
        clientWindowSeconds: 900,
        globalBucket: validGlobalBucket,
        globalLimit: null,
      })
    ).rejects.toThrow(/both be provided or both omitted/)

    await expect(
      store.consume({
        clientBucket: validClientBucket,
        clientLimit: 5,
        clientWindowSeconds: 900,
        globalBucket: null,
        globalLimit: 150,
      })
    ).rejects.toThrow(/both be provided or both omitted/)
  })
})
