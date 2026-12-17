import { describe, expect, it } from "vitest"

import type { Db } from "@/lib/campaigns"
import type { AuditEntry } from "@/lib/statement-import"
import { fakeDb, op, type Call } from "@/test/fake-db"

import {
  ADMIN_AUDIT_COLUMNS,
  ADMIN_AUDIT_CSV_HEADERS,
  ADMIN_AUDIT_MAX_PAGE,
  adminAuditExportFilename,
  adminAuditExportHref,
  adminAuditHref,
  applyAdminAuditFilters,
  auditActionLabel,
  auditActorLabel,
  auditDomainOf,
  auditEntityLabel,
  buildAdminAuditCsv,
  buildStaffLabelMap,
  formatStaffOptionLabel,
  hasActiveAdminAuditFilters,
  isSensitiveAuditKey,
  listAdminAuditExport,
  listAdminAuditPage,
  parseAdminAuditFilters,
  parseVnDate,
  REDACTED_VALUE,
  redactSensitiveString,
  sanitizeAuditPayload,
  summarizeAuditEntry,
  vnDateRangeBounds,
  vnDayStartUtc,
  vnNextDayStartUtc,
} from "./admin-audit"

const UUID_A = "11111111-1111-4111-8111-111111111111"
const UUID_B = "22222222-2222-4222-8222-222222222222"

function makeEntry(overrides: Partial<AuditEntry> & { id: number }): AuditEntry {
  return {
    actor_id: UUID_A,
    action: "campaign.transition",
    entity: "campaign",
    entity_id: UUID_B,
    before: { status: "in_review" },
    after: { status: "live", reason: "Đủ hồ sơ" },
    created_at: "2026-11-10T03:00:00.000Z",
    ...overrides,
  }
}

describe("parseAdminAuditFilters & URL builders (DOS/Give#421)", () => {
  it("normalizes defaults and valid filters cleanly", () => {
    const empty = parseAdminAuditFilters({})
    expect(empty).toEqual({
      domain: "all",
      entity: null,
      entityId: null,
      invalidEntityId: false,
      rawEntityId: "",
      actor: "all",
      from: null,
      to: null,
      page: 1,
    })
    expect(hasActiveAdminAuditFilters(empty)).toBe(false)
    expect(adminAuditHref(empty)).toBe("/admin/audit")
    expect(adminAuditExportHref(empty)).toBe("/admin/audit/export")
    expect(adminAuditExportFilename(empty)).toBe("give-nhat-ky-kiem-toan.csv")

    const valid = parseAdminAuditFilters({
      domain: "reconciliation",
      entity: "bank_transaction",
      entity_id: `  ${UUID_B.toUpperCase()}  `,
      actor: UUID_A.toUpperCase(),
      from: "2026-11-01",
      to: "2026-11-30",
      page: "3",
    })
    expect(valid).toEqual({
      domain: "reconciliation",
      entity: "bank_transaction",
      entityId: UUID_B,
      invalidEntityId: false,
      rawEntityId: UUID_B.toUpperCase(),
      actor: UUID_A,
      from: "2026-11-01",
      to: "2026-11-30",
      page: 3,
    })
    expect(hasActiveAdminAuditFilters(valid)).toBe(true)
    expect(adminAuditHref(valid)).toBe(
      `/admin/audit?domain=reconciliation&entity=bank_transaction&entity_id=${UUID_B}&actor=${UUID_A}&from=2026-11-01&to=2026-11-30&page=3`
    )
    expect(adminAuditExportHref(valid)).toBe(
      `/admin/audit/export?domain=reconciliation&entity=bank_transaction&entity_id=${UUID_B}&actor=${UUID_A}&from=2026-11-01&to=2026-11-30`
    )
    expect(adminAuditExportFilename(valid)).toBe(
      "give-nhat-ky-kiem-toan-reconciliation-bank-transaction-2026-11-01-2026-11-30.csv"
    )
  })

  it("flags invalid entity_id, rejects bad domains/entities/actors/dates, swaps reversed dates, and clamps page", () => {
    const parsed = parseAdminAuditFilters({
      domain: "evil;drop",
      entity: "unknown_table",
      entity_id: "not-a-uuid",
      actor: "bad-actor",
      from: "2026-11-20",
      to: "2026-11-05",
      page: "999999999999",
    })
    expect(parsed.domain).toBe("all")
    expect(parsed.entity).toBeNull()
    expect(parsed.entityId).toBeNull()
    expect(parsed.invalidEntityId).toBe(true)
    expect(parsed.rawEntityId).toBe("not-a-uuid")
    expect(parsed.actor).toBe("all")
    expect(parsed.from).toBe("2026-11-05")
    expect(parsed.to).toBe("2026-11-20")
    expect(parsed.page).toBe(ADMIN_AUDIT_MAX_PAGE)
  })

  it("accepts actor=system and validates Vietnam calendar dates strictly", () => {
    expect(parseAdminAuditFilters({ actor: "system" }).actor).toBe("system")
    expect(parseVnDate("2026-02-28")).toBe("2026-02-28")
    expect(parseVnDate("2026-02-30")).toBeNull()
    expect(parseVnDate("2024-02-29")).toBe("2024-02-29")
    expect(parseVnDate("2025-02-29")).toBeNull()
    expect(parseVnDate("1999-01-01")).toBeNull()
    expect(parseVnDate("2026-13-01")).toBeNull()
  })

  it("computes exact half-open [gte, lt) UTC bounds in fixed Vietnam UTC+07:00", () => {
    expect(vnDayStartUtc("2026-01-01")).toBe("2025-12-31T17:00:00.000Z")
    expect(vnNextDayStartUtc("2026-01-01")).toBe("2026-01-01T17:00:00.000Z")
    expect(vnDateRangeBounds("2026-11-01", "2026-11-10")).toEqual({
      gte: "2026-10-31T17:00:00.000Z",
      lt: "2026-11-10T17:00:00.000Z",
    })
  })
})

