import { describe, expect, it } from "vitest"

import { fakeDb, op, type Call } from "@/test/fake-db"

import type { Db } from "./campaigns"
import {
  buildTingeeReconcileResumeAccountLabels,
  extractTingeeReconcileResumeLinkIds,
  formatTingeeReconcileReason,
  INBOUND_AUDIT_ACTIONS,
  INBOUND_AUDIT_LABELS,
  listOpenTingeeReconcileAlerts,
  listParkedInbound,
  listTingeeReconcileResumeLinks,
  parkedReasonLabel,
  PARKED_PAGE,
  parseTingeeReconcileResumeLinkId,
  RECONCILE_ALERTS_PAGE,
  reconcileAlertLabel,
  statementEventRef,
  TINGEE_RECONCILE_ALERT_CODES,
  TINGEE_RECONCILE_ALERT_COLUMNS,
  TINGEE_RECONCILE_RESUME_LINK_COLUMNS,
} from "./inbound"

const ACCOUNT = "11111111-1111-4111-8111-111111111111"
const SHA = "ab".repeat(32)

describe("statementEventRef", () => {
  it("reads the account and part of a statement upload's key", () => {
    expect(statementEventRef(`v1:${ACCOUNT}:${SHA}`)).toEqual({ accountId: ACCOUNT, part: null })
    expect(statementEventRef(`v1:${ACCOUNT}:${SHA}:part2of5:2026-09-22..2026-09-23`)).toEqual({
      accountId: ACCOUNT,
      part: { number: 2, count: 5 },
    })
  })

  it("ignores keys of other shapes", () => {
    expect(statementEventRef("payos:12345")).toBeNull()
    expect(statementEventRef(`v1:${ACCOUNT}:${SHA}:extra`)).toBeNull()
    expect(statementEventRef(`v1:${ACCOUNT}:${SHA}:part2of5`)).toBeNull()
    expect(statementEventRef(`v2:${ACCOUNT}:${SHA}`)).toBeNull()
  })
})

describe("parkedReasonLabel", () => {
  it("words the codes the inbound processing stores", () => {
    expect(parkedReasonLabel("processing_timeout")).toContain("quá thời gian")
    expect(parkedReasonLabel("processing_unfinished; before: processing_timeout")).toContain("không kết thúc")
    expect(parkedReasonLabel("GIVE_NOT_ALLOWED")).toContain("không còn quyền")
    expect(parkedReasonLabel("STATEMENT_PAYLOAD_INVALID")).toContain("Tải lại đúng file")
    expect(parkedReasonLabel("STATEMENT_PART_WAITING")).toContain("Phần trước")
    expect(parkedReasonLabel("TINGEE_TX_NOT_INDEXED_YET")).toContain("Tingee Open API")
    expect(parkedReasonLabel("TINGEE_MISMATCH_AMOUNT")).toContain("không khớp")
    expect(parkedReasonLabel("TINGEE_CONFLICT_FOR_STAFF")).toContain("tài chính đối soát")
    expect(parkedReasonLabel("GIVE_ACCOUNT_OWNER_MISMATCH")).toContain("không thuộc về người tổ chức")
    expect(parkedReasonLabel(null)).toBe("Không có mã lỗi.")
    expect(parkedReasonLabel("something_else")).toBe("Lỗi khác.")
  })
})

describe("listParkedInbound", () => {
  it("reads the parked view oldest first, without payloads", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: [{ id: "e1" }], count: 3 }), calls) as unknown as Db
    expect(await listParkedInbound(db)).toEqual({ events: [{ id: "e1" }], total: 3 })
    expect(calls[0].target).toBe("parked_inbound_events")
    expect(String(op(calls[0], "select")?.[0])).not.toContain("payload")
    expect(op(calls[0], "order")).toEqual(["parked_at", { ascending: true }])
    expect(op(calls[0], "limit")).toEqual([PARKED_PAGE])
  })
})

