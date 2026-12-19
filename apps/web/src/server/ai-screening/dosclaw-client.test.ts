import { generateKeyPairSync, verify } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  buildDosClawClientAssertionJwt,
  clearDosClawTokenCache,
  createDosClawSession,
  DEFAULT_DOSCLAW_API_BASE_URL,
  diagnoseDosClawReadiness,
  DOSCLAW_BUFFERED_TURN_TIMEOUT_MS,
  DOSCLAW_DEFAULT_TIMEOUT_MS,
  DOSCLAW_JWT_CLIENT_ASSERTION_TYPE,
  DOSCLAW_MAX_AGENT_USER_LENGTH,
  DOSCLAW_MAX_HISTORY_MESSAGES,
  DOSCLAW_MAX_MESSAGE_BYTES,
  DOSCLAW_MIN_SESSION_SECRET_LENGTH,
  DOSCLAW_STREAM_TIMEOUT_MS,
  DOSCLAW_TOKEN_REFRESH_SKEW_MS,
  encodeDosClawPathSegment,
  exchangeDosClawToken,
  getDosClawSessionEvents,
  interruptDosClawRun,
  invokeDosClawBufferedTurn,
  isValidDosClawAgentApiKey,
  isValidDosClawAgentUuid,
  parseDosClawConfig,
  parseRetryAfterSeconds,
  resolveDosClawBaseUrl,
  streamDosClawTurn,
  type DosClawAgentApiKeyConfig,
  type DosClawAppOAuthConfig,
  type DosClawReadinessReport,
  type DosClawStreamEvent,
} from "./dosclaw-client"

const TEST_P256_KEYS = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
const TEST_P256_PRIVATE_PEM = TEST_P256_KEYS.privateKey.export({ type: "pkcs8", format: "pem" }).toString()
const TEST_P256_PUBLIC_KEY = TEST_P256_KEYS.publicKey

const TEST_P384_PRIVATE_PEM = generateKeyPairSync("ec", { namedCurve: "secp384r1" })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString()

const TEST_RSA_PRIVATE_PEM = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString()

const TEST_AGENT_UUID = "11111111-2222-4333-8444-555555555555"
const TEST_AGENT_API_KEY = `dos_ag_0123456789abcdef_${"a1b2c3d4e5f6".repeat(4)}`

function makeValidEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    DOSCLAW_API_BASE_URL: "https://beta-api.dos.ai",
    DOSCLAW_APP_ID: "app_give_screening",
    DOSCLAW_KEY_ID: "kid_give_2026_01",
    DOSCLAW_PRIVATE_KEY_PEM: TEST_P256_PRIVATE_PEM,
    DOSCLAW_GRANT_ID: "grt_give_001",
    DOSCLAW_AGENT_ID: "agt_give_auditor",
    ...overrides,
  }
}

function makeAgentApiKeyEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    DOSCLAW_AGENT_API_KEY: TEST_AGENT_API_KEY,
    DOSCLAW_AGENT_ID: TEST_AGENT_UUID,
    ...overrides,
  }
}

function makeConfig(overrides: Partial<DosClawAppOAuthConfig> = {}): DosClawAppOAuthConfig {
  const parsed = parseDosClawConfig(makeValidEnv())
  if (!parsed || parsed.authMode !== "app_oauth") throw new Error("Expected valid app_oauth test config")
  return { ...parsed, ...overrides }
}

function makeAgentApiKeyConfig(overrides: Partial<DosClawAgentApiKeyConfig> = {}): DosClawAgentApiKeyConfig {
  const parsed = parseDosClawConfig(makeAgentApiKeyEnv())
  if (!parsed || parsed.authMode !== "agent_api_key") throw new Error("Expected valid agent_api_key test config")
  return { ...parsed, ...overrides }
}

function makeSseResponse(chunks: readonly string[], init: ResponseInit = { status: 200 }): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    },
  })
  return new Response(stream, {
    ...init,
    headers: {
      "content-type": "text/event-stream",
      ...(init.headers ?? {}),
    },
  })
}

beforeEach(() => {
  clearDosClawTokenCache()
})

afterEach(() => {
  clearDosClawTokenCache()
  vi.restoreAllMocks()
})

