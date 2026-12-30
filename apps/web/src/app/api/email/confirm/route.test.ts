import { createHash } from "node:crypto"
import { NextRequest } from "next/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call, type Handler } from "@/test/fake-db"

const VALID_TOKEN = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef0123456789_"
const TOKEN_HASH = createHash("sha256").update(VALID_TOKEN, "utf8").digest("hex")
const CAMPAIGN_ID = "11111111-1111-4111-8111-111111111111"

const state = vi.hoisted(() => ({
  handler: (() => undefined) as Handler,
  calls: [] as Call[],
}))

vi.mock("@/lib/supabase", () => ({
  dbService: () => fakeDb((call) => state.handler(call), state.calls),
}))

const { GET, POST } = await import("./route")

function post(body: Record<string, string>) {
  return new NextRequest("https://give.vn/api/email/confirm", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  })
}

beforeEach(() => {
  state.calls.length = 0
  state.handler = () => undefined
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

describe("GET /api/email/confirm (DOS/Give#1178)", () => {
  it("never mutates on GET and redirects to /email/confirm with no-store & noindex headers", () => {
    const res = GET(new NextRequest(`https://give.vn/api/email/confirm?token=${VALID_TOKEN}&slug=xay-truong`))
    expect(res.status).toBe(303)
    expect(res.headers.get("location")).toBe(`https://give.vn/email/confirm?token=${VALID_TOKEN}&slug=xay-truong`)
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow")
    expect(res.headers.get("referrer-policy")).toBe("no-referrer")
    expect(state.calls).toHaveLength(0)
  })

  it("strips malformed tokens on GET redirect", () => {
    const res = GET(new NextRequest("https://give.vn/api/email/confirm?token=bad"))
    expect(res.headers.get("location")).toBe("https://give.vn/email/confirm")
  })
})

describe("POST /api/email/confirm (DOS/Give#1178)", () => {
  it("hashes the token, confirms subscription, resolves campaign slug, and redirects to result=confirmed", async () => {
    state.handler = (call) => {
      if (call.target === "rpc:confirm_campaign_email_subscription") {
        return { data: [{ confirmed: true, campaign_id: CAMPAIGN_ID, status: "confirmed" }] }
      }
      if (call.target === "campaigns") return { data: { slug: "xay-truong-ban-may" } }
      return undefined
    }

    const res = await POST(post({ token: VALID_TOKEN }))
    expect(res.status).toBe(303)
    expect(res.headers.get("location")).toBe("https://give.vn/email/confirm?result=confirmed&slug=xay-truong-ban-may")
    expect(res.headers.get("cache-control")).toBe("no-store")
    expect(state.calls[0]?.target).toBe("rpc:confirm_campaign_email_subscription")
    expect(op(state.calls[0], "args")).toEqual([{ p_confirm_token_hash: TOKEN_HASH }])
  })

  it("redirects expired, invalid, and database-error responses safely", async () => {
    state.handler = () => ({ data: [{ confirmed: false, status: "expired" }] })
    const expired = await POST(post({ token: VALID_TOKEN, slug: "xay-truong" }))
    expect(expired.headers.get("location")).toBe("https://give.vn/email/confirm?result=expired&slug=xay-truong")

    state.calls.length = 0
    const bad = await POST(post({ token: "not-valid" }))
    expect(bad.headers.get("location")).toBe("https://give.vn/email/confirm?result=invalid")
    expect(state.calls).toHaveLength(0)

    state.handler = () => ({ error: { code: "57014", message: "timeout" } })
    const err = await POST(post({ token: VALID_TOKEN }))
    expect(err.headers.get("location")).toBe(`https://give.vn/email/confirm?result=error&token=${VALID_TOKEN}`)
  })
})