describe("Tingee reconcile alerts helpers (DOS/Give#855)", () => {
  it("includes tingee_reconcile_alert.dismiss in INBOUND_AUDIT_ACTIONS and labels", () => {
    expect(INBOUND_AUDIT_ACTIONS).toContain("tingee_reconcile_alert.dismiss")
    expect(INBOUND_AUDIT_LABELS["tingee_reconcile_alert.dismiss"]).toBe("Đánh dấu đã xử lý cảnh báo đối soát Tingee")
  })

  it("provides distinct plain-Vietnamese labels for all 13 DB alert codes plus fallback", () => {
    expect(TINGEE_RECONCILE_ALERT_CODES).toHaveLength(13)
    const fallback = reconcileAlertLabel("unknown_code")
    expect(reconcileAlertLabel(null)).toBe(fallback)
    expect(reconcileAlertLabel(undefined)).toBe(fallback)
    const labels = new Set<string>()
    for (const code of TINGEE_RECONCILE_ALERT_CODES) {
      const label = reconcileAlertLabel(code)
      expect(label).not.toBe(fallback)
      expect(label.length).toBeGreaterThan(10)
      labels.add(label)
    }
    expect(labels.size).toBe(13)
  })

  it("lists open Tingee reconcile alerts most-recent-first using explicit column selection", async () => {
    const calls: Call[] = []
    const alertRow = {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      receiving_account_id: ACCOUNT,
      tingee_link_id: null,
      alert_code: "card_payment_refused",
      severity: "error",
      dedupe_ref: "tx:tx-card-1",
      transaction_id: "tx-card-1",
      details: { bankBin: "970416", cashFlowSource: "card" },
      occurrence_count: 2,
      first_seen_at: "2026-12-17T01:00:00Z",
      last_seen_at: "2026-12-17T02:00:00Z",
      dismissed_at: null,
      dismissed_by: null,
      dismiss_note: null,
    }
    const db = fakeDb(() => ({ data: [alertRow] }), calls) as unknown as Db
    const result = await listOpenTingeeReconcileAlerts(db)

    expect(result).toEqual({ alerts: [alertRow], isTruncated: false })
    expect(calls[0].target).toBe("tingee_reconcile_alerts")
    expect(op(calls[0], "select")).toEqual([TINGEE_RECONCILE_ALERT_COLUMNS])
    expect(op(calls[0], "is")).toEqual(["dismissed_at", null])
    expect(calls[0].ops.filter(([name]) => name === "order").map((o) => o.slice(1))).toEqual([
      ["last_seen_at", { ascending: false }],
      ["id", { ascending: false }],
    ])
    expect(op(calls[0], "limit")).toEqual([RECONCILE_ALERTS_PAGE + 1])
  })

  it("marks isTruncated=true and slices to RECONCILE_ALERTS_PAGE when more rows exist", async () => {
    const extraRows = Array.from({ length: RECONCILE_ALERTS_PAGE + 1 }, (_, idx) => ({
      id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(idx).padStart(12, "0")}`,
      receiving_account_id: ACCOUNT,
      tingee_link_id: null,
      alert_code: "card_payment_refused",
      severity: "error",
      dedupe_ref: `tx:tx-${idx}`,
      transaction_id: `tx-${idx}`,
      details: {},
      occurrence_count: 1,
      first_seen_at: "2026-12-17T01:00:00Z",
      last_seen_at: "2026-12-17T02:00:00Z",
      dismissed_at: null,
      dismissed_by: null,
      dismiss_note: null,
    }))
    const db = fakeDb(() => ({ data: extraRows })) as unknown as Db
    const result = await listOpenTingeeReconcileAlerts(db)
    expect(result.isTruncated).toBe(true)
    expect(result.alerts).toHaveLength(RECONCILE_ALERTS_PAGE)
  })

  it("degrades to empty result only on missing-table codes (42P01, PGRST205)", async () => {
    for (const code of ["42P01", "PGRST205"]) {
      const db = fakeDb(() => ({ error: { code, message: "missing table" } })) as unknown as Db
      expect(await listOpenTingeeReconcileAlerts(db)).toEqual({ alerts: [], isTruncated: false })
    }
  })

  it("rethrows JWT expiration (PGRST301/PGRST303) and other DB errors", async () => {
    for (const code of ["PGRST301", "PGRST303", "57014", "42501"]) {
      const db = fakeDb(() => ({ error: { code, message: "db failure" } })) as unknown as Db
      await expect(listOpenTingeeReconcileAlerts(db)).rejects.toMatchObject({ code })
    }
  })

  it("parses and extracts valid resume_link:<uuid> reasons and ignores malformed values (DOS/Give#875)", () => {
    const linkA = "99999999-9999-4999-8999-999999999999"
    const linkB = "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA"
    expect(parseTingeeReconcileResumeLinkId(`resume_link:${linkA}`)).toBe(linkA)
    expect(parseTingeeReconcileResumeLinkId(`  resume_link:${linkB}  `)).toBe(linkB.toLowerCase())
    expect(parseTingeeReconcileResumeLinkId("resume_link:not-a-uuid")).toBeNull()
    expect(parseTingeeReconcileResumeLinkId("TINGEE_API_TIMEOUT")).toBeNull()
    expect(parseTingeeReconcileResumeLinkId("")).toBeNull()
    expect(parseTingeeReconcileResumeLinkId(null)).toBeNull()

    expect(
      extractTingeeReconcileResumeLinkIds([
        { details: { reason: `resume_link:${linkA}` } },
        { details: { reason: `resume_link:${linkA.toUpperCase()}` } },
        { details: { reason: `resume_link:${linkB}` } },
        { details: { reason: "resume_link:bad-id" } },
        { details: { reason: "TINGEE_API_TIMEOUT" } },
        { details: {} },
      ])
    ).toEqual([linkA, linkB.toLowerCase()])
  })

  it("resolves resume_link rows via explicit authenticated columns, degrades gracefully on missing/DB errors, and rethrows expired JWTs", async () => {
    const linkId = "99999999-9999-4999-8999-999999999999"
    const calls: Call[] = []
    const db = fakeDb(
      () => ({
        data: [
          {
            id: linkId,
            receiving_account_id: ACCOUNT,
            bank_bin: "970416",
            account_number: "16888899",
          },
        ],
      }),
      calls
    ) as unknown as Db

    const resolved = await listTingeeReconcileResumeLinks(db, [linkId, "not-a-uuid", linkId.toUpperCase()])
    expect(calls).toHaveLength(1)
    expect(calls[0].target).toBe("tingee_links")
    expect(op(calls[0], "select")).toEqual([TINGEE_RECONCILE_RESUME_LINK_COLUMNS])
    expect(String(op(calls[0], "select")?.[0])).not.toContain("session_nonce")
    expect(op(calls[0], "in")).toEqual(["id", [linkId]])
    expect(resolved.get(linkId)).toEqual({
      linkId,
      receivingAccountId: ACCOUNT,
      bankBin: "970416",
      accountNumber: "16888899",
    })

    // Builds account labels preferring receiving_accounts label and falling back to masked link bank/account.
    const withAcct = buildTingeeReconcileResumeAccountLabels(
      resolved,
      new Map([[ACCOUNT, "ACB · ****8899 · QUY MINH BACH"]])
    )
    expect(withAcct.get(linkId)).toBe("ACB · ****8899 · QUY MINH BACH")

    const fallbackOnly = buildTingeeReconcileResumeAccountLabels(resolved, new Map())
    expect(fallbackOnly.get(linkId)).toBe("ACB · ****8899")

    // Empty / invalid input performs zero DB queries.
    const emptyCalls: Call[] = []
    const emptyDb = fakeDb(() => ({ data: [] }), emptyCalls) as unknown as Db
    expect((await listTingeeReconcileResumeLinks(emptyDb, ["bad"])).size).toBe(0)
    expect(emptyCalls).toHaveLength(0)

    // Missing table (42P01/PGRST205) and non-auth DB error degrade cleanly to empty map.
    for (const code of ["42P01", "PGRST205", "57014"]) {
      const degradedDb = fakeDb(() => ({ error: { code, message: "unavailable" } })) as unknown as Db
      expect((await listTingeeReconcileResumeLinks(degradedDb, [linkId])).size).toBe(0)
    }

    // Expired/invalid JWT MUST still rethrow so /admin/inbound redirects to login.
    for (const code of ["PGRST301", "PGRST303"]) {
      const expiredDb = fakeDb(() => ({ error: { code, message: "JWT expired" } })) as unknown as Db
      await expect(listTingeeReconcileResumeLinks(expiredDb, [linkId])).rejects.toMatchObject({ code })
    }
  })

  it("formats details.reason cleanly in Vietnamese and redacts stack traces or PII", () => {
    const linkId = "99999999-9999-4999-8999-999999999999"
    const labels = new Map([[linkId, "ACB · ****8899 · QUY MINH BACH"]])

    expect(formatTingeeReconcileReason(`resume_link:${linkId}`, labels)).toEqual({
      kind: "resume_account",
      linkId,
      shortLinkId: "99999999",
      accountLabel: "ACB · ****8899 · QUY MINH BACH",
    })
    expect(formatTingeeReconcileReason(`resume_link:${linkId}`)).toEqual({
      kind: "resume_link_fallback",
      linkId,
      shortLinkId: "99999999",
    })
    expect(formatTingeeReconcileReason("resume_link:invalid-0901234567")).toEqual({
      kind: "text",
      text: "Tạm dừng giữa chừng do chạm giới hạn thời gian đối soát",
    })
    expect(formatTingeeReconcileReason("EMPTY_PAGE_BEFORE_TOTAL_100_OF_250")).toEqual({
      kind: "text",
      text: "Tingee trả về trang trống sớm (đã đọc 100/250 giao dịch)",
    })
    expect(formatTingeeReconcileReason("TINGEE_API_TIMEOUT")).toEqual({
      kind: "text",
      text: "Quá thời gian phản hồi từ hệ thống Tingee",
    })
    expect(formatTingeeReconcileReason("TINGEE_DB_READ_TX_MATCHES_FAILED")).toEqual({
      kind: "text",
      text: "Lỗi truy vấn cơ sở dữ liệu trong phiên đối soát",
    })
    expect(formatTingeeReconcileReason("CUSTOM_SAFE_CODE")).toEqual({
      kind: "raw_code",
      code: "CUSTOM_SAFE_CODE",
    })

    // Never expose stack traces, emails, phone numbers, or raw bank account numbers.
    for (const unsafe of [
      "Error: connect ECONNREFUSED\n    at TCPConnectWrap.afterConnect (/app/server.ts:42:10)",
      "failed for organizer alice@example.com account 0011009998888",
      "ACCOUNT_0011009998888",
    ]) {
      expect(formatTingeeReconcileReason(unsafe)).toEqual({
        kind: "text",
        text: "Chi tiết kỹ thuật đã được ẩn để bảo vệ dữ liệu",
      })
    }
    expect(formatTingeeReconcileReason("")).toBeNull()
    expect(formatTingeeReconcileReason(null)).toBeNull()
  })
})