describe("dosclaw-client", () => {
  describe("SSRF base URL and path segment validation", () => {
    it("allows strictly https://*.dos.ai URLs and rejects all SSRF / invalid hosts", () => {
      expect(resolveDosClawBaseUrl()).toBe(DEFAULT_DOSCLAW_API_BASE_URL)
      expect(resolveDosClawBaseUrl("https://api.dos.ai/")).toBe("https://api.dos.ai")
      expect(resolveDosClawBaseUrl("https://beta-api.dos.ai")).toBe("https://beta-api.dos.ai")
      expect(resolveDosClawBaseUrl("https://sub.beta-api.dos.ai:443/")).toBe("https://sub.beta-api.dos.ai")

      const rejectedUrls = [
        "",
        "   ",
        "http://api.dos.ai",
        "ftp://api.dos.ai",
        "https://dos.ai",
        "https://evil-dos.ai",
        "https://dos.ai.evil.com",
        "https://api.dos.ai.",
        "https://-bad.dos.ai",
        "https://user:pass@api.dos.ai",
        "https://token@api.dos.ai",
        "https://api.dos.ai?foo=bar",
        "https://api.dos.ai#frag",
        "https://api.dos.ai:8443",
        "https://localhost",
        "https://127.0.0.1",
        "https://169.254.169.254",
        "https://10.0.0.1",
        "https://172.16.0.1",
        "https://192.168.1.1",
        "https://100.64.0.1",
        "https://[::1]",
        "https://api.dos.ai/../secret",
      ]

      for (const bad of rejectedUrls) {
        expect(resolveDosClawBaseUrl(bad), `Expected ${bad} to be rejected`).toBeNull()
      }
    })

    it("rejects path traversal and control characters in path segments", () => {
      expect(encodeDosClawPathSegment("agt_give_auditor")).toBe("agt_give_auditor")
      expect(encodeDosClawPathSegment("ses_abc123-def")).toBe("ses_abc123-def")

      expect(encodeDosClawPathSegment("")).toBeNull()
      expect(encodeDosClawPathSegment("..")).toBeNull()
      expect(encodeDosClawPathSegment("../admin")).toBeNull()
      expect(encodeDosClawPathSegment("agt/evil")).toBeNull()
      expect(encodeDosClawPathSegment("agt\\evil")).toBeNull()
      expect(encodeDosClawPathSegment("agt?x=1")).toBeNull()
      expect(encodeDosClawPathSegment("agt#frag")).toBeNull()
      expect(encodeDosClawPathSegment("agt\nnewline")).toBeNull()
      expect(encodeDosClawPathSegment("agt\x00null")).toBeNull()
    })

    it("fails closed in invokeDosClawBufferedTurn without calling fetch on SSRF URL or traversal agentId", async () => {
      const neverFetch = vi.fn<typeof fetch>()

      const badUrlRes = await invokeDosClawBufferedTurn(makeConfig({ baseUrl: "https://169.254.169.254" }), "hello", {
        fetchImpl: neverFetch,
      })
      expect(badUrlRes).toEqual({ status: "error", errorCode: "invalid_base_url" })

      const badAgentRes = await invokeDosClawBufferedTurn(makeConfig({ agentId: "../other-agent" }), "hello", {
        fetchImpl: neverFetch,
      })
      expect(badAgentRes).toEqual({ status: "error", errorCode: "invalid_agent_id" })

      expect(neverFetch).not.toHaveBeenCalled()
    })
  })

  describe("parseDosClawConfig", () => {
    it("parses complete env config with escaped newline PEM and optional sub_org", () => {
      const escapedPem = TEST_P256_PRIVATE_PEM.replaceAll("\n", "\\n")
      const config = parseDosClawConfig(
        makeValidEnv({
          DOSCLAW_API_BASE_URL: undefined,
          DOSCLAW_PRIVATE_KEY_PEM: escapedPem,
          DOSCLAW_SUB_ORG: "org_tenant_vn",
        })
      )

      expect(config).not.toBeNull()
      expect(config?.authMode).toBe("app_oauth")
      if (!config || config.authMode !== "app_oauth") return
      expect(config.baseUrl).toBe(DEFAULT_DOSCLAW_API_BASE_URL)
      expect(config.appId).toBe("app_give_screening")
      expect(config.keyId).toBe("kid_give_2026_01")
      expect(config.grantId).toBe("grt_give_001")
      expect(config.agentId).toBe("agt_give_auditor")
      expect(config.subOrg).toBe("org_tenant_vn")
    })

    it("returns null cleanly on missing vars, bad URL, traversal agentId, or non-P-256 keys", () => {
      expect(parseDosClawConfig({})).toBeNull()
      expect(parseDosClawConfig(makeValidEnv({ DOSCLAW_APP_ID: "" }))).toBeNull()
      expect(parseDosClawConfig(makeValidEnv({ DOSCLAW_KEY_ID: undefined }))).toBeNull()
      expect(parseDosClawConfig(makeValidEnv({ DOSCLAW_GRANT_ID: "   " }))).toBeNull()
      expect(parseDosClawConfig(makeValidEnv({ DOSCLAW_AGENT_ID: "../bad" }))).toBeNull()
      expect(parseDosClawConfig(makeValidEnv({ DOSCLAW_API_BASE_URL: "http://api.dos.ai" }))).toBeNull()
      expect(parseDosClawConfig(makeValidEnv({ DOSCLAW_PRIVATE_KEY_PEM: "not-a-pem" }))).toBeNull()
      expect(parseDosClawConfig(makeValidEnv({ DOSCLAW_PRIVATE_KEY_PEM: TEST_P384_PRIVATE_PEM }))).toBeNull()
      expect(parseDosClawConfig(makeValidEnv({ DOSCLAW_PRIVATE_KEY_PEM: TEST_RSA_PRIVATE_PEM }))).toBeNull()
    })
  })

  describe("diagnoseDosClawReadiness", () => {
    const VALID_SESSION_SECRET = "give_prod_session_secret_at_least_32_characters_long_2026"

    it("reports ready=true and mode=dosclaw for valid Production and Beta configurations", () => {
      expect(DOSCLAW_MIN_SESSION_SECRET_LENGTH).toBe(32)

      const prodReport: DosClawReadinessReport = diagnoseDosClawReadiness(
        makeValidEnv({
          DOSCLAW_API_BASE_URL: "https://api.dos.ai",
          GIVE_ASSISTANT_SESSION_SECRET: VALID_SESSION_SECRET,
        })
      )
      expect(prodReport).toEqual({
        mode: "dosclaw",
        authMode: "app_oauth",
        ready: true,
        sessionSecretReady: true,
        missing: [],
        invalid: [],
        zeroAiGatewaySpend: true,
      })

      const escapedPem = TEST_P256_PRIVATE_PEM.replaceAll("\n", "\\n")
      const betaReport = diagnoseDosClawReadiness(
        makeValidEnv({
          DOSCLAW_API_BASE_URL: "https://beta-api.dos.ai",
          DOSCLAW_PRIVATE_KEY_PEM: escapedPem,
          DOSCLAW_SUB_ORG: "org_give_beta",
          GIVE_ASSISTANT_SESSION_SECRET: "x".repeat(32),
        })
      )
      expect(betaReport).toEqual({
        mode: "dosclaw",
        authMode: "app_oauth",
        ready: true,
        sessionSecretReady: true,
        missing: [],
        invalid: [],
        zeroAiGatewaySpend: true,
      })
    })

    it("reports missing vars and deterministic_fallback when DOSCLAW_* or session secret are unset", () => {
      const emptyReport = diagnoseDosClawReadiness({})
      expect(emptyReport).toEqual({
        mode: "deterministic_fallback",
        authMode: "unconfigured",
        ready: false,
        sessionSecretReady: false,
        missing: ["DOSCLAW_AGENT_API_KEY", "DOSCLAW_AGENT_ID", "GIVE_ASSISTANT_SESSION_SECRET"],
        invalid: [],
        zeroAiGatewaySpend: true,
      })

      const preCutoverProdReport = diagnoseDosClawReadiness({
        GIVE_ASSISTANT_SESSION_SECRET: VALID_SESSION_SECRET,
      })
      expect(preCutoverProdReport).toEqual({
        mode: "deterministic_fallback",
        authMode: "unconfigured",
        ready: false,
        sessionSecretReady: true,
        missing: ["DOSCLAW_AGENT_API_KEY", "DOSCLAW_AGENT_ID"],
        invalid: [],
        zeroAiGatewaySpend: true,
      })
    })

    it("classifies non-HTTPS or disallowed host, malformed PEM, bad agentId, and short secret as invalid", () => {
      const httpHostReport = diagnoseDosClawReadiness(
        makeValidEnv({
          DOSCLAW_API_BASE_URL: "http://api.dos.ai",
          GIVE_ASSISTANT_SESSION_SECRET: VALID_SESSION_SECRET,
        })
      )
      expect(httpHostReport).toEqual({
        mode: "deterministic_fallback",
        authMode: "app_oauth",
        ready: false,
        sessionSecretReady: true,
        missing: [],
        invalid: ["DOSCLAW_API_BASE_URL"],
        zeroAiGatewaySpend: true,
      })

      const disallowedHostReport = diagnoseDosClawReadiness(
        makeValidEnv({
          DOSCLAW_API_BASE_URL: "https://api.evil-example.com",
          GIVE_ASSISTANT_SESSION_SECRET: VALID_SESSION_SECRET,
        })
      )
      expect(disallowedHostReport.invalid).toEqual(["DOSCLAW_API_BASE_URL"])
      expect(disallowedHostReport.ready).toBe(false)

      for (const badPem of [
        "not-a-pem-at-all",
        "-----BEGIN PRIVATE KEY-----\ncorrupted_base64_payload\n-----END PRIVATE KEY-----",
        TEST_P384_PRIVATE_PEM,
        TEST_RSA_PRIVATE_PEM,
      ]) {
        const pemReport = diagnoseDosClawReadiness(
          makeValidEnv({
            DOSCLAW_PRIVATE_KEY_PEM: badPem,
            GIVE_ASSISTANT_SESSION_SECRET: VALID_SESSION_SECRET,
          })
        )
        expect(pemReport.invalid).toEqual(["DOSCLAW_PRIVATE_KEY_PEM"])
        expect(pemReport.ready).toBe(false)
        expect(pemReport.mode).toBe("deterministic_fallback")
      }

      const shortSecretReport = diagnoseDosClawReadiness(
        makeValidEnv({
          GIVE_ASSISTANT_SESSION_SECRET: "short_secret_31_chars_123456789",
        })
      )
      expect(shortSecretReport).toEqual({
        mode: "deterministic_fallback",
        authMode: "app_oauth",
        ready: false,
        sessionSecretReady: false,
        missing: [],
        invalid: ["GIVE_ASSISTANT_SESSION_SECRET"],
        zeroAiGatewaySpend: true,
      })

      const multiInvalidReport = diagnoseDosClawReadiness({
        DOSCLAW_API_BASE_URL: "https://169.254.169.254",
        DOSCLAW_APP_ID: "bad\napp",
        DOSCLAW_KEY_ID: "bad\x00key",
        DOSCLAW_PRIVATE_KEY_PEM: "malformed-key-material",
        DOSCLAW_GRANT_ID: "bad\rgrant",
        DOSCLAW_AGENT_ID: "../traversal-agent",
        DOSCLAW_SUB_ORG: "bad\nsuborg",
        GIVE_ASSISTANT_SESSION_SECRET: "too-short",
      })
      expect(multiInvalidReport).toEqual({
        mode: "deterministic_fallback",
        authMode: "app_oauth",
        ready: false,
        sessionSecretReady: false,
        missing: [],
        invalid: [
          "DOSCLAW_API_BASE_URL",
          "DOSCLAW_APP_ID",
          "DOSCLAW_KEY_ID",
          "DOSCLAW_PRIVATE_KEY_PEM",
          "DOSCLAW_GRANT_ID",
          "DOSCLAW_AGENT_ID",
          "DOSCLAW_SUB_ORG",
          "GIVE_ASSISTANT_SESSION_SECRET",
        ],
        zeroAiGatewaySpend: true,
      })
    })

    it("never leaks any raw env value, PEM content, or secret substring into JSON.stringify(report)", () => {
      const canaries = [
        "CANARY_SECRET_SESSION_TOKEN_VALUE_998877665544332211",
        "CANARY_PRIVATE_KEY_PAYLOAD_MARKER_ABCDEF123456",
        "CANARY_APP_ID_VALUE",
        "CANARY_KEY_ID_VALUE",
        "CANARY_GRANT_ID_VALUE",
        "CANARY_AGENT_ID_VALUE",
      ]

      const validReportJson = JSON.stringify(
        diagnoseDosClawReadiness({
          DOSCLAW_API_BASE_URL: "https://api.dos.ai",
          DOSCLAW_APP_ID: canaries[2],
          DOSCLAW_KEY_ID: canaries[3],
          DOSCLAW_PRIVATE_KEY_PEM: TEST_P256_PRIVATE_PEM,
          DOSCLAW_GRANT_ID: canaries[4],
          DOSCLAW_AGENT_ID: canaries[5],
          GIVE_ASSISTANT_SESSION_SECRET: canaries[0],
        })
      )
      const invalidReportJson = JSON.stringify(
        diagnoseDosClawReadiness({
          DOSCLAW_API_BASE_URL: "http://api.dos.ai",
          DOSCLAW_APP_ID: canaries[2],
          DOSCLAW_KEY_ID: canaries[3],
          DOSCLAW_PRIVATE_KEY_PEM: `-----BEGIN PRIVATE KEY-----\n${canaries[1]}\n-----END PRIVATE KEY-----`,
          DOSCLAW_GRANT_ID: canaries[4],
          DOSCLAW_AGENT_ID: `../${canaries[5]}`,
          GIVE_ASSISTANT_SESSION_SECRET: canaries[0].slice(0, 20),
        })
      )

      const pemBodyLine =
        TEST_P256_PRIVATE_PEM.split("\n")
          .map((line) => line.trim())
          .find((line) => line.length > 0 && !line.startsWith("-----")) ?? "MIGHAgEAMBMGByqGSM49"

      for (const secretSubstring of [...canaries, canaries[0].slice(0, 20), pemBodyLine, "BEGIN PRIVATE KEY"]) {
        expect(validReportJson).not.toContain(secretSubstring)
        expect(invalidReportJson).not.toContain(secretSubstring)
      }
    })
  })

  describe("buildDosClawClientAssertionJwt", () => {
    it("signs an RFC 7523 ES256 JWT with 64-byte IEEE P1363 signature verifiable by the matching public key", () => {
      const nowMs = 1_770_000_000_000
      const audience = "https://beta-api.dos.ai/v1/apps/oauth/token"
      const jwt = buildDosClawClientAssertionJwt({
        appId: "app_give_screening",
        keyId: "kid_give_2026_01",
        audience,
        privateKey: TEST_P256_KEYS.privateKey,
        nowMs,
        jti: "jti-fixed-001",
      })

      const parts = jwt.split(".")
      expect(parts).toHaveLength(3)
      const [headerB64, payloadB64, sigB64] = parts

      const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8")) as Record<string, unknown>
      const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as Record<string, unknown>
      const signature = Buffer.from(sigB64, "base64url")

      expect(header).toEqual({
        alg: "ES256",
        typ: "JWT",
        kid: "kid_give_2026_01",
      })
      expect(payload).toEqual({
        iss: "app_give_screening",
        sub: "app_give_screening",
        aud: audience,
        iat: 1_770_000_000,
        exp: 1_770_000_300,
        jti: "jti-fixed-001",
      })
      expect(signature.byteLength).toBe(64)

      const verified = verify(
        "sha256",
        Buffer.from(`${headerB64}.${payloadB64}`, "utf8"),
        { key: TEST_P256_PUBLIC_KEY, dsaEncoding: "ieee-p1363" },
        signature
      )
      expect(verified).toBe(true)
    })

    it("rejects non-P-256 private keys", () => {
      expect(() =>
        buildDosClawClientAssertionJwt({
          appId: "app_give_screening",
          keyId: "kid_1",
          audience: "https://api.dos.ai/v1/apps/oauth/token",
          privateKey: TEST_P384_PRIVATE_PEM,
        })
      ).toThrow(/P-256/)
    })
  })

  describe("exchangeDosClawToken", () => {
    it("exchanges a verified client assertion for a bearer token and caches it with 30s refresh skew", async () => {
      let currentMs = 1_770_000_000_000
      let tokenCounter = 0

      const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (url, init) => {
        expect(url).toBe("https://beta-api.dos.ai/v1/apps/oauth/token")
        expect(init?.method).toBe("POST")
        expect(init?.redirect).toBe("error")

        const body = new URLSearchParams(String(init?.body))
        expect(body.get("grant_type")).toBe("client_credentials")
        expect(body.get("client_assertion_type")).toBe(DOSCLAW_JWT_CLIENT_ASSERTION_TYPE)
        expect(body.get("grant_id")).toBe("grt_give_001")
        expect(body.get("sub_org")).toBe("sub_org_hcm")

        const assertion = body.get("client_assertion") ?? ""
        const [h, p, s] = assertion.split(".")
        expect(
          verify(
            "sha256",
            Buffer.from(`${h}.${p}`, "utf8"),
            { key: TEST_P256_PUBLIC_KEY, dsaEncoding: "ieee-p1363" },
            Buffer.from(s, "base64url")
          )
        ).toBe(true)

        tokenCounter += 1
        return new Response(
          JSON.stringify({
            access_token: `dosclaw_tok_${tokenCounter}`,
            token_type: "Bearer",
            expires_in: 300,
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      })

      const config = makeConfig({ subOrg: "sub_org_hcm" })

      // 1. Initial exchange -> network call
      const first = await exchangeDosClawToken(config, { fetchImpl: mockFetch, now: () => currentMs })
      expect(first).toEqual({
        status: "ok",
        accessToken: "dosclaw_tok_1",
        expiresAtMs: currentMs + 300_000,
        fromCache: false,
      })
      expect(mockFetch).toHaveBeenCalledTimes(1)

      // 2. Within valid window (before 30s skew) -> cache hit
      currentMs += 300_000 - DOSCLAW_TOKEN_REFRESH_SKEW_MS - 1_000
      const cached = await exchangeDosClawToken(config, { fetchImpl: mockFetch, now: () => currentMs })
      expect(cached).toEqual({
        status: "ok",
        accessToken: "dosclaw_tok_1",
        expiresAtMs: 1_770_000_300_000,
        fromCache: true,
      })
      expect(mockFetch).toHaveBeenCalledTimes(1)

      // 3. Inside 30s refresh skew -> refreshes from gateway
      currentMs += 1_000
      const refreshed = await exchangeDosClawToken(config, { fetchImpl: mockFetch, now: () => currentMs })
      expect(refreshed.status).toBe("ok")
      if (refreshed.status === "ok") {
        expect(refreshed.accessToken).toBe("dosclaw_tok_2")
        expect(refreshed.fromCache).toBe(false)
      }
      expect(mockFetch).toHaveBeenCalledTimes(2)
    })
  })

  describe("invokeDosClawBufferedTurn", () => {
    it("creates a session, posts a buffered message, ignores keepalives, and returns final agent.message text", async () => {
      const mockFetch = vi
        .fn<typeof fetch>()
        // 1. OAuth token
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: "tok_abc", expires_in: 300 }), { status: 200 })
        )
        // 2. Create session
        .mockResolvedValueOnce(new Response(JSON.stringify({ session_id: "ses_give_001" }), { status: 200 }))
        // 3. Buffered SSE turn split across arbitrary chunk boundaries
        .mockResolvedValueOnce(
          makeSseResponse([
            'event: session.status_running\ndata: {"type":"session.status_running","run_id":"run_1"}\n\n',
            ": keepalive\n\n",
            'event: agent.message\ndata: {"type":"agent.message","content":[{"type":"text","text":"{\\"summaryVi\\":\\"Ổn định\\",',
            '\\"riskAdjustment\\":0}"}]}\n\n',
            'event: session.status_idle\ndata: {"type":"session.status_idle","run_id":"run_1","stop_reason":{"type":"end_turn"}}\n\n',
          ])
        )

      const res = await invokeDosClawBufferedTurn(makeConfig(), "Kiểm tra chiến dịch này", {
        fetchImpl: mockFetch,
        idempotencyKey: "give-audit-test-001",
      })

      expect(res).toEqual({
        status: "ok",
        text: '{"summaryVi":"Ổn định","riskAdjustment":0}',
        sessionId: "ses_give_001",
        runId: "run_1",
      })

      expect(mockFetch).toHaveBeenCalledTimes(3)
      const [sessionUrl, sessionInit] = mockFetch.mock.calls[1]
      expect(sessionUrl).toBe("https://beta-api.dos.ai/v1/apps/agents/agt_give_auditor/sessions")
      expect((sessionInit?.headers as Record<string, string>).Authorization).toBe("Bearer tok_abc")

      const [msgUrl, msgInit] = mockFetch.mock.calls[2]
      expect(msgUrl).toBe("https://beta-api.dos.ai/v1/apps/agents/agt_give_auditor/sessions/ses_give_001/messages")
      expect((msgInit?.headers as Record<string, string>).Accept).toBe("text/event-stream")
      expect((msgInit?.headers as Record<string, string>)["Idempotency-Key"]).toBe("give-audit-test-001")
      expect(JSON.parse(String(msgInit?.body))).toEqual({
        type: "user.message",
        content: [{ type: "text", text: "Kiểm tra chiến dịch này" }],
        buffered: true,
      })
    })

    it("rejects malformed or path-traversal session IDs returned by the gateway", async () => {
      const mockFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: "tok_1", expires_in: 300 }), { status: 200 })
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ session_id: "ses_../evil" }), { status: 200 }))

      const res = await invokeDosClawBufferedTurn(makeConfig(), "hello", { fetchImpl: mockFetch })
      expect(res).toEqual({ status: "error", httpStatus: 200, errorCode: "invalid_session_id" })
      expect(mockFetch).toHaveBeenCalledTimes(2)
    })

    it("handles SSE session.error frames cleanly", async () => {
      const mockFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: "tok_1", expires_in: 300 }), { status: 200 })
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ id: "ses_err_001" }), { status: 200 }))
        .mockResolvedValueOnce(
          makeSseResponse([
            'event: session.status_running\ndata: {"type":"session.status_running","run_id":"run_err"}\n\n',
            'event: session.error\ndata: {"type":"session.error","error":{"type":"agent_error"}}\n\n',
          ])
        )

      const res = await invokeDosClawBufferedTurn(makeConfig(), "hello", { fetchImpl: mockFetch })
      expect(res).toEqual({
        status: "error",
        errorCode: "agent_error",
        sessionId: "ses_err_001",
        runId: "run_err",
      })
    })

    it("cuts off oversized SSE streams cleanly at the configured byte cap", async () => {
      const oversizedPayload = "A".repeat(2_048)
      const mockFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: "tok_1", expires_in: 300 }), { status: 200 })
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ session_id: "ses_big_001" }), { status: 200 }))
        .mockResolvedValueOnce(
          makeSseResponse([
            `event: agent.message\ndata: {"type":"agent.message","content":[{"type":"text","text":"${oversizedPayload}"}]}\n\n`,
          ])
        )

      const res = await invokeDosClawBufferedTurn(makeConfig(), "hello", {
        fetchImpl: mockFetch,
        maxSseBytes: 512,
      })

      expect(res).toEqual({
        status: "error",
        errorCode: "stream_too_large",
        sessionId: "ses_big_001",
      })
    })

    it("returns structured agent_starting and agent_unavailable with Retry-After on HTTP 503", async () => {
      // 1. 503 agent_starting with Retry-After: 45
      const startingFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: "tok_1", expires_in: 300 }), { status: 200 })
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ session_id: "ses_boot_001" }), { status: 200 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ type: "error", error: { type: "agent_starting" } }), {
            status: 503,
            headers: { "retry-after": "45" },
          })
        )

      const startingRes = await invokeDosClawBufferedTurn(makeConfig(), "hello", { fetchImpl: startingFetch })
      expect(startingRes).toEqual({
        status: "agent_starting",
        retryAfterSeconds: 45,
        sessionId: "ses_boot_001",
      })

      // 2. 503 agent_unavailable with Retry-After: 30 (reuses cached token!)
      const unavailableFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response(JSON.stringify({ session_id: "ses_down_001" }), { status: 200 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ type: "error", error: { type: "agent_unavailable" } }), {
            status: 503,
            headers: { "retry-after": "30" },
          })
        )

      const unavailableRes = await invokeDosClawBufferedTurn(makeConfig(), "hello", { fetchImpl: unavailableFetch })
      expect(unavailableRes).toEqual({
        status: "agent_unavailable",
        retryAfterSeconds: 30,
        sessionId: "ses_down_001",
      })
    })

    it("defaults buffered turns to 60s while capping token and session calls at 15s", async () => {
      expect(DOSCLAW_DEFAULT_TIMEOUT_MS).toBe(15_000)
      expect(DOSCLAW_BUFFERED_TURN_TIMEOUT_MS).toBe(60_000)
      expect(DOSCLAW_STREAM_TIMEOUT_MS).toBe(90_000)

      // Advance clock past 15s (DOSCLAW_DEFAULT_TIMEOUT_MS) before the buffered message step
      // while staying within 60s (DOSCLAW_BUFFERED_TURN_TIMEOUT_MS) to prove the default
      // buffered turn deadline is 60s while token/session sub-calls stay capped at 15s.
      let currentMs = 1_700_000_000_000
      const now = () => currentMs
      const timeoutSpy = vi.spyOn(AbortSignal, "timeout")

      const slowFetch = vi
        .fn<typeof fetch>()
        .mockImplementationOnce(async () => {
          currentMs += 1_000
          return new Response(JSON.stringify({ access_token: "tok_60s", expires_in: 300 }), { status: 200 })
        })
        .mockImplementationOnce(async () => {
          currentMs += 20_000
          return new Response(JSON.stringify({ session_id: "ses_60s_001" }), { status: 200 })
        })
        .mockImplementationOnce(async () =>
          makeSseResponse([
            'event: agent.message\ndata: {"type":"agent.message","text":"{\\"ok\\":true}"}\n\n',
            'event: session.status_idle\ndata: {"type":"session.status_idle","stop_reason":"end_turn"}\n\n',
          ])
        )

      const res = await invokeDosClawBufferedTurn(makeConfig(), "hello", { fetchImpl: slowFetch, now })
      expect(res).toEqual({
        status: "ok",
        text: '{"ok":true}',
        sessionId: "ses_60s_001",
        runId: undefined,
      })
      expect(slowFetch).toHaveBeenCalledTimes(3)
      expect(timeoutSpy.mock.calls.map((c) => c[0])).toEqual([
        DOSCLAW_DEFAULT_TIMEOUT_MS,
        DOSCLAW_DEFAULT_TIMEOUT_MS,
        DOSCLAW_BUFFERED_TURN_TIMEOUT_MS - 21_000,
      ])
    })

    it("handles network timeouts cleanly without throwing", async () => {
      const timeoutFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: "tok_1", expires_in: 300 }), { status: 200 })
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ session_id: "ses_to_001" }), { status: 200 }))
        .mockRejectedValueOnce(new DOMException("The operation was aborted due to timeout", "TimeoutError"))

      const res = await invokeDosClawBufferedTurn(makeConfig(), "hello", { fetchImpl: timeoutFetch })
      expect(res).toEqual({
        status: "timeout",
        sessionId: "ses_to_001",
      })
    })

    it("parses numeric and HTTP-date Retry-After headers", () => {
      expect(parseRetryAfterSeconds(new Headers({ "retry-after": "30" }))).toBe(30)
      expect(parseRetryAfterSeconds(new Headers({ "retry-after": "12.2" }))).toBe(13)
      const nowMs = Date.parse("2026-12-12T03:00:00Z")
      expect(parseRetryAfterSeconds(new Headers({ "retry-after": "Sat, 12 Dec 2026 03:00:45 GMT" }), nowMs)).toBe(45)
      expect(parseRetryAfterSeconds(new Headers())).toBeUndefined()
    })
  })

  describe("multi-turn DOS Claw client (v23)", () => {
    it("appends optional member param in exchangeDosClawToken and isolates cache keys per member", async () => {
      let counter = 0
      const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
        const form = new URLSearchParams(String(init?.body))
        counter += 1
        return new Response(
          JSON.stringify({
            access_token: `tok_${form.get("member") ?? "company"}_${counter}`,
            expires_in: 300,
          }),
          { status: 200 }
        )
      })

      const cfg = makeConfig()
      const tA1 = await exchangeDosClawToken(cfg, { member: "mem_alice", fetchImpl: mockFetch })
      const tA2 = await exchangeDosClawToken(cfg, { member: "mem_alice", fetchImpl: mockFetch })
      const tB = await exchangeDosClawToken(cfg, { member: "mem_bob", fetchImpl: mockFetch })
      const tCompany = await exchangeDosClawToken(cfg, { fetchImpl: mockFetch })

      expect(tA1).toMatchObject({ status: "ok", accessToken: "tok_mem_alice_1", fromCache: false })
      expect(tA2).toMatchObject({ status: "ok", accessToken: "tok_mem_alice_1", fromCache: true })
      expect(tB).toMatchObject({ status: "ok", accessToken: "tok_mem_bob_2", fromCache: false })
      expect(tCompany).toMatchObject({ status: "ok", accessToken: "tok_company_3", fromCache: false })
      expect(mockFetch).toHaveBeenCalledTimes(3)

      const badMember = await exchangeDosClawToken(cfg, { member: "bad\nmember", fetchImpl: mockFetch })
      expect(badMember).toEqual({ status: "error", errorCode: "invalid_member" })
    })

    it("createDosClawSession validates session_id format, uses redirect:error, and handles 401/503", async () => {
      const mockFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: "tok_1", expires_in: 300 }), { status: 200 })
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ session_id: "ses_chat_01.a:b-c" }), { status: 200 }))

      const okRes = await createDosClawSession(makeConfig(), { fetchImpl: mockFetch })
      expect(okRes).toEqual({ status: "ok", sessionId: "ses_chat_01.a:b-c" })
      expect(mockFetch.mock.calls[1]?.[1]?.redirect).toBe("error")

      // Invalid session id rejected
      const badFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response(JSON.stringify({ session_id: "not_a_ses_id" }), { status: 200 }))
      const badRes = await createDosClawSession(makeConfig(), { fetchImpl: badFetch })
      expect(badRes).toEqual({ status: "error", httpStatus: 200, code: "invalid_session_id" })

      // 401 invalidates token cache
      const unauthFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ type: "error", error: { type: "authentication_error" } }), { status: 401 })
        )
      const unauthRes = await createDosClawSession(makeConfig(), { fetchImpl: unauthFetch })
      expect(unauthRes).toEqual({ status: "error", httpStatus: 401, code: "authentication_error" })

      // Next call must re-fetch token because 401 invalidated cache; simulate 503 agent_starting
      const startingFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: "tok_2", expires_in: 300 }), { status: 200 })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ type: "error", error: { type: "agent_starting" } }), {
            status: 503,
            headers: { "retry-after": "25" },
          })
        )
      const startingRes = await createDosClawSession(makeConfig(), { fetchImpl: startingFetch })
      expect(startingRes).toEqual({ status: "agent_starting", retryAfterSeconds: 25, code: "agent_starting" })
      expect(startingFetch).toHaveBeenCalledTimes(2)
    })

    it("streamDosClawTurn streams live SSE events without buffered:true and enforces caps & aborts", async () => {
      const mockFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: "tok_stream", expires_in: 300 }), { status: 200 })
        )
        .mockResolvedValueOnce(
          makeSseResponse([
            'event: session.status_running\ndata: {"type":"session.status_running","run_id":"run_live_1"}\n\n',
            ": keepalive\n\n",
            'event: agent.message_delta\ndata: {"type":"agent.message_delta","text":"Xin "}\n\n',
            'event: agent.message_delta\ndata: {"type":"agent.message_delta","text":"chào"}\n\n',
            'event: agent.message_snapshot\ndata: {"type":"agent.message_snapshot","text":"Xin chào bạn!"}\n\n',
            'event: agent.message\ndata: {"type":"agent.message","content":[{"type":"text","text":"Xin chào bạn!"}]}\n\n',
            'event: session.status_idle\ndata: {"type":"session.status_idle","run_id":"run_live_1","stop_reason":{"type":"end_turn"}}\n\n',
          ])
        )

      const seen: DosClawStreamEvent[] = []
      const res = await streamDosClawTurn(makeConfig(), {
        sessionId: "ses_live_001",
        text: "Hỏi về Nghị định 93",
        idempotencyKey: "give-msg-001",
        fetchImpl: mockFetch,
        onEvent: (ev) => {
          seen.push(ev)
        },
      })

      expect(res).toEqual({
        status: "ok",
        text: "Xin chào bạn!",
        runId: "run_live_1",
        stopReason: "end_turn",
      })
      expect(seen).toEqual([
        { type: "session.status_running", runId: "run_live_1" },
        { type: "agent.message_delta", text: "Xin " },
        { type: "agent.message_delta", text: "chào" },
        { type: "agent.message_snapshot", text: "Xin chào bạn!" },
        { type: "agent.message", text: "Xin chào bạn!" },
        { type: "session.status_idle", runId: "run_live_1", stopReason: "end_turn" },
      ])

      const [, msgInit] = mockFetch.mock.calls[1]
      expect(msgInit?.redirect).toBe("error")
      expect((msgInit?.headers as Record<string, string>)["Idempotency-Key"]).toBe("give-msg-001")
      const parsedBody = JSON.parse(String(msgInit?.body)) as Record<string, unknown>
      expect(parsedBody).toEqual({
        type: "user.message",
        content: [{ type: "text", text: "Hỏi về Nghị định 93" }],
      })
      expect("buffered" in parsedBody).toBe(false)

      // Message > 32 KiB rejected before calling fetch
      const neverFetch = vi.fn<typeof fetch>()
      const oversizedMsg = await streamDosClawTurn(makeConfig(), {
        sessionId: "ses_live_001",
        text: "x".repeat(DOSCLAW_MAX_MESSAGE_BYTES + 1),
        fetchImpl: neverFetch,
      })
      expect(oversizedMsg).toEqual({ status: "error", code: "invalid_message_length" })
      expect(neverFetch).not.toHaveBeenCalled()

      // Caller abort returns status: "aborted"
      const ac = new AbortController()
      ac.abort()
      const abortedRes = await streamDosClawTurn(makeConfig(), {
        sessionId: "ses_live_001",
        text: "hello",
        signal: ac.signal,
        fetchImpl: neverFetch,
      })
      expect(abortedRes).toEqual({ status: "aborted" })
    })

    it("streamDosClawTurn forwards session.error and enforces maxSseBytes cap", async () => {
      const errFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: "tok_err", expires_in: 300 }), { status: 200 })
        )
        .mockResolvedValueOnce(
          makeSseResponse([
            'event: session.status_running\ndata: {"type":"session.status_running","run_id":"run_e1"}\n\n',
            'event: session.error\ndata: {"type":"session.error","error":{"type":"turn_timeout"}}\n\n',
          ])
        )
      const events: DosClawStreamEvent[] = []
      const timeoutRes = await streamDosClawTurn(makeConfig(), {
        sessionId: "ses_err_stream",
        text: "hello",
        fetchImpl: errFetch,
        onEvent: (ev) => {
          events.push(ev)
        },
      })
      expect(timeoutRes).toEqual({ status: "timeout", code: "turn_timeout", runId: "run_e1" })
      expect(events).toContainEqual({ type: "session.error", errorType: "turn_timeout" })

      // Oversized SSE stream cut off cleanly
      const bigFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          makeSseResponse([
            `event: agent.message_delta\ndata: {"type":"agent.message_delta","text":"${"Z".repeat(2048)}"}\n\n`,
          ])
        )
      const bigRes = await streamDosClawTurn(makeConfig(), {
        sessionId: "ses_err_stream",
        text: "hello",
        maxSseBytes: 256,
        fetchImpl: bigFetch,
      })
      expect(bigRes).toEqual({ status: "error", code: "stream_too_large" })
    })

    it("getDosClawSessionEvents parses text-only user/agent history capped at 100 messages", async () => {
      const rawEvents = [
        { id: "sys_1", type: "system.note", content: [{ type: "text", text: "ignored" }] },
        ...Array.from({ length: 120 }, (_, i) => ({
          id: `m_${i + 1}`,
          type: i % 2 === 0 ? "user.message" : "agent.message",
          content: [{ type: "text", text: `Tin nhắn ${i + 1}` }],
          created_at: `2026-12-12T00:00:${String(i % 60).padStart(2, "0")}Z`,
        })),
        { id: "empty_1", type: "agent.message", content: [{ type: "text", text: "   " }] },
      ]

      const mockFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: "tok_ev", expires_in: 300 }), { status: 200 })
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ events: rawEvents }), { status: 200 }))

      const res = await getDosClawSessionEvents(makeConfig(), {
        sessionId: "ses_hist_001",
        fetchImpl: mockFetch,
      })

      expect(res.status).toBe("ok")
      if (res.status === "ok") {
        expect(res.messages).toHaveLength(DOSCLAW_MAX_HISTORY_MESSAGES)
        expect(res.messages[0]?.id).toBe("m_21")
        expect(res.messages[0]?.role).toBe("user")
        expect(res.messages[99]?.id).toBe("m_120")
        expect(res.messages[99]?.role).toBe("assistant")
      }
    })

    it("interruptDosClawRun validates runId and posts { run_id } with redirect:error", async () => {
      const neverFetch = vi.fn<typeof fetch>()
      const emptyRun = await interruptDosClawRun(makeConfig(), {
        sessionId: "ses_int_001",
        runId: "   ",
        fetchImpl: neverFetch,
      })
      expect(emptyRun).toEqual({ status: "error", code: "invalid_run_id" })
      expect(neverFetch).not.toHaveBeenCalled()

      const mockFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ access_token: "tok_int", expires_in: 300 }), { status: 200 })
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))

      const okRes = await interruptDosClawRun(makeConfig(), {
        sessionId: "ses_int_001",
        runId: "run_active_42",
        fetchImpl: mockFetch,
      })
      expect(okRes).toEqual({ status: "ok" })

      const [url, init] = mockFetch.mock.calls[1]
      expect(url).toBe("https://beta-api.dos.ai/v1/apps/agents/agt_give_auditor/sessions/ses_int_001/interrupt")
      expect(init?.redirect).toBe("error")
      expect(JSON.parse(String(init?.body))).toEqual({ run_id: "run_active_42" })
    })
  })

  describe("Direct Agent API Key mode (dos_ag_*, /v1/agent/:agent_id/...)", () => {
    const VALID_SESSION_SECRET = "give_direct_agent_session_secret_at_least_32_chars_2026"

    it("validates dos_ag_<16-hex>_<48-hex> keys and UUID agent IDs strictly", () => {
      expect(isValidDosClawAgentApiKey(TEST_AGENT_API_KEY)).toBe(true)
      expect(isValidDosClawAgentUuid(TEST_AGENT_UUID)).toBe(true)

      const malformedKeys = [
        "",
        "dos_ag_",
        `dos_ag_0123456789ABCDEF_${"a".repeat(48)}`, // uppercase hex rejected
        `dos_ag_0123456789abcdef_${"A".repeat(48)}`, // uppercase secret rejected
        `dos_ag_0123456789abcde_${"a".repeat(48)}`, // 15-hex keyId
        `dos_ag_0123456789abcdef0_${"a".repeat(48)}`, // 17-hex keyId
        `dos_ag_0123456789abcdef_${"a".repeat(47)}`, // 47-hex secret
        `dos_ag_0123456789abcdef_${"a".repeat(49)}`, // 49-hex secret
        `dos_sk_0123456789abcdef_${"a".repeat(48)}`, // wrong prefix
        `dos_mk_0123456789abcdef_${"a".repeat(48)}`, // management key prefix
        `dos_ag_0123456789abcdef_${"a".repeat(48)}\nX-Injected: 1`,
      ]
      for (const bad of malformedKeys) {
        expect(isValidDosClawAgentApiKey(bad), `Expected key ${bad} to be rejected`).toBe(false)
      }

      for (const badUuid of ["", "agt_give_auditor", "../11111111-2222-4333-8444-555555555555", "not-a-uuid"]) {
        expect(isValidDosClawAgentUuid(badUuid), `Expected UUID ${badUuid} to be rejected`).toBe(false)
      }
    })

    it("parses agent_api_key config with default https://api.dos.ai, honors precedence over OAuth, and fails closed when malformed", () => {
      // Minimal 2-env-var setup
      const minimal = parseDosClawConfig(makeAgentApiKeyEnv())
      expect(minimal).toEqual({
        authMode: "agent_api_key",
        baseUrl: DEFAULT_DOSCLAW_API_BASE_URL,
        agentApiKey: TEST_AGENT_API_KEY,
        agentId: TEST_AGENT_UUID,
      })

      // Optional custom *.dos.ai host
      const beta = parseDosClawConfig(makeAgentApiKeyEnv({ DOSCLAW_API_BASE_URL: "https://beta-api.dos.ai/" }))
      expect(beta?.baseUrl).toBe("https://beta-api.dos.ai")

      // Precedence: selects agent_api_key even when partial or full OAuth env vars are present
      const withOAuth = parseDosClawConfig({
        ...makeValidEnv(),
        DOSCLAW_AGENT_API_KEY: TEST_AGENT_API_KEY,
        DOSCLAW_AGENT_ID: TEST_AGENT_UUID,
      })
      expect(withOAuth).toEqual({
        authMode: "agent_api_key",
        baseUrl: "https://beta-api.dos.ai",
        agentApiKey: TEST_AGENT_API_KEY,
        agentId: TEST_AGENT_UUID,
      })

      // Fail closed: malformed DOSCLAW_AGENT_API_KEY MUST NOT silently fall back to valid OAuth vars
      expect(
        parseDosClawConfig({
          ...makeValidEnv(),
          DOSCLAW_AGENT_API_KEY: "dos_ag_malformed",
        })
      ).toBeNull()

      // Fail closed: non-UUID DOSCLAW_AGENT_ID with valid DOSCLAW_AGENT_API_KEY MUST NOT fall back to OAuth
      expect(
        parseDosClawConfig({
          ...makeValidEnv(),
          DOSCLAW_AGENT_API_KEY: TEST_AGENT_API_KEY,
          DOSCLAW_AGENT_ID: "agt_not_a_uuid",
        })
      ).toBeNull()

      // Fail closed: SSRF / disallowed base URL
      expect(
        parseDosClawConfig(
          makeAgentApiKeyEnv({
            DOSCLAW_API_BASE_URL: "https://169.254.169.254",
          })
        )
      ).toBeNull()
      expect(
        parseDosClawConfig(
          makeAgentApiKeyEnv({
            DOSCLAW_API_BASE_URL: "https://evil.example.com",
          })
        )
      ).toBeNull()
    })

    it("diagnoseDosClawReadiness reports ready=true & authMode=agent_api_key without OAuth vars and never leaks keys", () => {
      // Minimal 2-var + session secret (optional DOSCLAW_API_BASE_URL omitted)
      const readyReport = diagnoseDosClawReadiness({
        DOSCLAW_AGENT_API_KEY: TEST_AGENT_API_KEY,
        DOSCLAW_AGENT_ID: TEST_AGENT_UUID,
        GIVE_ASSISTANT_SESSION_SECRET: VALID_SESSION_SECRET,
      })
      expect(readyReport).toEqual({
        mode: "dosclaw",
        authMode: "agent_api_key",
        ready: true,
        sessionSecretReady: true,
        missing: [],
        invalid: [],
        zeroAiGatewaySpend: true,
      })

      // Precedence over broken/partial OAuth vars
      const precedenceReport = diagnoseDosClawReadiness({
        DOSCLAW_AGENT_API_KEY: TEST_AGENT_API_KEY,
        DOSCLAW_AGENT_ID: TEST_AGENT_UUID,
        DOSCLAW_APP_ID: "partial_legacy_app",
        DOSCLAW_PRIVATE_KEY_PEM: "broken-legacy-pem",
        GIVE_ASSISTANT_SESSION_SECRET: VALID_SESSION_SECRET,
      })
      expect(precedenceReport).toEqual({
        mode: "dosclaw",
        authMode: "agent_api_key",
        ready: true,
        sessionSecretReady: true,
        missing: [],
        invalid: [],
        zeroAiGatewaySpend: true,
      })

      // Malformed key + invalid host + non-UUID agentId + missing session secret
      const invalidReport = diagnoseDosClawReadiness({
        DOSCLAW_AGENT_API_KEY: "dos_ag_BAD_CANARY_KEY_9999",
        DOSCLAW_AGENT_ID: "agt_not_uuid",
        DOSCLAW_API_BASE_URL: "http://api.dos.ai",
      })
      expect(invalidReport).toEqual({
        mode: "deterministic_fallback",
        authMode: "agent_api_key",
        ready: false,
        sessionSecretReady: false,
        missing: ["GIVE_ASSISTANT_SESSION_SECRET"],
        invalid: ["DOSCLAW_API_BASE_URL", "DOSCLAW_AGENT_API_KEY", "DOSCLAW_AGENT_ID"],
        zeroAiGatewaySpend: true,
      })

      // Zero secret leakage in both valid and invalid readiness reports
      const serializedValid = JSON.stringify(readyReport)
      const serializedInvalid = JSON.stringify(invalidReport)
      for (const secret of [
        TEST_AGENT_API_KEY,
        "0123456789abcdef",
        "a1b2c3d4e5f6",
        "dos_ag_BAD_CANARY_KEY_9999",
        VALID_SESSION_SECRET,
        TEST_AGENT_UUID,
      ]) {
        expect(serializedValid).not.toContain(secret)
        expect(serializedInvalid).not.toContain(secret)
      }
    })

    it("refuses OAuth token exchange on agent_api_key config with zero network calls", async () => {
      const neverFetch = vi.fn<typeof fetch>()
      const res = await exchangeDosClawToken(makeAgentApiKeyConfig(), { fetchImpl: neverFetch })
      expect(res).toEqual({ status: "error", errorCode: "unsupported_auth_mode" })
      expect(neverFetch).not.toHaveBeenCalled()
    })

    it("createDosClawSession calls POST /v1/agent/:id/sessions with Bearer key, user isolation, and parses 201", async () => {
      const mockFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ type: "session", id: "ses_direct_001", agent_id: TEST_AGENT_UUID }), {
            status: 201,
            headers: { "content-type": "application/json" },
          })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ type: "session", id: "ses_direct_002", agent_id: TEST_AGENT_UUID }), {
            status: 201,
            headers: { "content-type": "application/json" },
          })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ type: "session", id: "ses_direct_003", agent_id: TEST_AGENT_UUID }), {
            status: 201,
            headers: { "content-type": "application/json" },
          })
        )

      const cfg = makeAgentApiKeyConfig()

      // 1. With end-user member -> passes {"user": "..."}
      const withUser = await createDosClawSession(cfg, { member: "give-user-123", fetchImpl: mockFetch })
      expect(withUser).toEqual({ status: "ok", sessionId: "ses_direct_001" })
      const [url1, init1] = mockFetch.mock.calls[0]
      expect(url1).toBe(`https://api.dos.ai/v1/agent/${TEST_AGENT_UUID}/sessions`)
      expect(init1?.redirect).toBe("error")
      expect((init1?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TEST_AGENT_API_KEY}`)
      expect(JSON.parse(String(init1?.body))).toEqual({ user: "give-user-123" })

      // 2. Without member -> passes {}
      const noUser = await createDosClawSession(cfg, { fetchImpl: mockFetch })
      expect(noUser).toEqual({ status: "ok", sessionId: "ses_direct_002" })
      expect(JSON.parse(String(mockFetch.mock.calls[1]?.[1]?.body))).toEqual({})

      // 3. Long member (129..256 chars) -> deterministically hashed to <= 128 chars
      const longMember = "u".repeat(180)
      const hashedUser = await createDosClawSession(cfg, { member: longMember, fetchImpl: mockFetch })
      expect(hashedUser).toEqual({ status: "ok", sessionId: "ses_direct_003" })
      const body3 = JSON.parse(String(mockFetch.mock.calls[2]?.[1]?.body)) as { user: string }
      expect(body3.user).toMatch(/^u_[0-9a-f]{64}$/)
      expect(body3.user.length).toBeLessThanOrEqual(DOSCLAW_MAX_AGENT_USER_LENGTH)

      // 4. Fails closed without fetch on bad key, bad agent UUID, SSRF URL, or control-char member
      const neverFetch = vi.fn<typeof fetch>()
      expect(
        await createDosClawSession(makeAgentApiKeyConfig({ agentApiKey: "dos_ag_bad" }), { fetchImpl: neverFetch })
      ).toEqual({ status: "error", code: "invalid_agent_api_key" })
      expect(
        await createDosClawSession(makeAgentApiKeyConfig({ agentId: "not-a-uuid" }), { fetchImpl: neverFetch })
      ).toEqual({ status: "error", code: "invalid_agent_id" })
      expect(
        await createDosClawSession(makeAgentApiKeyConfig({ baseUrl: "https://127.0.0.1" }), { fetchImpl: neverFetch })
      ).toEqual({ status: "error", code: "invalid_base_url" })
      expect(await createDosClawSession(cfg, { member: "bad\nuser", fetchImpl: neverFetch })).toEqual({
        status: "error",
        code: "invalid_member",
      })
      expect(neverFetch).not.toHaveBeenCalled()
    })

    it("invokeDosClawBufferedTurn uses stream:false synchronous JSON on /v1/agent/:id/... without OAuth exchange", async () => {
      const mockFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ type: "session", id: "ses_sync_01", agent_id: TEST_AGENT_UUID }), {
            status: 201,
            headers: { "content-type": "application/json" },
          })
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              type: "agent.response",
              session_id: "ses_sync_01",
              run_id: "run_sync_42",
              message: {
                type: "agent.message",
                content: [
                  { type: "text", text: '{"summaryVi":"Hợp lệ",' },
                  { type: "text", text: '"riskAdjustment":0}' },
                ],
              },
              stop_reason: { type: "end_turn" },
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        )

      const res = await invokeDosClawBufferedTurn(makeAgentApiKeyConfig(), "Kiểm tra chiến dịch", {
        member: "give-auditor-1",
        idempotencyKey: "give-sync-key-1",
        fetchImpl: mockFetch,
      })

      expect(res).toEqual({
        status: "ok",
        text: '{"summaryVi":"Hợp lệ","riskAdjustment":0}',
        sessionId: "ses_sync_01",
        runId: "run_sync_42",
      })
      // Strictly 2 calls (create session + sync message) — ZERO OAuth token exchange calls!
      expect(mockFetch).toHaveBeenCalledTimes(2)

      const [sessUrl, sessInit] = mockFetch.mock.calls[0]
      expect(sessUrl).toBe(`https://api.dos.ai/v1/agent/${TEST_AGENT_UUID}/sessions`)
      expect(JSON.parse(String(sessInit?.body))).toEqual({ user: "give-auditor-1" })

      const [msgUrl, msgInit] = mockFetch.mock.calls[1]
      expect(msgUrl).toBe(`https://api.dos.ai/v1/agent/${TEST_AGENT_UUID}/sessions/ses_sync_01/messages`)
      expect((msgInit?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TEST_AGENT_API_KEY}`)
      expect((msgInit?.headers as Record<string, string>).Accept).toBe("application/json")
      expect((msgInit?.headers as Record<string, string>)["Idempotency-Key"]).toBe("give-sync-key-1")
      expect(JSON.parse(String(msgInit?.body))).toEqual({
        type: "user.message",
        content: [{ type: "text", text: "Kiểm tra chiến dịch" }],
        buffered: true,
        stream: false,
      })
    })

    it("invokeDosClawBufferedTurn handles oversized/invalid/empty sync JSON cleanly", async () => {
      // Oversized JSON response exceeds maxSseBytes -> stream_too_large
      const oversizedFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ type: "session", id: "ses_big_json", agent_id: TEST_AGENT_UUID }), {
            status: 201,
          })
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              type: "agent.response",
              session_id: "ses_big_json",
              run_id: "run_big",
              message: { type: "agent.message", content: [{ type: "text", text: "X".repeat(2048) }] },
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        )
      expect(
        await invokeDosClawBufferedTurn(makeAgentApiKeyConfig(), "hello", {
          maxSseBytes: 256,
          fetchImpl: oversizedFetch,
        })
      ).toEqual({
        status: "error",
        errorCode: "stream_too_large",
        sessionId: "ses_big_json",
      })

      // Empty text in agent.response -> empty_response
      const emptyFetch = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ type: "session", id: "ses_empty_json", agent_id: TEST_AGENT_UUID }), {
            status: 201,
          })
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              type: "agent.response",
              session_id: "ses_empty_json",
              run_id: "run_empty",
              message: { type: "agent.message", content: [{ type: "text", text: "   " }] },
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        )
      expect(await invokeDosClawBufferedTurn(makeAgentApiKeyConfig(), "hello", { fetchImpl: emptyFetch })).toEqual({
        status: "error",
        httpStatus: 200,
        errorCode: "empty_response",
        sessionId: "ses_empty_json",
        runId: "run_empty",
      })
    })

    it("streamDosClawTurn, getDosClawSessionEvents, and interruptDosClawRun route to /v1/agent/:id/... with direct Bearer auth", async () => {
      const mockFetch = vi
        .fn<typeof fetch>()
        // 1. Stream turn
        .mockResolvedValueOnce(
          makeSseResponse([
            'event: session.status_running\ndata: {"type":"session.status_running","run_id":"run_dir_1"}\n\n',
            'event: agent.message_delta\ndata: {"type":"agent.message_delta","text":"Chào "}\n\n',
            'event: agent.message_snapshot\ndata: {"type":"agent.message_snapshot","text":"Chào bạn!"}\n\n',
            'event: agent.message\ndata: {"type":"agent.message","content":[{"type":"text","text":"Chào bạn!"}]}\n\n',
            'event: session.status_idle\ndata: {"type":"session.status_idle","run_id":"run_dir_1","stop_reason":{"type":"end_turn"}}\n\n',
          ])
        )
        // 2. Get events
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              events: [
                { id: "e1", type: "user.message", content: [{ type: "text", text: "Xin chào" }] },
                { id: "e2", type: "agent.message", content: [{ type: "text", text: "Chào bạn!" }] },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } }
          )
        )
        // 3. Interrupt (202 Accepted)
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ type: "interrupt", status: "requested" }), {
            status: 202,
            headers: { "content-type": "application/json" },
          })
        )

      const cfg = makeAgentApiKeyConfig()
      const seen: DosClawStreamEvent[] = []
      const streamRes = await streamDosClawTurn(cfg, {
        sessionId: "ses_dir_1",
        text: "Xin chào",
        idempotencyKey: "msg-dir-1",
        fetchImpl: mockFetch,
        onEvent: (ev) => {
          seen.push(ev)
        },
      })
      expect(streamRes).toEqual({ status: "ok", text: "Chào bạn!", runId: "run_dir_1", stopReason: "end_turn" })
      expect(seen).toHaveLength(5)

      const [streamUrl, streamInit] = mockFetch.mock.calls[0]
      expect(streamUrl).toBe(`https://api.dos.ai/v1/agent/${TEST_AGENT_UUID}/sessions/ses_dir_1/messages`)
      expect((streamInit?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TEST_AGENT_API_KEY}`)
      expect((streamInit?.headers as Record<string, string>)["Idempotency-Key"]).toBe("msg-dir-1")
      expect(JSON.parse(String(streamInit?.body))).toEqual({
        type: "user.message",
        content: [{ type: "text", text: "Xin chào" }],
        buffered: false,
        stream: true,
      })

      const eventsRes = await getDosClawSessionEvents(cfg, { sessionId: "ses_dir_1", fetchImpl: mockFetch })
      expect(eventsRes).toEqual({
        status: "ok",
        messages: [
          { id: "e1", role: "user", text: "Xin chào" },
          { id: "e2", role: "assistant", text: "Chào bạn!" },
        ],
      })
      expect(mockFetch.mock.calls[1]?.[0]).toBe(
        `https://api.dos.ai/v1/agent/${TEST_AGENT_UUID}/sessions/ses_dir_1/events`
      )

      const intRes = await interruptDosClawRun(cfg, {
        sessionId: "ses_dir_1",
        runId: "run_dir_1",
        fetchImpl: mockFetch,
      })
      expect(intRes).toEqual({ status: "ok" })
      expect(mockFetch.mock.calls[2]?.[0]).toBe(
        `https://api.dos.ai/v1/agent/${TEST_AGENT_UUID}/sessions/ses_dir_1/interrupt`
      )
      expect(JSON.parse(String(mockFetch.mock.calls[2]?.[1]?.body))).toEqual({ run_id: "run_dir_1" })
      expect(mockFetch).toHaveBeenCalledTimes(3)
    })

    it("handles official error envelope across 400, 401, 404, 409, 429, 502, 503, and 504 with zero secret leakage", async () => {
      const cfg = makeAgentApiKeyConfig()
      const cases: Array<{
        status: number
        body: unknown
        headers?: Record<string, string>
        expected: Record<string, unknown>
      }> = [
        {
          status: 400,
          body: { type: "error", error: { type: "invalid_request_error", message: TEST_AGENT_API_KEY } },
          expected: { status: "error", httpStatus: 400, code: "invalid_request_error" },
        },
        {
          status: 401,
          body: { type: "error", error: { type: "authentication_error", message: `Invalid ${TEST_AGENT_API_KEY}` } },
          expected: { status: "error", httpStatus: 401, code: "authentication_error" },
        },
        {
          status: 404,
          body: { type: "error", error: { type: "not_found_error" } },
          expected: { status: "error", httpStatus: 404, code: "not_found_error" },
        },
        {
          status: 409,
          body: { type: "error", error: { type: "session_busy" } },
          expected: { status: "error", httpStatus: 409, code: "session_busy" },
        },
        {
          status: 429,
          body: { type: "error", error: { type: "rate_limit_error" } },
          headers: { "retry-after": "20" },
          expected: { status: "error", httpStatus: 429, retryAfterSeconds: 20, code: "rate_limit_error" },
        },
        {
          status: 502,
          body: { type: "error", error: { type: "stream_interrupted" } },
          expected: { status: "error", httpStatus: 502, code: "stream_interrupted" },
        },
        {
          status: 503,
          body: { type: "error", error: { type: "agent_starting" } },
          headers: { "retry-after": "15" },
          expected: { status: "agent_starting", retryAfterSeconds: 15, code: "agent_starting" },
        },
        {
          status: 503,
          body: { type: "error", error: { type: "agent_unavailable" } },
          headers: { "retry-after": "30" },
          expected: { status: "agent_unavailable", retryAfterSeconds: 30, code: "agent_unavailable" },
        },
        {
          status: 503,
          body: { type: "error", error: { type: "unavailable" } },
          expected: { status: "error", httpStatus: 503, code: "unavailable" },
        },
        {
          status: 504,
          body: { type: "error", error: { type: "stream_idle" } },
          expected: { status: "timeout", code: "stream_idle" },
        },
        {
          status: 504,
          body: { type: "error", error: { type: "turn_timeout" } },
          expected: { status: "timeout", code: "turn_timeout" },
        },
        {
          // Even if a buggy upstream puts a key-like value in error.type, sanitizeGatewayErrorCode strips it
          status: 401,
          body: { type: "error", error: { type: TEST_AGENT_API_KEY } },
          expected: { status: "error", httpStatus: 401 },
        },
        {
          // Embedded secret prefix in error.type must also be stripped
          status: 401,
          body: { type: "error", error: { type: `invalid_key:${TEST_AGENT_API_KEY}` } },
          expected: { status: "error", httpStatus: 401 },
        },
      ]

      for (const tc of cases) {
        const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
          new Response(JSON.stringify(tc.body), {
            status: tc.status,
            headers: { "content-type": "application/json", ...(tc.headers ?? {}) },
          })
        )
        const result = await streamDosClawTurn(cfg, {
          sessionId: "ses_err_matrix",
          text: "test",
          fetchImpl: mockFetch,
        })
        expect(result).toEqual(tc.expected)
        expect(JSON.stringify(result)).not.toContain(TEST_AGENT_API_KEY)
        expect(JSON.stringify(result)).not.toContain("dos_ag_")
      }
    })

    it("canonicalizes uppercase DOSCLAW_AGENT_ID UUIDs to lowercase in config and outgoing URLs", async () => {
      const upperUuid = "33333333-3333-4333-8333-3333333333AA"
      const lowerUuid = upperUuid.toLowerCase()

      const parsed = parseDosClawConfig(makeAgentApiKeyEnv({ DOSCLAW_AGENT_ID: upperUuid }))
      expect(parsed).toEqual({
        authMode: "agent_api_key",
        baseUrl: DEFAULT_DOSCLAW_API_BASE_URL,
        agentApiKey: TEST_AGENT_API_KEY,
        agentId: lowerUuid,
      })

      // Even if a caller constructs a config manually with uppercase UUID, outgoing URL is canonical lowercase
      const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
        new Response(JSON.stringify({ type: "session", id: "ses_upper_uuid", agent_id: lowerUuid }), {
          status: 201,
          headers: { "content-type": "application/json" },
        })
      )
      const res = await createDosClawSession(makeAgentApiKeyConfig({ agentId: upperUuid }), {
        fetchImpl: mockFetch,
      })
      expect(res).toEqual({ status: "ok", sessionId: "ses_upper_uuid" })
      expect(mockFetch.mock.calls[0]?.[0]).toBe(`https://api.dos.ai/v1/agent/${lowerUuid}/sessions`)
    })

    it("rejects Unicode control, format, private-use, and line/paragraph separator characters in member", async () => {
      const neverFetch = vi.fn<typeof fetch>()
      for (const badMember of ["user\u0085next", "user\u200dzwj", "user\u202ertl", "user\ue000pua", "user\u2028sep"]) {
        const res = await createDosClawSession(makeAgentApiKeyConfig(), {
          member: badMember,
          fetchImpl: neverFetch,
        })
        expect(res).toEqual({ status: "error", code: "invalid_member" })
      }
      expect(neverFetch).not.toHaveBeenCalled()
    })

    it("diagnoseDosClawReadiness allows omitted DOSCLAW_API_BASE_URL in app_oauth mode (defaults to https://api.dos.ai)", () => {
      const env = makeValidEnv({ GIVE_ASSISTANT_SESSION_SECRET: VALID_SESSION_SECRET })
      delete env.DOSCLAW_API_BASE_URL
      expect(diagnoseDosClawReadiness(env)).toEqual({
        mode: "dosclaw",
        authMode: "app_oauth",
        ready: true,
        sessionSecretReady: true,
        missing: [],
        invalid: [],
        zeroAiGatewaySpend: true,
      })
    })
  })
})
