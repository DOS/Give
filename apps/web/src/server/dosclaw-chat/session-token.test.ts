import { describe, expect, it, vi } from "vitest"

vi.mock("server-only", () => ({}))

import {
  ASSISTANT_SESSION_TOKEN_PREFIX,
  ASSISTANT_SESSION_TTL_SECONDS,
  signAssistantSessionToken,
  verifyAssistantSessionToken,
  verifyAssistantSessionTokenSignature,
} from "./session-token"

const TEST_SECRET = "test-assistant-hmac-secret-32-bytes-minimum"
const TEST_CAMPAIGN_ID = "11111111-1111-4111-8111-111111111111"

describe("session-token", () => {
  it("signs and verifies a valid opaque give_dc_ token with 12h TTL", () => {
    const nowMs = 1_770_000_000_000
    const token = signAssistantSessionToken(
      {
        sid: "ses_abc123",
        mode: "organizer",
        actorHash: "actor_hash_alice",
        provider: "dosclaw",
        campaignId: TEST_CAMPAIGN_ID,
        scope: "content_only",
      },
      { secretOverride: TEST_SECRET, nowMs }
    )

    expect(token.startsWith(ASSISTANT_SESSION_TOKEN_PREFIX)).toBe(true)

    const claims = verifyAssistantSessionToken(
      token,
      { actorHash: "actor_hash_alice", mode: "organizer" },
      { secretOverride: TEST_SECRET, nowMs: nowMs + 60_000 }
    )
    expect(claims).toEqual({
      sid: "ses_abc123",
      mode: "organizer",
      actorHash: "actor_hash_alice",
      provider: "dosclaw",
      campaignId: TEST_CAMPAIGN_ID,
      scope: "content_only",
      iat: 1_770_000_000,
      exp: 1_770_000_000 + ASSISTANT_SESSION_TTL_SECONDS,
    })
  })

  it("rejects tampered payload or signature (fail-closed null)", () => {
    const nowMs = 1_770_000_000_000
    const token = signAssistantSessionToken(
      {
        sid: "ses_abc123",
        mode: "public",
        actorHash: "actor_ip_1",
        provider: "guided",
      },
      { secretOverride: TEST_SECRET, nowMs }
    )

    const [prefixAndPayload, sig] = token.split(".")
    // Flip a character in the signature
    const flippedSig = (sig[0] === "a" ? "b" : "a") + sig.slice(1)
    expect(
      verifyAssistantSessionToken(
        `${prefixAndPayload}.${flippedSig}`,
        { actorHash: "actor_ip_1", mode: "public" },
        { secretOverride: TEST_SECRET, nowMs }
      )
    ).toBeNull()

    // Tamper with payload (escalate mode to admin) keeping original sig
    const payloadB64 = prefixAndPayload.slice(ASSISTANT_SESSION_TOKEN_PREFIX.length)
    const decoded = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as Record<string, unknown>
    decoded.mode = "admin"
    const tamperedPayloadB64 = Buffer.from(JSON.stringify(decoded), "utf8").toString("base64url")
    expect(
      verifyAssistantSessionToken(
        `${ASSISTANT_SESSION_TOKEN_PREFIX}${tamperedPayloadB64}.${sig}`,
        { actorHash: "actor_ip_1", mode: "admin" },
        { secretOverride: TEST_SECRET, nowMs }
      )
    ).toBeNull()
  })

  it("rejects expired tokens, mismatched actorHash, mismatched mode, and wrong secret", () => {
    const nowMs = 1_770_000_000_000
    const token = signAssistantSessionToken(
      {
        sid: "ses_exp_01",
        mode: "organizer",
        actorHash: "actor_user_1",
        provider: "dosclaw",
      },
      { secretOverride: TEST_SECRET, nowMs }
    )

    // Expired at exact exp boundary
    expect(
      verifyAssistantSessionToken(
        token,
        { actorHash: "actor_user_1", mode: "organizer" },
        { secretOverride: TEST_SECRET, nowMs: nowMs + ASSISTANT_SESSION_TTL_SECONDS * 1000 }
      )
    ).toBeNull()

    // Mismatched actorHash
    expect(
      verifyAssistantSessionToken(
        token,
        { actorHash: "actor_user_2", mode: "organizer" },
        { secretOverride: TEST_SECRET, nowMs }
      )
    ).toBeNull()

    // Mismatched mode
    expect(
      verifyAssistantSessionToken(
        token,
        { actorHash: "actor_user_1", mode: "admin" },
        { secretOverride: TEST_SECRET, nowMs }
      )
    ).toBeNull()

    // Different secret
    expect(
      verifyAssistantSessionToken(
        token,
        { actorHash: "actor_user_1", mode: "organizer" },
        { secretOverride: "different-secret-value" }
      )
    ).toBeNull()

    // Malformed / non-string
    expect(verifyAssistantSessionTokenSignature(null, { secretOverride: TEST_SECRET })).toBeNull()
    expect(verifyAssistantSessionTokenSignature("invalid_prefix.abc", { secretOverride: TEST_SECRET })).toBeNull()
    expect(verifyAssistantSessionTokenSignature("give_dc_a.b.c", { secretOverride: TEST_SECRET })).toBeNull()
  })

  it("resolves secret priority GIVE_ASSISTANT_SESSION_SECRET > DOSCLAW_SESSION_SECRET > SESSION_SECRET > ephemeral", () => {
    const nowMs = 1_770_000_000_000
    const envWithPrimary = {
      GIVE_ASSISTANT_SESSION_SECRET: "primary-secret",
      DOSCLAW_SESSION_SECRET: "secondary-secret",
      SESSION_SECRET: "tertiary-secret",
    }
    const t1 = signAssistantSessionToken(
      { sid: "ses_p1", mode: "public", actorHash: "a1", provider: "guided" },
      { env: envWithPrimary, nowMs }
    )
    expect(verifyAssistantSessionToken(t1, { actorHash: "a1" }, { env: envWithPrimary, nowMs })).not.toBeNull()
    expect(
      verifyAssistantSessionToken(t1, { actorHash: "a1" }, { secretOverride: "secondary-secret", nowMs })
    ).toBeNull()

    // Process-scoped ephemeral fallback works round-trip when env has no secrets
    const tEphemeral = signAssistantSessionToken(
      { sid: "ses_ep1", mode: "public", actorHash: "a2", provider: "guided" },
      { env: {}, nowMs }
    )
    expect(verifyAssistantSessionToken(tEphemeral, { actorHash: "a2" }, { env: {}, nowMs })).not.toBeNull()
  })
})
