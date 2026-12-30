import { beforeEach, describe, expect, it, vi } from "vitest"

import { NEUTRAL_SUBSCRIBE_MESSAGE } from "@/lib/campaign-email-alerts"

const state = vi.hoisted(() => ({
  headers: new Headers({ "x-vercel-forwarded-for": "203.0.113.10" }),
  subscribeResult: { ok: true, message: "", sentConfirmation: true } as
    { ok: true; message: string; sentConfirmation: boolean } | { ok: false; message: string; rateLimited?: boolean },
  subscribeMock: vi.fn(),
}))

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => state.headers),
}))

vi.mock("@/server/email/campaign-alerts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/email/campaign-alerts")>()
  return {
    ...actual,
    subscribeToCampaignEmailAlerts: (...args: unknown[]) => {
      state.subscribeMock(...args)
      return Promise.resolve(state.subscribeResult)
    },
  }
})

const { subscribeCampaignEmailAlert } = await import("./email-alert-actions")

const CAMPAIGN_ID = "11111111-1111-4111-8111-111111111111"

beforeEach(() => {
  state.subscribeMock.mockClear()
  state.subscribeResult = { ok: true, message: NEUTRAL_SUBSCRIBE_MESSAGE, sentConfirmation: true }
})

describe("subscribeCampaignEmailAlert server action (DOS/Give#1178)", () => {
  it("silently returns neutral success without calling backend when honeypot field is filled", async () => {
    const form = new FormData()
    form.set("email", "bot@spam.invalid")
    form.set("website", "https://spam.example")

    const result = await subscribeCampaignEmailAlert(CAMPAIGN_ID, { status: "idle" }, form)
    expect(result).toEqual({ status: "success", message: NEUTRAL_SUBSCRIBE_MESSAGE })
    expect(state.subscribeMock).not.toHaveBeenCalled()
  })

  it("derives ephemeral clientKey from request headers and returns neutral success", async () => {
    const form = new FormData()
    form.set("email", "donor@example.com")

    const result = await subscribeCampaignEmailAlert(CAMPAIGN_ID, { status: "idle" }, form)
    expect(result).toEqual({ status: "success", message: NEUTRAL_SUBSCRIBE_MESSAGE })
    expect(state.subscribeMock).toHaveBeenCalledTimes(1)
    const callArg = state.subscribeMock.mock.calls[0]?.[0] as {
      campaignId: string
      email: string
      clientKey: string
    }
    expect(callArg.campaignId).toBe(CAMPAIGN_ID)
    expect(callArg.email).toBe("donor@example.com")
    expect(callArg.clientKey).toBeTruthy()
    expect(callArg.clientKey).not.toContain("203.0.113.10")
  })

  it("propagates validation or rate-limit errors cleanly", async () => {
    state.subscribeResult = { ok: false, rateLimited: true, message: "Bạn thao tác quá nhanh." }
    const form = new FormData()
    form.set("email", "donor@example.com")

    const result = await subscribeCampaignEmailAlert(CAMPAIGN_ID, { status: "idle" }, form)
    expect(result).toEqual({ status: "error", message: "Bạn thao tác quá nhanh." })
  })
})