describe("auditDomainOf", () => {
  it("maps every domain and cross-entity action consistently", () => {
    expect(auditDomainOf({ entity: "bank_transaction", action: "bank_transaction.manual_match" })).toBe(
      "reconciliation"
    )
    expect(
      auditDomainOf({ entity: "bank_transaction_source", action: "bank_transaction_source.enrich_bank_reference" })
    ).toBe("reconciliation")
    expect(auditDomainOf({ entity: "tingee_bank_id_rule", action: "tingee_bank_id_rule.set" })).toBe("reconciliation")
    expect(auditEntityLabel("bank_transaction_source")).toBe("Nguồn giao dịch ngân hàng")
    expect(auditEntityLabel("tingee_bank_id_rule")).toBe("Quy tắc khớp mã Tingee")
    expect(auditActionLabel("tingee_bank_id_rule.set")).toBe("Cập nhật quy tắc khớp mã ngân hàng Tingee")
    expect(auditActionLabel("bank_transaction_source.enrich_bank_reference")).toBe(
      "Bổ sung mã tham chiếu ngân hàng từ Tingee"
    )
    expect(auditDomainOf({ entity: "campaign", action: "campaign_statement_trust.restore" })).toBe("reconciliation")
    expect(auditDomainOf({ entity: "campaign", action: "campaign.transition" })).toBe("campaigns")
    expect(auditDomainOf({ entity: "receiving_account", action: "receiving_account.review" })).toBe("accounts")
    expect(auditDomainOf({ entity: "organizer", action: "organizer.verification" })).toBe("accounts")
    expect(auditDomainOf({ entity: "campaign_report", action: "campaign.report" })).toBe("moderation")
    expect(auditDomainOf({ entity: "campaign", action: "campaign_reports.moderate" })).toBe("moderation")
    expect(auditDomainOf({ entity: "admin", action: "admin.grant" })).toBe("roles")
    expect(auditDomainOf({ entity: "outbox", action: "outbox.retry" })).toBe("system")
    expect(auditDomainOf({ entity: "inbound_event", action: "inbound_event.retry" })).toBe("system")
    expect(auditDomainOf({ entity: "campaign", action: "campaign.finalize_failed" })).toBe("system")
    expect(auditDomainOf({ entity: "future_entity", action: "future.event" })).toBe("other")
  })
})

