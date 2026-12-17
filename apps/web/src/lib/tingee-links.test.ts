import { describe, expect, it } from "vitest"

import type { Db } from "@/lib/campaigns"
import {
  fetchMyTingeeLinks,
  ORGANIZER_TINGEE_LINK_COLUMNS,
  selectDisplayTingeeLinks,
  type OrganizerTingeeLink,
} from "@/lib/tingee-links"
import { fakeDb, op, type Call } from "@/test/fake-db"

const ACC_1 = "44444444-4444-4444-8444-444444444441"
const ACC_2 = "44444444-4444-4444-8444-444444444442"

function makeLink(overrides: Partial<OrganizerTingeeLink> = {}): OrganizerTingeeLink {
  return {
    id: "77777777-7777-4777-8777-777777777771",
    receiving_account_id: ACC_1,
    bank_bin: "970416",
    account_number: "11223344",
    va_account_number: "",
    link_mode: "real_account",
    notifies_debit: true,
    status: "active",
    linked_at: "2026-12-17T08:00:00.000Z",
    unlinked_at: null,
    created_at: "2026-12-17T07:55:00.000Z",
    ...overrides,
  }
}

describe("fetchMyTingeeLinks (DOS/Give#25)", () => {
  it("returns {} without querying when accountIds is empty", async () => {
    const calls: Call[] = []
    const db = fakeDb(() => ({ data: [] }), calls) as unknown as Db
    expect(await fetchMyTingeeLinks(db, [])).toEqual({})
    expect(calls).toHaveLength(0)
  })

  it("returns {} when give.tingee_links is not migrated yet (42P01 and PGRST205)", async () => {
    for (const code of ["42P01", "PGRST205"]) {
      const db = fakeDb(() => ({
        error: { code, message: "relation give.tingee_links does not exist" },
      })) as unknown as Db
      expect(await fetchMyTingeeLinks(db, [ACC_1])).toEqual({})
    }
  })

  it("rethrows auth and other DB errors (PGRST301, PGRST303, 57014, unknown)", async () => {
    for (const code of ["PGRST301", "PGRST303", "57014", "42501"]) {
      const db = fakeDb(() => ({ error: { code, message: `error ${code}` } })) as unknown as Db
      await expect(fetchMyTingeeLinks(db, [ACC_1])).rejects.toMatchObject({ code })
    }
  })

  it("deduplicates accountIds, selects explicit columns without session_nonce, and prioritizes display state", async () => {
    const calls: Call[] = []
    const activeRow = makeLink({
      id: "77777777-7777-4777-8777-777777777771",
      receiving_account_id: ACC_1,
      status: "active",
    })
    const pendingRow = makeLink({
      id: "77777777-7777-4777-8777-777777777772",
      receiving_account_id: ACC_1,
      status: "pending",
    })
    const failedRow = makeLink({
      id: "77777777-7777-4777-8777-777777777773",
      receiving_account_id: ACC_2,
      status: "failed",
    })

    const db = fakeDb(() => ({ data: [pendingRow, activeRow, failedRow] }), calls) as unknown as Db
    const result = await fetchMyTingeeLinks(db, [ACC_1, ACC_1, ACC_2])

    expect(calls).toHaveLength(1)
    expect(calls[0].target).toBe("tingee_links")
    expect(op(calls[0], "select")?.[0]).toBe(ORGANIZER_TINGEE_LINK_COLUMNS)
    expect(String(op(calls[0], "select")?.[0])).not.toContain("session_nonce")
    expect(op(calls[0], "in")).toEqual(["receiving_account_id", [ACC_1, ACC_2]])

    expect(result[ACC_1]?.id).toBe(activeRow.id)
    expect(result[ACC_2]?.id).toBe(failedRow.id)
  })

  it("ignores older failed rows superseded by a newer unlinked row", () => {
    const newerUnlinked = makeLink({ id: "77777777-7777-4777-8777-777777777774", status: "unlinked" })
    const olderFailed = makeLink({ id: "77777777-7777-4777-8777-777777777775", status: "failed" })
    expect(selectDisplayTingeeLinks([newerUnlinked, olderFailed])).toEqual({})
  })
})
