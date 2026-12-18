import { describe, expect, it, vi } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  acceptsDonations,
  clientAddress,
  clientNetwork,
  donationClientKey,
  donationCookie,
  donationCookiesToDrop,
  donationCookieToken,
  guestContribution,
  guestContributionAccess,
  ownContribution,
  PAYMENT_ACCOUNT_BATCH_CONCURRENCY,
  paymentAccount,
  paymentAccounts,
  statusTokenHash,
} from "."

const TOKEN = "0123456789abcdef".repeat(4)
// encode(sha256(decode(TOKEN, 'hex')), 'hex') computed by Postgres.
const TOKEN_SHA256 = "4884fdaafea47c29fea7159d0daddd9c085d6200e1359e85bb81736af6b7c837"
const CAMPAIGN = "22222222-2222-4222-8222-222222222222"

describe("statusTokenHash", () => {
  it("matches sha256(decode(token, 'hex')) in create_donation", () => {
    expect(statusTokenHash(TOKEN)).toBe(TOKEN_SHA256)
  })
})

describe("clientAddress", () => {
  const from = (values: Record<string, string>) => clientAddress(new Headers(values))

  it("takes the proxy's x-real-ip, else the first x-forwarded-for entry", () => {
    expect(from({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" })).toBe("203.0.113.7")
    expect(from({ "x-forwarded-for": " 198.51.100.1 , 10.0.0.1" })).toBe("198.51.100.1")
  })

  it("falls back to x-forwarded-for when x-real-ip is empty or not an address", () => {
    expect(from({ "x-real-ip": "", "x-forwarded-for": "198.51.100.1" })).toBe("198.51.100.1")
    expect(from({ "x-real-ip": "unknown", "x-forwarded-for": "198.51.100.1" })).toBe("198.51.100.1")
  })

  it("counts an IPv6 address as its /64 network", () => {
    expect(from({ "x-real-ip": "2001:db8:abcd:12:1:2:3:4" })).toBe("2001:db8:abcd:12::/64")
    expect(from({ "x-real-ip": "2001:DB8::1" })).toBe("2001:db8:0:0::/64")
    expect(from({ "x-real-ip": "2001:db8:abcd:12::ffff" })).toBe(from({ "x-real-ip": "2001:db8:abcd:12:9::1" }))
    expect(from({ "x-real-ip": "fe80::1%eth0" })).toBe("fe80:0:0:0::/64")
  })

  it("counts an IPv4-mapped IPv6 address as its IPv4 address", () => {
    expect(from({ "x-real-ip": "::ffff:203.0.113.7" })).toBe("203.0.113.7")
    expect(from({ "x-real-ip": "::ffff:cb00:7107" })).toBe("203.0.113.7")
    expect(from({ "x-real-ip": "::FFFF:CB00:7107" })).toBe("203.0.113.7")
  })

  it("is null without a valid address", () => {
    expect(from({})).toBeNull()
    expect(from({ "x-real-ip": "" })).toBeNull()
    expect(from({ "x-forwarded-for": "unknown" })).toBeNull()
    expect(from({ "x-real-ip": "203.0.113.7:443" })).toBeNull()
  })
})

describe("clientNetwork", () => {
  it("is the /48 of an IPv6 /64 and null for IPv4", () => {
    expect(clientNetwork("2001:db8:abcd:12::/64")).toBe("2001:db8:abcd::/48")
    expect(clientNetwork("2001:db8:0:0::/64")).toBe("2001:db8:0::/48")
    expect(clientNetwork("203.0.113.7")).toBeNull()
    expect(clientNetwork(null)).toBeNull()
  })
})

describe("donationClientKey", () => {
  it("is a 64-hex HMAC that depends on the address and the secret", () => {
    const key = donationClientKey("203.0.113.7", "secret")
    expect(key).toMatch(/^[0-9a-f]{64}$/)
    expect(key).toBe(donationClientKey("203.0.113.7", "secret"))
    expect(key).not.toBe(donationClientKey("203.0.113.8", "secret"))
    expect(key).not.toBe(donationClientKey("203.0.113.7", "other"))
    expect(key).not.toContain("203")
  })

  it("is null without an address or a secret", () => {
    expect(donationClientKey(null, "secret")).toBeNull()
    expect(donationClientKey("203.0.113.7", undefined)).toBeNull()
    expect(donationClientKey("203.0.113.7", "")).toBeNull()
  })
})

describe("donationCookie", () => {
  it("is a __Host- cookie on deployed hosts", () => {
    expect(donationCookie("GVABCDEFG", "give.dos.me")).toEqual({
      name: "__Host-give_dn_GVABCDEFG",
      options: { httpOnly: true, secure: true, sameSite: "lax", path: "/" },
    })
    expect(donationCookie("GVABCDEFG", "localhost").name).toBe("give_dn_GVABCDEFG")
    expect(donationCookie("GVABCDEFG", "localhost").options.secure).toBe(false)
  })

  it("only yields a well-formed token for that code", () => {
    const jar = new Map([["__Host-give_dn_GVABCDEFG", { value: TOKEN }]])
    expect(donationCookieToken(jar, "GVABCDEFG", "give.dos.me")).toBe(TOKEN)
    expect(donationCookieToken(jar, "GVABCDEFH", "give.dos.me")).toBeNull()
    expect(donationCookieToken(new Map([["give_dn_GVABCDEFG", { value: "x" }]]), "GVABCDEFG", "localhost")).toBeNull()
  })
})

describe("donationCookiesToDrop", () => {
  it("keeps the newest 19 guest donation cookies so the new one makes 20", () => {
    const names = Array.from({ length: 22 }, (_, i) => `__Host-give_dn_GVAAAAA${"23456789ABCDEFGHJKMNPQRSTUVWXYZ"[i]}`)
    expect(donationCookiesToDrop(["__Host-give_at", ...names])).toEqual(names.slice(0, 3))
    expect(donationCookiesToDrop(names.slice(0, 19))).toEqual([])
  })

  it("ignores unprefixed sibling-subdomain cookies on deployed hosts", () => {
    const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
    const hostCookies = Array.from({ length: 19 }, (_, i) => `__Host-give_dn_GVAAAAA${alphabet[i]}`)
    const tossed = Array.from({ length: 5 }, (_, i) => `give_dn_GVBBBBB${alphabet[i]}`)
    expect(donationCookiesToDrop([...tossed, ...hostCookies], "give.dos.me")).toEqual([])
    expect(donationCookiesToDrop([...hostCookies, ...tossed], "localhost")).toEqual([])
  })
})

describe("guestContribution", () => {
  const now = new Date("2026-11-01T00:00:00.000Z")
  const row = (overrides: Record<string, unknown> = {}) => ({
    id: "33333333-3333-4333-8333-333333333333",
    campaign_id: CAMPAIGN,
    intended_amount: 200000,
    received_amount: 0,
    reference_code: "GVABCDEFG",
    status: "awaiting_transfer",
    created_at: "2026-10-31T23:00:00.000Z",
    status_token_hash: `\\x${TOKEN_SHA256}`,
    status_token_expires_at: "2026-11-07T23:00:00.000Z",
    ...overrides,
  })

  it("returns the donation when the token's hash matches, without the token columns", async () => {
    const calls: Call[] = []
    const result = await guestContribution(fakeDb(() => ({ data: row() }), calls) as never, "GVABCDEFG", TOKEN, now)
    expect(result).toEqual({
      id: "33333333-3333-4333-8333-333333333333",
      campaign_id: CAMPAIGN,
      intended_amount: 200000,
      received_amount: 0,
      reference_code: "GVABCDEFG",
      status: "awaiting_transfer",
      created_at: "2026-10-31T23:00:00.000Z",
      plan_id: null,
      plan_period: null,
    })
    const call = calls[0]
    expect(call.target).toBe("contributions")
    expect(String(op(call, "select")?.[0])).not.toContain("*")
    expect(call.ops).toContainEqual(["eq", "reference_code", "GVABCDEFG"])
    expect(call.ops).toContainEqual(["is", "contributor_user_id", null])
    // The hash is compared in the app, never sent as a filter.
    expect(JSON.stringify(call.ops)).not.toContain(TOKEN_SHA256)
  })

  it.each([
    ["another donation's token", { status_token_hash: `\\x${"0".repeat(64)}` }],
    ["an expired token", { status_token_expires_at: "2026-11-01T00:00:00.000Z" }],
    ["no stored token", { status_token_hash: null, status_token_expires_at: null }],
  ])("refuses %s", async (_name, overrides) => {
    expect(
      await guestContribution(fakeDb(() => ({ data: row(overrides) })) as never, "GVABCDEFG", TOKEN, now)
    ).toBeNull()
  })

  it("does not query for a malformed token", async () => {
    const calls: Call[] = []
    expect(await guestContribution(fakeDb(() => undefined, calls) as never, "GVABCDEFG", "nope")).toBeNull()
    expect(calls).toHaveLength(0)
  })

  describe("with a tracking token from the receipt email (DOS/Give#254)", () => {
    const other = { status_token_hash: `\\x${"0".repeat(64)}` }
    const db = (token: { expires_at: string } | null, calls: Call[]) =>
      fakeDb(
        (call) =>
          call.target === "contributions"
            ? { data: row(other) }
            : { data: call.target === "contribution_access_tokens" ? token : null },
        calls
      )

    it("accepts an unexpired token of this donation, looked up by its hash", async () => {
      const calls: Call[] = []
      const access = await guestContributionAccess(
        db({ expires_at: "2026-11-05T00:00:00.000Z" }, calls) as never,
        "GVABCDEFG",
        TOKEN,
        now
      )
      expect(access?.donation.reference_code).toBe("GVABCDEFG")
      expect(access?.expiresAt).toEqual(new Date("2026-11-05T00:00:00.000Z"))
      expect(calls[1].target).toBe("contribution_access_tokens")
      expect(calls[1].ops).toContainEqual(["eq", "token_hash", `\\x${TOKEN_SHA256}`])
      expect(calls[1].ops).toContainEqual(["eq", "contribution_id", "33333333-3333-4333-8333-333333333333"])
      expect(calls[1].ops).toContainEqual(["gt", "expires_at", now.toISOString()])
    })

    it("refuses an unknown or expired one", async () => {
      expect(await guestContributionAccess(db(null, []) as never, "GVABCDEFG", TOKEN, now)).toBeNull()
      expect(
        await guestContributionAccess(db({ expires_at: now.toISOString() }, []) as never, "GVABCDEFG", TOKEN, now)
      ).toBeNull()
    })

    it("does not look one up when the status token matches", async () => {
      const calls: Call[] = []
      await guestContributionAccess(fakeDb(() => ({ data: row() }), calls) as never, "GVABCDEFG", TOKEN, now)
      expect(calls.map((c) => c.target)).toEqual(["contributions"])
    })
  })

  it("does not query for a malformed reference code", async () => {
    const calls: Call[] = []
    expect(await guestContributionAccess(fakeDb(() => undefined, calls) as never, "GV0OIL123", TOKEN, now)).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it("returns the token expiry alongside the stripped donation fields", async () => {
    const calls: Call[] = []
    const access = await guestContributionAccess(
      fakeDb(
        () => ({
          data: row({
            guest_name: "Secret Name",
            guest_email: "secret@example.com",
            public_name: "Lan",
            message: "Private note",
          }),
        }),
        calls
      ) as never,
      "GVABCDEFG",
      TOKEN,
      now
    )
    expect(access).toEqual({
      donation: {
        id: "33333333-3333-4333-8333-333333333333",
        campaign_id: CAMPAIGN,
        intended_amount: 200000,
        received_amount: 0,
        reference_code: "GVABCDEFG",
        status: "awaiting_transfer",
        created_at: "2026-10-31T23:00:00.000Z",
        plan_id: null,
        plan_period: null,
      },
      expiresAt: new Date("2026-11-07T23:00:00.000Z"),
    })
    const selected = String(op(calls[0], "select")?.[0])
    for (const pii of ["guest_name", "guest_email", "public_name", "message", "is_anonymous"]) {
      expect(selected).not.toContain(pii)
      expect(JSON.stringify(access)).not.toContain(pii)
    }
  })
})

describe("paymentAccount", () => {
  const row = (fields: Record<string, unknown> = {}) => ({
    channel: "statement_import",
    bank_bin: "970436",
    account_number: "0123456789",
    account_name: "NGUYEN VAN A",
    ...fields,
  })

  it("asks give.payment_account for the campaign's payable account", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: row() }), calls)
    expect(await paymentAccount(db as never, CAMPAIGN)).toEqual({
      bank_bin: "970436",
      account_number: "0123456789",
      account_name: "NGUYEN VAN A",
      tingee_va_account_number: null,
      tingee_link_mode: null,
    })
    expect(calls).toHaveLength(1)
    expect(calls[0].target).toBe("rpc:payment_account")
    expect(op(calls[0], "args")).toEqual([{ p_campaign_id: CAMPAIGN }])
    expect(op(calls[0], "select")).toEqual([
      "channel, bank_bin, account_number, account_name, tingee_va_account_number, tingee_link_mode",
    ])
    expect(op(calls[0], "maybeSingle")).toEqual([])
  })

  it("returns active Tingee VA metadata and degrades cleanly on pre-migration databases (42703/PGRST204)", async () => {
    const vaDb = fakeDb(() => ({
      data: row({ tingee_va_account_number: " VQR963388001 ", tingee_link_mode: "va" }),
    }))
    expect(await paymentAccount(vaDb as never, CAMPAIGN)).toEqual({
      bank_bin: "970436",
      account_number: "0123456789",
      account_name: "NGUYEN VAN A",
      tingee_va_account_number: "VQR963388001",
      tingee_link_mode: "va",
    })

    for (const code of ["42703", "PGRST204"]) {
      const calls: Call[] = []
      const preMigDb = fakeDb((call) => {
        const selected = String(op(call, "select")?.[0] ?? "")
        if (selected.includes("tingee_va_account_number")) {
          return { error: { code, message: "column does not exist" } }
        }
        return { data: row() }
      }, calls)
      expect(await paymentAccount(preMigDb as never, CAMPAIGN)).toEqual({
        bank_bin: "970436",
        account_number: "0123456789",
        account_name: "NGUYEN VAN A",
        tingee_va_account_number: null,
        tingee_link_mode: null,
      })
      expect(calls).toHaveLength(2)
      expect(op(calls[1], "select")).toEqual(["channel, bank_bin, account_number, account_name"])
    }
  })

  it("shows nothing when the database returns no account", async () => {
    expect(await paymentAccount(fakeDb(() => ({ data: null })) as never, CAMPAIGN)).toBeNull()
  })

  it("shows no bank details for a wallet", async () => {
    const wallet = row({ channel: "crypto", bank_bin: null, account_number: null, account_name: null })
    expect(await paymentAccount(fakeDb(() => ({ data: wallet })) as never, CAMPAIGN)).toBeNull()
  })

  it("passes database errors on", async () => {
    const db = fakeDb(() => ({ error: { code: "42501", message: "permission denied" } }))
    await expect(paymentAccount(db as never, CAMPAIGN)).rejects.toMatchObject({ code: "42501" })
  })
})

describe("paymentAccounts", () => {
  const row = (accountNumber: string) => ({
    channel: "statement_import",
    bank_bin: "970436",
    account_number: accountNumber,
    account_name: "NGUYEN VAN A",
  })

  it("returns an empty map without touching the database for an empty list", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: row("0000") }), calls)
    expect(await paymentAccounts(db as never, [])).toEqual(new Map())
    expect(calls).toHaveLength(0)
  })

  it("deduplicates campaign ids and isolates per-campaign errors", async () => {
    const c1 = "11111111-1111-4111-8111-111111111111"
    const c2 = "22222222-2222-4222-8222-222222222222"
    const c3 = "33333333-3333-4333-8333-333333333333"
    const calls: Call[] = []
    const onError = vi.fn()
    const db = fakeDb((call) => {
      const id = (op(call, "args")?.[0] as { p_campaign_id: string }).p_campaign_id
      if (id === c1) return { data: row("1111") }
      if (id === c2) return { data: null }
      return { error: { code: "57014", message: "timeout" } }
    }, calls)

    const result = await paymentAccounts(db as never, [c1, c2, c1, c3, c2], { onError })
    expect(calls).toHaveLength(3)
    expect(result.get(c1)).toEqual({
      bank_bin: "970436",
      account_number: "1111",
      account_name: "NGUYEN VAN A",
      tingee_va_account_number: null,
      tingee_link_mode: null,
    })
    expect(result.get(c2)).toBeNull()
    expect(result.has(c3)).toBe(false)
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith(c3, expect.objectContaining({ code: "57014" }))
  })

  it("bounds concurrent RPCs to the configured concurrency limit", async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`)
    let inFlight = 0
    let peak = 0
    const db = {
      rpc: (_fn: string, args: { p_campaign_id: string }) => ({
        select: () => ({
          maybeSingle: async () => {
            inFlight += 1
            peak = Math.max(peak, inFlight)
            await new Promise((resolve) => setTimeout(resolve, 5))
            inFlight -= 1
            return { data: row(args.p_campaign_id.slice(-4)), error: null }
          },
        }),
      }),
    }

    const result = await paymentAccounts(db as never, ids)
    expect(result.size).toBe(12)
    expect(peak).toBeGreaterThan(1)
    expect(peak).toBeLessThanOrEqual(PAYMENT_ACCOUNT_BATCH_CONCURRENCY)

    const fallback = await paymentAccounts(db as never, ids.slice(0, 3), { concurrency: Number.NaN })
    expect(fallback.size).toBe(3)
  })
})

describe("acceptsDonations", () => {
  const now = new Date("2026-11-10T00:00:00Z")
  const live = {
    type: "give" as const,
    status: "live",
    starts_at: "2026-11-01T00:00:00Z",
    ends_at: "2026-12-01T00:00:00Z",
  }

  it("mirrors the create_donation checks", () => {
    expect(acceptsDonations(live, now)).toBe(true)
    expect(acceptsDonations({ ...live, starts_at: null, ends_at: null }, now)).toBe(true)
    expect(acceptsDonations({ ...live, type: "back" }, now)).toBe(false)
    expect(acceptsDonations({ ...live, status: "closed" }, now)).toBe(false)
    expect(acceptsDonations({ ...live, ends_at: "2026-11-10T00:00:00Z" }, now)).toBe(false)
    expect(acceptsDonations({ ...live, starts_at: "2026-11-11T00:00:00Z" }, now)).toBe(false)
  })
})

describe("ownContribution (monthly plans, DOS/Give#276)", () => {
  it("reads the donor's own donation with its plan month, matching the user", async () => {
    const calls: Call[] = []
    const row = {
      id: "33333333-3333-4333-8333-333333333333",
      campaign_id: CAMPAIGN,
      intended_amount: 200000,
      received_amount: 0,
      reference_code: "GVABCDEFG",
      status: "awaiting_transfer",
      created_at: "2026-11-05T01:00:00.000Z",
      plan_id: "44444444-4444-4444-8444-444444444444",
      plan_period: "2026-11-01",
    }
    const db = fakeDb(() => ({ data: row }), calls)
    expect(await ownContribution(db as never, "11111111-1111-4111-8111-111111111111", "GVABCDEFG")).toEqual(row)
    const selected = String(op(calls[0], "select")?.[0])
    expect(selected).toContain("plan_id")
    expect(selected).toContain("plan_period")
    expect(selected).not.toContain("*")
    expect(calls[0].ops).toContainEqual(["eq", "contributor_user_id", "11111111-1111-4111-8111-111111111111"])
  })
})