describe("recursive sanitization & redaction", () => {
  it("identifies sensitive keys across snake_case and camelCase without false positives", () => {
    for (const key of [
      "email",
      "guest_email",
      "actorEmail",
      "phone",
      "guestPhone",
      "mobile_number",
      "accessToken",
      "refresh_token",
      "webhook_secret",
      "apiKey",
      "password",
      "authorization",
      "raw_memo",
      "transfer_description",
      "bank_description",
      "raw_row",
      "account_number",
      "bankAccountNo",
      "account_name",
      "sender_name",
      "legal_name",
      "shipping_address",
      "shippingAddress",
      "home_address",
      "cccd",
    ]) {
      expect(isSensitiveAuditKey(key), `expected ${key} to be sensitive`).toBe(true)
    }

    for (const safeKey of [
      "status",
      "reason",
      "note",
      "amount",
      "bucket",
      "resolution",
      "campaign_id",
      "receiving_account_id",
      "bank_transaction_id",
      "bank_bin",
      "bank_fee",
      "role",
      "attempts",
      "sqlstate",
    ]) {
      expect(isSensitiveAuditKey(safeKey), `expected ${safeKey} to remain visible`).toBe(false)
    }
  })

  it("redacts nested sensitive subtrees, inline PII, cycles, and deep payloads", () => {
    const raw: Record<string, unknown> = {
      status: "live",
      amount: 500_000,
      email: "donor@example.vn",
      nested: {
        shippingAddress: { street: "123 Lê Lợi", city: "HCM" },
        rawMemo: "MBVCB.123.NGUYEN VAN A.0912345678",
        bankAccountNumber: "012345678901",
        safe_id: UUID_B,
        items: [
          {
            access_token: "secret-abc-123",
            note: "Liên hệ test@dos.me hoặc 0912345678 với Bearer abcdefgh123456",
          },
        ],
      },
      reason: `Lỗi gọi API với eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.sig12345678 và sk_live_1234567890abcd`,
    }

    const sanitized = sanitizeAuditPayload(raw)!
    expect(sanitized.status).toBe("live")
    expect(sanitized.amount).toBe(500_000)
    expect(sanitized.email).toBe(REDACTED_VALUE)

    const nested = sanitized.nested as Record<string, unknown>
    expect(nested.shippingAddress).toBe(REDACTED_VALUE)
    expect(nested.rawMemo).toBe(REDACTED_VALUE)
    expect(nested.bankAccountNumber).toBe(REDACTED_VALUE)
    expect(nested.safe_id).toBe(UUID_B)

    const item = (nested.items as Record<string, unknown>[])[0]!
    expect(item.access_token).toBe(REDACTED_VALUE)
    expect(String(item.note)).not.toContain("test@dos.me")
    expect(String(item.note)).not.toContain("0912345678")
    expect(String(item.note)).not.toContain("abcdefgh123456")

    expect(String(sanitized.reason)).not.toContain("eyJhbGci")
    expect(String(sanitized.reason)).not.toContain("sk_live_")

    // Circular object guard
    const cyclic: Record<string, unknown> = { status: "ok" }
    cyclic.self = cyclic
    expect(sanitizeAuditPayload(cyclic)).toEqual({ status: "ok", self: REDACTED_VALUE })

    // Inline redaction preserves UUIDs and VND amounts
    expect(redactSensitiveString(`Chiến dịch ${UUID_A} nhận 20000000 VND`)).toBe(
      `Chiến dịch ${UUID_A} nhận 20000000 VND`
    )

    // Vietnamese 4-3-3, 3-3-4, and "+84 " phone formats are all redacted
    for (const phone of [
      "0912 345 678",
      "0912.345.678",
      "0912-345-678",
      "+84 912 345 678",
      "+84 90 123 4567",
      "+84-912-345-678",
    ]) {
      const redacted = redactSensitiveString(`Liên hệ ${phone} để đối soát`)
      expect(redacted, `expected ${phone} to be redacted`).toBe(`Liên hệ ${REDACTED_VALUE} để đối soát`)
    }

    // Linear-time email regex guard against quadratic ReDoS on pathological 40 KB input
    const started = performance.now()
    const pathological = redactSensitiveString(".a".repeat(20_000))
    const elapsedMs = performance.now() - started
    expect(pathological.length).toBeLessThanOrEqual(200)
    expect(elapsedMs).toBeLessThan(200)

    // Prototype-key safety: "__proto__" cannot mutate prototypes
    const protoPayload = JSON.parse('{"__proto__":{"polluted":true},"status":"ok"}') as Record<string, unknown>
    const protoSanitized = sanitizeAuditPayload(protoPayload)!
    expect(Object.getPrototypeOf(protoSanitized)).toBeNull()
    expect(protoSanitized.status).toBe("ok")
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined()

    // Surrogate-pair-safe truncation never leaves a lone high surrogate before "…"
    const boundaryEmoji = `${"a".repeat(198)}🎉tail`
    const truncated = redactSensitiveString(boundaryEmoji)
    expect(truncated).toBe(`${"a".repeat(198)}…`)
    expect(truncated.isWellFormed()).toBe(true)
  })

  it("never exposes staff emails in actor labels and summarizes before/after safely", () => {
    const staffMap = buildStaffLabelMap([
      { user_id: UUID_A, role: "admin", display_name: "Nguyễn An" },
      { user_id: UUID_B, role: "finance", display_name: "finance@dos.me" },
    ])
    expect(auditActorLabel(null, staffMap)).toBe("Hệ thống (tự động)")
    expect(auditActorLabel(UUID_A, staffMap)).toBe("Nguyễn An (Quản trị viên)")
    expect(auditActorLabel(UUID_B, staffMap)).toBe(`Tài chính (${UUID_B.slice(0, 8)})`)
    expect(formatStaffOptionLabel({ user_id: UUID_B, role: "moderator", display_name: null })).toBe(
      `Kiểm duyệt viên (${UUID_B.slice(0, 8)})`
    )

    const summary = summarizeAuditEntry({
      before: { status: "in_review", email: "old@dos.me" },
      after: { status: "live", email: "new@dos.me", phone: "+84912345678" },
    })
    expect(summary.changeSummary).toContain("status: in_review → live")
    expect(summary.changeSummary).not.toContain("old@dos.me")
    expect(summary.changeSummary).not.toContain("new@dos.me")
    expect(summary.changeSummary).not.toContain("912345678")
  })
})

describe("PostgREST query builders, PGRST103 pagination, and bounded keyset CSV export", () => {
  it("applies exact PostgREST clauses for domains, entity, entity_id, actor, and Vietnam dates", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: [], count: 0 }), calls) as unknown as Db

    const filters = parseAdminAuditFilters({
      domain: "reconciliation",
      entity: "bank_transaction",
      entity_id: UUID_B,
      actor: "system",
      from: "2026-11-01",
      to: "2026-11-02",
    })
    await listAdminAuditPage(db, filters, 25)

    expect(calls).toHaveLength(1)
    expect(calls[0]!.target).toBe("audit_log")
    expect(op(calls[0], "select")?.[0]).toBe(ADMIN_AUDIT_COLUMNS)
    expect(calls[0]!.ops).toContainEqual([
      "or",
      'entity.in.(bank_transaction,bank_transaction_source,statement_import_row,statement_review_settings,tingee_bank_id_rule,own_account_transfer),action.in.("campaign_statement_trust.restore")',
    ])
    expect(calls[0]!.ops).toContainEqual(["eq", "entity", "bank_transaction"])
    expect(calls[0]!.ops).toContainEqual(["eq", "entity_id", UUID_B])
    expect(calls[0]!.ops).toContainEqual(["is", "actor_id", null])
    expect(calls[0]!.ops).toContainEqual(["gte", "created_at", "2026-10-31T17:00:00.000Z"])
    expect(calls[0]!.ops).toContainEqual(["lt", "created_at", "2026-11-02T17:00:00.000Z"])
    expect(calls[0]!.ops).toContainEqual(["order", "id", { ascending: false }])
    expect(calls[0]!.ops).toContainEqual(["range", 0, 24])
  })

  it("applies domain predicates for campaigns, accounts, moderation, roles, and system", () => {
    const recordOps = (domain: string) => {
      const ops: [string, ...unknown[]][] = []
      const stub = {
        eq: (...a: unknown[]) => (ops.push(["eq", ...a]), stub),
        in: (...a: unknown[]) => (ops.push(["in", ...a]), stub),
        is: (...a: unknown[]) => (ops.push(["is", ...a]), stub),
        not: (...a: unknown[]) => (ops.push(["not", ...a]), stub),
        or: (...a: unknown[]) => (ops.push(["or", ...a]), stub),
        gte: (...a: unknown[]) => (ops.push(["gte", ...a]), stub),
        lt: (...a: unknown[]) => (ops.push(["lt", ...a]), stub),
      }
      applyAdminAuditFilters(stub, parseAdminAuditFilters({ domain }))
      return ops
    }

    expect(recordOps("all")).toEqual([])
    expect(recordOps("roles")).toEqual([["eq", "entity", "admin"]])
    expect(recordOps("accounts")).toEqual([
      ["in", "entity", ["receiving_account", "account_binding", "account_swap_request", "organizer"]],
    ])
    expect(recordOps("campaigns")[0]?.[0]).toBe("in")
    expect(recordOps("campaigns")[1]?.[0]).toBe("not")
    expect(recordOps("moderation")[0]?.[0]).toBe("or")
    expect(recordOps("system")[0]?.[0]).toBe("or")
  })

  it("recovers cleanly from PGRST103 by counting and clamping to the last valid page", async () => {
    const calls: Call[] = []
    const db = fakeDb((call) => {
      const selectOpts = op(call, "select")?.[1] as { head?: boolean } | undefined
      if (selectOpts?.head) return { count: 3 }
      const range = op(call, "range") as [number, number] | undefined
      if (range && range[0] >= 3) {
        return { error: { code: "PGRST103", message: "Requested range not satisfiable" } }
      }
      return { data: [makeEntry({ id: 1 })], count: 3 }
    }, calls) as unknown as Db

    const result = await listAdminAuditPage(db, parseAdminAuditFilters({ page: "9" }), 2)
    expect(result.clamped).toBe(true)
    expect(result.page).toBe(2)
    expect(result.totalPages).toBe(2)
    expect(result.total).toBe(3)
    expect(result.entries).toHaveLength(1)
    expect(calls).toHaveLength(3)
  })

  it("short-circuits invalid entity_id without querying the database and propagates non-PGRST103 errors", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ error: { code: "42501", message: "denied" } }), calls) as unknown as Db

    const skipped = await listAdminAuditPage(db, parseAdminAuditFilters({ entity_id: "not-a-uuid" }))
    expect(skipped).toEqual({ entries: [], total: 0, page: 1, totalPages: 1, clamped: false })
    expect(calls).toHaveLength(0)

    await expect(listAdminAuditPage(db, parseAdminAuditFilters({}))).rejects.toMatchObject({ code: "42501" })
  })

  it("paginates CSV export via id DESC keyset cursor and reports truncated accurately", async () => {
    const makeAll = (total: number) => Array.from({ length: total }, (_, i) => makeEntry({ id: total - i }))

    const runExport = async (total: number, maxRows: number, batchSize: number) => {
      const rows = makeAll(total)
      const calls: Call[] = []
      const db = fakeDb((call) => {
        const ltId = op(call, "lt")?.[1] as number | undefined
        const limit = (op(call, "limit")?.[0] as number | undefined) ?? 500
        const filtered = ltId === undefined ? rows : rows.filter((r) => r.id < ltId)
        return { data: filtered.slice(0, limit) }
      }, calls) as unknown as Db
      const res = await listAdminAuditExport(db, parseAdminAuditFilters({}), { maxRows, batchSize })
      return { res, calls }
    }

    // Exact cap: NOT truncated
    const exact = await runExport(5, 5, 2)
    expect(exact.res.rows.map((r) => r.id)).toEqual([5, 4, 3, 2, 1])
    expect(exact.res.truncated).toBe(false)
    expect(exact.calls.map((c) => op(c, "lt")?.[1])).toEqual([undefined, 4, 2])

    // Over cap by 1: truncated === true
    const over = await runExport(6, 5, 2)
    expect(over.res.rows.map((r) => r.id)).toEqual([6, 5, 4, 3, 2])
    expect(over.res.truncated).toBe(true)
  })

  it("builds UTF-8 BOM, DDE-safe, redacted compliance CSV", () => {
    const staffMap = buildStaffLabelMap([{ user_id: UUID_A, role: "admin", display_name: "=SUM(1,2)" }])
    const csv = buildAdminAuditCsv(
      [
        makeEntry({
          id: 42,
          action: "admin.grant",
          entity: "admin",
          before: { email: "secret@dos.me", raw_memo: "FT123456" },
          after: {
            role: "finance",
            reason: "=cmd|'/C calc'!A0 liên hệ 0912345678",
            account_number: "999988887777",
            shipping_address: "456 Nguyễn Huệ",
          },
        }),
      ],
      staffMap
    )

    expect(csv.startsWith("\uFEFF")).toBe(true)
    expect(csv).toContain("\r\n")
    expect(csv).toContain(ADMIN_AUDIT_CSV_HEADERS.join(","))
    expect(csv).not.toContain("secret@dos.me")
    expect(csv).not.toContain("FT123456")
    expect(csv).not.toContain("0912345678")
    expect(csv).not.toContain("999988887777")
    expect(csv).not.toContain("456 Nguyễn Huệ")
    // DDE neutralization on actor display name starting with "="
    expect(csv).toContain("'=SUM(1,2) (Quản trị viên)")
    expect(csv).toContain(REDACTED_VALUE)
  })
})
