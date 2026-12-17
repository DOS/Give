import { createHash } from "node:crypto"

import { beforeEach, describe, expect, it, vi } from "vitest"

import type { Db } from "@/lib/campaigns"
import { InboundError, PROCESSOR_TIMEOUT_MS, reprocessPendingInboundEvents, REPROCESS_GRACE_MS } from "@/server/inbound"
import { inboundProcessors } from "@/server/inbound/processors"
import { ParserRegistry } from "@/server/statement-parsers/registry"
import { universalVnParser } from "@/server/statement-parsers/universal-vn"
import { CSV_COLUMNS, csvFile, csvStatementParser } from "@/test/csv-statement-parser"
import { largeStatementFile } from "@/test/statement-fixture"
import { fakeDb, op, type Call, type Handler, type Result } from "@/test/fake-db"

import { StatementImportError } from "./errors"
import { jsonbTextBytes } from "./normalize"
import {
  importStatementFile,
  INLINE_BUDGET_MS,
  MAX_PAYLOAD_BYTES,
  runStatementEvent,
  statementDedupeKey,
  statementImportProcessor,
  statementPartDedupeKey,
  type StatementPayload,
} from "./pipeline"
import { importStatementBatch, recordStatementEvent, stageStatementImport } from "./rpc"

const NOW = new Date("2026-10-05T03:00:00Z")
const ACCOUNT = "11111111-1111-4111-8111-111111111111"
const ACTOR = "22222222-2222-4222-8222-222222222222"
const EVENT = "33333333-3333-4333-8333-333333333333"
const BATCH = "44444444-4444-4444-8444-444444444444"

const parsers = new ParserRegistry([
  csvStatementParser(),
  csvStatementParser({ name: "test-csv-noid", hasStableRowId: false }),
  csvStatementParser({ name: "other-bank", bankBins: ["970415"] }),
  csvStatementParser({
    name: "broken",
    parse: () => {
      throw new Error("unexpected cell 0123456789")
    },
  }),
])

const FILE = csvFile(
  "period_from,2026-10-01",
  "period_to,2026-10-02",
  CSV_COLUMNS,
  "2026-10-01T09:15:00+07:00,in,50000,150000,FT001,MBVCB.123.GVABCDEF.CT,NGUYEN VAN A,0123456789",
  "2026-10-01T10:00:00+07:00,in,20000,170000,FT002,UNG HO,TRAN B,9876543210",
  "2026-10-02,out,1100,168900,FT003,PHI SMS,,"
)

const payload = (): StatementPayload => ({
  version: 1,
  account_id: ACCOUNT,
  actor_id: ACTOR,
  parser: "test-csv",
  has_stable_row_id: true,
  has_running_balance: true,
  period_from: "2026-10-01",
  period_to: "2026-10-02",
  opening_balance: "100000",
  closing_balance: null,
  exported_at: "2026-10-03T01:00:00.000Z",
  rows: [
    {
      booked_at: "2026-10-01T02:15:00.000Z",
      booked_date_only: false,
      direction: "in",
      amount: "50000",
      description: "GVABCDEF",
      counterparty_name: null,
      counterparty_account: "****6789",
      balance_after: "150000",
      provider_tx_id: "FT001",
      raw: null,
    },
  ],
})

let userCalls: Call[]
let serviceCalls: Call[]
let account: Result
let responses: Record<string, Result>

function handler(call: Call): Result | undefined {
  return responses[call.target]
}

function dbs() {
  return {
    user: fakeDb(() => account, userCalls) as unknown as Db,
    service: fakeDb(handler, serviceCalls) as unknown as Db,
  }
}

function upload(overrides: Partial<Parameters<typeof importStatementFile>[0]> = {}) {
  return importStatementFile(
    { receivingAccountId: ACCOUNT, actorId: ACTOR, parser: "test-csv", file: FILE, ...overrides },
    { ...dbs(), parsers, now: NOW }
  )
}

function rpc(name: string): Call | undefined {
  return serviceCalls.find((c) => c.target === `rpc:${name}`)
}

function args(name: string): Record<string, unknown> {
  return op(rpc(name), "args")?.[0] as Record<string, unknown>
}

beforeEach(() => {
  userCalls = []
  serviceCalls = []
  account = { data: { id: ACCOUNT, channel: "statement_import", bank_bin: "970436" } }
  responses = {
    "rpc:record_inbound_event": { data: { inbound_event_id: EVENT, created: true, processed_at: null } },
    "rpc:begin_inbound_attempt": { data: "started" },
    "rpc:stage_statement_import": {
      data: { import_batch_id: BATCH, created: true, ready: 2, duplicate: 0, ambiguous: 1 },
    },
    "rpc:import_statement_batch": { data: { imported: 2, duplicate: 0, ambiguous: 1, ready: 0 } },
    "rpc:complete_inbound_event": { data: "2026-10-05T03:00:01Z" },
  }
  vi.spyOn(console, "warn").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
})

describe("importStatementFile", () => {
  it("records the file, stages it, imports its ready rows and completes the event", async () => {
    const result = await upload()
    expect(result).toEqual({
      status: "imported",
      inboundEventId: EVENT,
      replayed: false,
      parser: "test-csv",
      parts: 1,
      importBatchId: BATCH,
      importBatchIds: [BATCH],
      created: true,
      imported: 2,
      duplicate: 0,
      ambiguous: 1,
      ready: 0,
    })
    expect(serviceCalls.map((c) => c.target)).toEqual([
      "statement_import_batches",
      "rpc:record_inbound_event",
      "rpc:begin_inbound_attempt",
      "rpc:stage_statement_import",
      "rpc:import_statement_batch",
      "rpc:complete_inbound_event",
    ])
    expect(args("begin_inbound_attempt")).toEqual({ p_inbound_event_id: EVENT, p_resume: true })
    expect(args("complete_inbound_event")).toEqual({ p_inbound_event_id: EVENT, p_error: null, p_final: false })
  })

  it("accepts a tingee account while recording inbound_events as statement_import (DOS/Give#57)", async () => {
    account = { data: { id: ACCOUNT, channel: "tingee", bank_bin: "970436" } }
    const result = await upload()
    expect(result).toMatchObject({
      status: "imported",
      inboundEventId: EVENT,
      importBatchId: BATCH,
      imported: 2,
    })
    expect(args("record_inbound_event")).toMatchObject({
      p_channel: "statement_import",
      p_signature_valid: true,
    })
    expect(args("stage_statement_import")).toMatchObject({
      p_receiving_account_id: ACCOUNT,
      p_actor_id: ACTOR,
    })
  })

  it("resumes a parked event as the current uploader and imports it", async () => {
    // The first uploader lost access, so the cron's attempts failed and the
    // event was parked; begin_inbound_attempt (p_resume) gives one more.
    const OTHER = "55555555-5555-4555-8555-555555555555"
    responses["rpc:record_inbound_event"] = { data: { inbound_event_id: EVENT, created: false, processed_at: null } }
    responses["inbound_events"] = { data: { payload: { ...payload(), actor_id: OTHER } } }
    const result = await upload()
    expect(result).toMatchObject({ status: "imported", replayed: true, imported: 2 })
    expect(args("begin_inbound_attempt")).toEqual({ p_inbound_event_id: EVENT, p_resume: true })
    expect(args("stage_statement_import")).toMatchObject({ p_actor_id: ACTOR })
  })

  it("keeps access refusals and unreadable payloads open for the cron, unlike content refusals", async () => {
    for (const message of ["GIVE_ACCOUNT_NOT_FOUND", "GIVE_NOT_ALLOWED"]) {
      serviceCalls.length = 0
      responses["rpc:stage_statement_import"] = { error: { code: "P0001", message } }
      expect(await upload()).toMatchObject({ status: "refused", code: message })
      expect(args("complete_inbound_event")).toMatchObject({ p_error: message, p_final: false })
    }
  })

  it("says parked when this upload's failure used up the last attempt", async () => {
    responses["rpc:stage_statement_import"] = { error: { code: "57014", message: "canceling statement" } }
    responses["rpc:complete_inbound_event"] = { data: null }
    responses["inbound_events"] = { data: { parked_at: "2026-10-05T03:00:01Z" } }
    expect(await upload()).toEqual({
      status: "parked",
      parts: 1,
      part: 1,
      importedParts: 0,
      inboundEventId: EVENT,
      replayed: false,
      parser: "test-csv",
    })
  })

  it("reports a failure without running when the attempt cannot be counted", async () => {
    responses["rpc:begin_inbound_attempt"] = { error: { code: "08006", message: "connection lost" } }
    expect(await upload()).toMatchObject({ status: "pending", code: "processing_failed" })
    expect(rpc("stage_statement_import")).toBeUndefined()
  })

  it("reads the account as the uploader, so RLS decides who may import", async () => {
    await upload()
    expect(userCalls).toHaveLength(1)
    expect(userCalls[0].target).toBe("receiving_accounts")
    expect(op(userCalls[0], "eq")).toEqual(["id", ACCOUNT])
  })

  it("records one authentic statement_import event per account and file, with the normalized statement", async () => {
    await upload()
    const sha = createHash("sha256").update(FILE).digest("hex")
    const recorded = args("record_inbound_event")
    expect(recorded).toMatchObject({
      p_channel: "statement_import",
      p_dedupe_key: `v1:${ACCOUNT}:${sha}`,
      p_signature_valid: true,
    })
    const payload = recorded.p_payload as StatementPayload
    expect(payload).toMatchObject({
      version: 1,
      account_id: ACCOUNT,
      actor_id: ACTOR,
      parser: "test-csv",
      has_stable_row_id: true,
      has_running_balance: true,
      period_from: "2026-10-01",
      period_to: "2026-10-02",
    })
    expect(payload.rows.map((r) => [r.provider_tx_id, r.amount, r.counterparty_account])).toEqual([
      ["FT001", "50000", "****6789"],
      ["FT002", "20000", "****3210"],
      ["FT003", "1100", null],
    ])
    // Outside the parser's raw cells, the full counterparty account is not stored.
    expect(JSON.stringify(payload.rows.map(({ raw: _raw, ...rest }) => rest))).not.toContain("0123456789")
    expect(statementDedupeKey(ACCOUNT.toUpperCase(), FILE)).toBe(recorded.p_dedupe_key)
  })

  it("passes the event and the staged statement to give.stage_statement_import", async () => {
    await upload()
    const payload = args("record_inbound_event").p_payload as StatementPayload
    expect(args("stage_statement_import")).toEqual({
      p_receiving_account_id: ACCOUNT,
      p_actor_id: ACTOR,
      p_inbound_event_id: EVENT,
      p_parser: "test-csv",
      p_has_stable_row_id: true,
      p_has_running_balance: true,
      p_rows: payload.rows,
      p_period_from: "2026-10-01",
      p_period_to: "2026-10-02",
      p_opening_balance: null,
      p_closing_balance: null,
      // No print time in the file: the last day (2 Oct) is staged as unfinished.
      p_exported_at: "2026-10-02T16:59:59.000Z",
    })
    expect(args("import_statement_batch")).toEqual({ p_import_batch_id: BATCH })
    expect(op(rpc("stage_statement_import"), "abortSignal")?.[0]).toBeInstanceOf(AbortSignal)
    expect(op(rpc("stage_statement_import"), "single")).toEqual([])
  })

  it("replays the same file from what its first upload recorded, as the current uploader", async () => {
    const OTHER = "55555555-5555-4555-8555-555555555555"
    const first = { ...payload(), actor_id: OTHER, parser: "test-csv-v0" }
    responses["rpc:record_inbound_event"] = {
      data: { inbound_event_id: EVENT, created: false, processed_at: "2026-10-05T02:00:00Z" },
    }
    responses["rpc:begin_inbound_attempt"] = { data: "processed" }
    responses["inbound_events"] = { data: { payload: first } }
    responses["rpc:stage_statement_import"] = {
      data: { import_batch_id: BATCH, created: false, ready: 0, duplicate: 0, ambiguous: 1 },
    }
    responses["rpc:import_statement_batch"] = { data: { imported: 2, duplicate: 0, ambiguous: 1, ready: 0 } }
    expect(await upload()).toMatchObject({
      status: "imported",
      replayed: true,
      parser: "test-csv-v0",
      created: false,
      imported: 2,
      ambiguous: 1,
    })
    // The stored statement is staged, not this upload's parse, by whoever
    // uploads now (the first uploader may have lost access since).
    expect(args("stage_statement_import")).toMatchObject({
      p_actor_id: ACTOR,
      p_parser: "test-csv-v0",
      p_rows: first.rows,
    })
    expect(
      op(
        serviceCalls.find((c) => c.target === "inbound_events"),
        "eq"
      )
    ).toEqual(["id", EVENT])
  })

  it("replays with this upload's statement when the recorded one is no longer readable", async () => {
    responses["rpc:record_inbound_event"] = { data: { inbound_event_id: EVENT, created: false, processed_at: null } }
    responses["inbound_events"] = { data: { payload: { ...payload(), version: 0 } } }
    expect(await upload()).toMatchObject({ status: "imported", replayed: true, parser: "test-csv" })
    expect(args("stage_statement_import")).toMatchObject({ p_parser: "test-csv", p_actor_id: ACTOR })
  })

  it("still reads payloads recorded without an export time", async () => {
    responses["rpc:record_inbound_event"] = { data: { inbound_event_id: EVENT, created: false, processed_at: null } }
    responses["inbound_events"] = { data: { payload: { ...payload(), exported_at: null } } }
    await upload()
    expect(args("stage_statement_import")).toMatchObject({ p_exported_at: null, p_rows: payload().rows })
  })

  it("keeps a period refusal pending: it depends on the database's clock", async () => {
    responses["rpc:stage_statement_import"] = { error: { code: "23514", message: "GIVE_IMPORT_PERIOD_INVALID" } }
    expect(await upload()).toMatchObject({ status: "pending", code: "GIVE_IMPORT_PERIOD_INVALID" })
    // Not final: the cron retries it.
    expect(args("complete_inbound_event")).toMatchObject({ p_final: false })
  })

  it("refuses again a file whose earlier upload the database refused for good", async () => {
    // The first upload ended the event with its refusal (processed, error kept).
    responses["rpc:record_inbound_event"] = {
      data: { inbound_event_id: EVENT, created: false, processed_at: "2026-10-05T02:00:00Z" },
    }
    responses["rpc:begin_inbound_attempt"] = { data: "processed" }
    responses["inbound_events"] = { data: { payload: null, error: "GIVE_IMPORT_ROWS_NOT_CHRONOLOGICAL" } }
    responses["rpc:stage_statement_import"] = {
      error: { code: "P0001", message: "GIVE_IMPORT_ROWS_NOT_CHRONOLOGICAL: row 2" },
    }
    expect(await upload()).toEqual({
      status: "refused",
      parts: 1,
      part: 1,
      importedParts: 0,
      inboundEventId: EVENT,
      replayed: true,
      parser: "test-csv",
      code: "GIVE_IMPORT_ROWS_NOT_CHRONOLOGICAL",
      row: 2,
    })
    expect(rpc("complete_inbound_event")).toBeUndefined()
  })

  it("lets the cron's processor end a final refusal and retry anything else", async () => {
    const refusing = (message: string) => fakeDb(() => ({ error: { code: "P0001", message } }), []) as unknown as Db
    const event = {
      id: EVENT,
      channel: "statement_import" as const,
      dedupe_key: "k",
      received_at: "",
      payload: payload(),
    }
    const signal = new AbortController().signal
    const final = await statementImportProcessor(refusing("GIVE_IMPORT_ROW_INVALID: row 1"), event, signal).catch(
      (e: unknown) => e
    )
    expect(final).toBeInstanceOf(InboundError)
    expect(final).toMatchObject({ code: "GIVE_IMPORT_ROW_INVALID", final: true })
    const transient = await statementImportProcessor(refusing("GIVE_IMPORT_PERIOD_INVALID"), event, signal).catch(
      (e: unknown) => e
    )
    expect(transient).toMatchObject({ code: "GIVE_IMPORT_PERIOD_INVALID", final: false })
    // The cron stages as the stored uploader, who may have lost access: the
    // statement is fine, so the event is retried and parked for staff.
    for (const code of ["GIVE_ACCOUNT_NOT_FOUND", "GIVE_NOT_ALLOWED"]) {
      const access = await statementImportProcessor(refusing(code), event, signal).catch((e: unknown) => e)
      expect(access).toMatchObject({ code, final: false })
    }
  })

  it("refuses before recording when the parser was used with other format flags", async () => {
    responses["statement_import_batches"] = { data: [{ has_stable_row_id: false, has_running_balance: true }] }
    await expect(upload()).rejects.toMatchObject({ code: "STATEMENT_PARSER_FLAGS_CHANGED" })
    expect(rpc("record_inbound_event")).toBeUndefined()
    const lookup = serviceCalls.find((c) => c.target === "statement_import_batches")
    expect(lookup?.ops.filter(([name]) => name === "eq")).toEqual([
      ["eq", "receiving_account_id", ACCOUNT],
      ["eq", "parser", "test-csv"],
    ])
  })

  it("reports a refusal the database will repeat, with its code and row", async () => {
    responses["rpc:stage_statement_import"] = {
      error: { code: "23514", message: "GIVE_IMPORT_ROW_INVALID: row 3 booked_at" },
    }
    expect(await upload()).toEqual({
      status: "refused",
      parts: 1,
      part: 1,
      importedParts: 0,
      inboundEventId: EVENT,
      replayed: false,
      parser: "test-csv",
      code: "GIVE_IMPORT_ROW_INVALID",
      row: 3,
    })
    expect(rpc("import_statement_batch")).toBeUndefined()
    expect(args("complete_inbound_event")).toEqual({
      p_inbound_event_id: EVENT,
      p_error: "GIVE_IMPORT_ROW_INVALID",
      p_final: true,
    })
  })

  it("stores only a generic code for a failure that is not a GIVE_* error", async () => {
    responses["rpc:import_statement_batch"] = { error: { code: "57014", message: "canceling statement 0123456789" } }
    expect(await upload()).toEqual({
      status: "pending",
      parts: 1,
      part: 1,
      importedParts: 0,
      inboundEventId: EVENT,
      replayed: false,
      parser: "test-csv",
      code: "processing_failed",
    })
    expect(args("complete_inbound_event").p_error).toBe("processing_failed")
  })

  it("reports a timed-out attempt as processing_timeout, as the event records it", async () => {
    vi.useFakeTimers()
    try {
      responses["rpc:complete_inbound_event"] = { data: null }
      const base = fakeDb(handler, serviceCalls)
      const hanging = { abortSignal: () => hanging, single: () => new Promise(() => {}) }
      const service = {
        ...base,
        rpc: (fn: string, a: unknown) => (fn === "stage_statement_import" ? hanging : base.rpc(fn, a)),
      } as unknown as Db
      const result = importStatementFile(
        { receivingAccountId: ACCOUNT, actorId: ACTOR, parser: "test-csv", file: FILE },
        { user: dbs().user, service, parsers, now: NOW }
      )
      await vi.advanceTimersByTimeAsync(PROCESSOR_TIMEOUT_MS + 1)
      expect(await result).toMatchObject({ status: "pending", code: "processing_timeout" })
      expect(args("complete_inbound_event")).toEqual({
        p_inbound_event_id: EVENT,
        p_error: "processing_timeout",
        p_final: false,
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it("returns the counts when another run processed the event meanwhile", async () => {
    let stages = 0
    const service = fakeDb((call) => {
      if (call.target === "rpc:stage_statement_import" && (stages += 1) === 1) {
        return { error: { code: "55P03", message: "canceling statement due to lock timeout" } }
      }
      return handler(call)
    }, serviceCalls) as unknown as Db
    const result = await importStatementFile(
      { receivingAccountId: ACCOUNT, actorId: ACTOR, parser: "test-csv", file: FILE },
      { user: dbs().user, service, parsers, now: NOW }
    )
    expect(result).toMatchObject({ status: "imported", imported: 2 })
    expect(stages).toBe(2)
  })

  it("reports the import even when its outcome could not be written (the cron finishes it)", async () => {
    responses["rpc:complete_inbound_event"] = { error: { code: "08006", message: "connection lost" } }
    expect(await upload()).toMatchObject({ status: "imported", imported: 2 })
  })

  describe("refuses before recording anything", () => {
    async function refused(promise: Promise<unknown>) {
      const err = await promise.then(
        () => null,
        (e: unknown) => e
      )
      expect(err).toBeInstanceOf(StatementImportError)
      expect(serviceCalls).toEqual([])
      return err as StatementImportError
    }

    it("an account the uploader cannot see", async () => {
      account = { data: null }
      expect((await refused(upload())).code).toBe("STATEMENT_ACCOUNT_NOT_FOUND")
    })

    it("ids that are not uuids, without a query", async () => {
      expect((await refused(upload({ receivingAccountId: "1 or 1=1" }))).code).toBe("STATEMENT_ACCOUNT_NOT_FOUND")
      expect(userCalls).toEqual([])
    })

    it.each(["bank_api", "payos", "crypto"])("an account of the %s channel", async (channel) => {
      account = { data: { id: ACCOUNT, channel, bank_bin: "970436" } }
      expect((await refused(upload())).code).toBe("STATEMENT_CHANNEL_NOT_SUPPORTED")
    })

    it("a parser that is not registered", async () => {
      expect((await refused(upload({ parser: "vcb-xlsx" }))).code).toBe("STATEMENT_PARSER_UNKNOWN")
    })

    it("a parser of another bank", async () => {
      expect((await refused(upload({ parser: "other-bank" }))).code).toBe("STATEMENT_PARSER_WRONG_BANK")
    })

    it("a file the parser cannot read, without the parser's message", async () => {
      const err = await refused(upload({ parser: "broken" }))
      expect(err.code).toBe("STATEMENT_PARSE_FAILED")
      expect(err.message).not.toContain("0123456789")
    })

    it("an empty or oversized file", async () => {
      expect((await refused(upload({ file: new Uint8Array() }))).code).toBe("STATEMENT_FILE_INVALID")
      expect((await refused(upload({ file: new Uint8Array(10 * 1024 * 1024 + 1) }))).code).toBe(
        "STATEMENT_FILE_INVALID"
      )
    })

    it("a statement the staging RPC would refuse", async () => {
      const file = csvFile(
        "period_from,2026-10-01",
        "period_to,2026-10-02",
        CSV_COLUMNS,
        "2026-10-02T09:00:00+07:00,in,50000,150000,FT001,A,,",
        "2026-10-01T09:00:00+07:00,in,50000,200000,FT002,B,,"
      )
      const err = await refused(upload({ file }))
      expect([err.code, err.row]).toEqual(["STATEMENT_ROWS_NOT_CHRONOLOGICAL", 2])
    })

    it("a format without ids whose file states no period", async () => {
      const file = csvFile(CSV_COLUMNS, "2026-10-01T09:00:00+07:00,in,50000,150000,,A,,")
      expect((await refused(upload({ parser: "test-csv-noid", file }))).code).toBe("STATEMENT_PERIOD_REQUIRED")
    })

    it("a statement with one day too large for one inbound event", async () => {
      const description = "X".repeat(900)
      const lines = Array.from(
        { length: 1100 },
        (_, i) => `2026-10-01T09:00:00+07:00,in,1000,${1000 * (i + 1)},FT${i},${description},,`
      )
      const file = csvFile("period_from,2026-10-01", "period_to,2026-10-02", CSV_COLUMNS, ...lines)
      expect(file.byteLength).toBeGreaterThan(MAX_PAYLOAD_BYTES)
      expect((await refused(upload({ file }))).code).toBe("STATEMENT_TOO_LARGE")
    })
  })
})

describe("importStatementFile with a large file", () => {
  const FILE_5000 = largeStatementFile()
  const DAYS = [
    "2026-09-20..2026-09-21",
    "2026-09-22..2026-09-23",
    "2026-09-24..2026-09-25",
    "2026-09-26..2026-09-27",
    "2026-09-28..2026-09-29",
  ]
  const eventId = (key: string) => {
    const part = /:part(\d+)of\d+/.exec(key)?.[1] ?? "0"
    return `33333333-3333-4333-8333-${part.padStart(12, "0")}`
  }
  const batchId = (event: string) => event.replace(/^33333333/, "44444444")

  /**
   * A database that records each part as its own event, stages its rows as
   * ready and keeps which events have a batch, so a part finds the part
   * before it staged.
   */
  function partHandler(
    options: { created?: boolean; refuse?: { event: string; row: number }; dismissed?: string } = {}
  ): Handler {
    const staged = new Set<string>()
    return (call) => {
      const a = op(call, "args")?.[0] as Record<string, unknown> | undefined
      switch (call.target) {
        case "rpc:record_inbound_event":
          return {
            data: {
              inbound_event_id: eventId(String(a?.p_dedupe_key)),
              created: options.created ?? true,
              processed_at: null,
            },
          }
        case "inbound_events": {
          const like = op(call, "like")?.[1]
          if (typeof like === "string") {
            const n = Number(/:part(\d+)of/.exec(like)?.[1])
            return { data: [{ id: eventId(like), dedupe_key: like.replace("%", DAYS[n - 1]), processed_at: null }] }
          }
          return responses.inbound_events
        }
        case "statement_import_batches": {
          const ids = op(call, "in")?.[1] as string[] | undefined
          return { data: ids ? ids.filter((id) => staged.has(id)).map((id) => ({ inbound_event_id: id })) : [] }
        }
        case "rpc:stage_statement_import": {
          if (options.refuse && a?.p_inbound_event_id === options.refuse.event) {
            return { error: { code: "23514", message: `GIVE_IMPORT_ROW_INVALID: row ${options.refuse.row} amount` } }
          }
          staged.add(String(a?.p_inbound_event_id))
          const rows = (a?.p_rows as unknown[]).length
          return {
            data: {
              import_batch_id: batchId(String(a?.p_inbound_event_id)),
              created: true,
              ready: rows - 1,
              duplicate: 0,
              ambiguous: 1,
            },
          }
        }
        case "rpc:import_statement_batch":
          if (options.dismissed && a?.p_import_batch_id === batchId(options.dismissed)) {
            return { error: { code: "23514", message: "GIVE_INBOUND_EVENT_DISMISSED" } }
          }
          return { data: { imported: 999, duplicate: 0, ambiguous: 1, ready: 0 } }
        default:
          return responses[call.target]
      }
    }
  }

  function uploadLarge(handler: Handler, clock?: () => number) {
    return importStatementFile(
      { receivingAccountId: ACCOUNT, actorId: ACTOR, parser: "test-csv", file: FILE_5000 },
      { user: dbs().user, service: fakeDb(handler, serviceCalls) as unknown as Db, parsers, now: NOW, clock }
    )
  }

  it("imports a 5000-row statement end to end as five events under the payload cap", async () => {
    const result = await uploadLarge(partHandler())

    const events = [1, 2, 3, 4, 5].map((n) => eventId(`x:part${n}of5`))
    expect(result).toEqual({
      status: "imported",
      inboundEventId: events[0],
      replayed: false,
      parser: "test-csv",
      parts: 5,
      importBatchId: batchId(events[0]),
      importBatchIds: events.map(batchId),
      created: true,
      imported: 5 * 999,
      duplicate: 0,
      ambiguous: 5,
      ready: 0,
    })

    // Every part is recorded before any is processed, so the cron can finish
    // the upload if this request dies; each part after the first checks that
    // the part before it is staged.
    const targets = serviceCalls.map((c) => c.target)
    expect(targets.slice(0, 6)).toEqual(["statement_import_batches", ...Array(5).fill("rpc:record_inbound_event")])
    const attempt = [
      "rpc:begin_inbound_attempt",
      "rpc:stage_statement_import",
      "rpc:import_statement_batch",
      "rpc:complete_inbound_event",
    ]
    const later = ["rpc:begin_inbound_attempt", "inbound_events", "statement_import_batches", ...attempt.slice(1)]
    expect(targets.slice(6)).toEqual([...attempt, ...later, ...later, ...later, ...later])

    const fileKey = statementDedupeKey(ACCOUNT, FILE_5000)
    const recorded = serviceCalls
      .filter((c) => c.target === "rpc:record_inbound_event")
      .map((c) => op(c, "args")?.[0] as { p_dedupe_key: string; p_payload: StatementPayload })
    expect(recorded.map((r) => r.p_dedupe_key)).toEqual(DAYS.map((days, i) => `${fileKey}:part${i + 1}of5:${days}`))
    for (const { p_payload, p_dedupe_key } of recorded) {
      expect(jsonbTextBytes(p_payload)).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES)
      expect(p_payload.rows).toHaveLength(1000)
      expect(p_dedupe_key.length).toBeLessThanOrEqual(200)
    }
    // The order check looks for the previous part of the same file.
    const lookups = serviceCalls.filter((c) => c.target === "inbound_events")
    expect(op(lookups[0], "like")).toEqual(["dedupe_key", `${fileKey}:part1of5:%`])
    // Staged in file order, each part as its own event and period.
    const stages = serviceCalls
      .filter((c) => c.target === "rpc:stage_statement_import")
      .map((c) => op(c, "args")?.[0] as Record<string, unknown>)
    expect(stages.map((a) => [a.p_inbound_event_id, a.p_period_from, a.p_period_to])).toEqual([
      [events[0], "2026-09-20", "2026-09-21"],
      [events[1], "2026-09-22", "2026-09-23"],
      [events[2], "2026-09-24", "2026-09-25"],
      [events[3], "2026-09-26", "2026-09-27"],
      [events[4], "2026-09-28", "2026-09-29"],
    ])
  })

  it("keys a part by its number and days, and a file of one part by the file alone", () => {
    expect(
      statementPartDedupeKey("v1:a:b", { index: 0, count: 1, firstDay: "2026-10-01", lastDay: "2026-10-02" })
    ).toBe("v1:a:b")
    expect(
      statementPartDedupeKey("v1:a:b", { index: 1, count: 3, firstDay: "2026-10-03", lastDay: "2026-10-04" })
    ).toBe("v1:a:b:part2of3:2026-10-03..2026-10-04")
  })

  it("leaves the parts after the inline budget to the cron", async () => {
    // Each part's attempt takes 8 s on this clock.
    let ms = 0
    const handler = partHandler()
    const result = await uploadLarge(
      (call) => {
        if (call.target === "rpc:import_statement_batch") ms += 8000
        return handler(call)
      },
      () => ms
    )

    // Parts 1 to 3 start at 0, 8 and 16 s; parts 4 and 5 would start after
    // INLINE_BUDGET_MS and stay pending, recorded, for the cron.
    expect(INLINE_BUDGET_MS).toBe(20000)
    expect(result).toEqual({
      status: "pending",
      code: "processing_deferred",
      inboundEventId: eventId("x:part4of5"),
      replayed: false,
      parser: "test-csv",
      parts: 5,
      part: 4,
      importedParts: 3,
    })
    expect(serviceCalls.filter((c) => c.target === "rpc:record_inbound_event")).toHaveLength(5)
    expect(serviceCalls.filter((c) => c.target === "rpc:begin_inbound_attempt")).toHaveLength(3)
  })

  it("stops at a refused part and names it with the row number in the file", async () => {
    const third = eventId("x:part3of5")
    const result = await uploadLarge(partHandler({ refuse: { event: third, row: 7 } }))
    expect(result).toEqual({
      status: "refused",
      code: "GIVE_IMPORT_ROW_INVALID",
      row: 2007,
      inboundEventId: third,
      replayed: false,
      parser: "test-csv",
      parts: 5,
      part: 3,
      importedParts: 2,
    })
    // Parts 4 and 5 are not run after it: they would be staged without the
    // days before them.
    expect(serviceCalls.filter((c) => c.target === "rpc:begin_inbound_attempt")).toHaveLength(3)
    expect(serviceCalls.filter((c) => c.target === "rpc:import_statement_batch")).toHaveLength(2)
  })

  it("replays every part of a file uploaded before", async () => {
    responses["inbound_events"] = { data: { payload: null } } // unreadable: this upload's part is used
    const result = await uploadLarge(partHandler({ created: false }))
    expect(result).toMatchObject({ status: "imported", replayed: true, parts: 5, imported: 5 * 999 })
  })

  it("does not replay a dismissed part even when nothing in it is left to import", async () => {
    const second = eventId("x:part2of5")
    const handler = partHandler()
    const result = await uploadLarge((call) => {
      const a = op(call, "args")?.[0] as Record<string, unknown> | undefined
      if (call.target === "rpc:begin_inbound_attempt") {
        return { data: a?.p_inbound_event_id === second ? "processed" : "started" }
      }
      if (call.target === "inbound_events" && op(call, "eq")?.[1] === second) return { data: { error: "dismissed" } }
      return handler(call)
    })
    expect(result).toMatchObject({ status: "refused", code: "GIVE_INBOUND_EVENT_DISMISSED", part: 2, importedParts: 1 })
    const staged = serviceCalls
      .filter((c) => c.target === "rpc:stage_statement_import")
      .map((c) => (op(c, "args")?.[0] as Record<string, unknown>).p_inbound_event_id)
    expect(staged).not.toContain(second)
  })

  it("refuses a file whose part staff dismissed, instead of importing it again", async () => {
    // Part 2 was dismissed: it is processed, so the upload replays it, and the
    // database refuses to import its rows.
    const second = eventId("x:part2of5")
    const handler = partHandler({ dismissed: second })
    responses["inbound_events"] = { data: { payload: null } }
    const result = await uploadLarge((call) => {
      if (call.target === "rpc:begin_inbound_attempt") {
        const a = op(call, "args")?.[0] as Record<string, unknown>
        return { data: a.p_inbound_event_id === second ? "processed" : "started" }
      }
      return handler(call)
    })
    expect(result).toMatchObject({ status: "refused", code: "GIVE_INBOUND_EVENT_DISMISSED", part: 2, importedParts: 1 })
  })
})

describe("statement parts in file order", () => {
  const key = (n: number) => `v1:${ACCOUNT}:${"a".repeat(64)}:part${n}of3:2026-09-2${n}..2026-09-2${n}`
  const PREVIOUS = "55555555-5555-4555-8555-555555555555"

  function run(previous: Result, batches: Result) {
    const db = fakeDb((call) => {
      if (call.target === "inbound_events") return previous
      if (call.target === "statement_import_batches") return batches
      return responses[call.target]
    }, serviceCalls) as unknown as Db
    return runStatementEvent(db, { id: EVENT, payload: payload(), dedupe_key: key(2) })
  }

  it("stages a part once the part before it has a batch", async () => {
    const result = await run(
      { data: [{ id: PREVIOUS, dedupe_key: key(1), processed_at: null }] },
      { data: [{ inbound_event_id: PREVIOUS }] }
    )
    expect(result).toMatchObject({ importBatchId: BATCH, imported: 2 })
    expect(op(serviceCalls[0], "like")).toEqual(["dedupe_key", key(1).replace(/:2026-.*$/, ":%")])
    expect(op(serviceCalls[1], "in")).toEqual(["inbound_event_id", [PREVIOUS]])
  })

  it("makes a part wait, retryably, while the part before it is not staged", async () => {
    const err = await run({ data: [{ id: PREVIOUS, dedupe_key: key(1), processed_at: null }] }, { data: [] }).catch(
      (e: unknown) => e
    )
    expect(err).toBeInstanceOf(InboundError)
    expect(err).toMatchObject({ code: "STATEMENT_PART_WAITING", final: false })
    expect(rpc("stage_statement_import")).toBeUndefined()
  })

  it("ends a part whose previous part ended without being staged", async () => {
    const err = await run(
      { data: [{ id: PREVIOUS, dedupe_key: key(1), processed_at: "2026-10-05T03:00:00Z" }] },
      { data: [] }
    ).catch((e: unknown) => e)
    expect(err).toMatchObject({ code: "STATEMENT_PART_PREVIOUS_FAILED", final: true })
    expect(rpc("stage_statement_import")).toBeUndefined()
  })

  it("ignores a part of the same number from a split with other days", async () => {
    // Part 1 of another split ends on the day this part starts: not this part's predecessor.
    const other = `v1:${ACCOUNT}:${"a".repeat(64)}:part1of3:2026-09-20..2026-09-22`
    const result = await run(
      { data: [{ id: PREVIOUS, dedupe_key: other, processed_at: null }] },
      { data: [{ inbound_event_id: PREVIOUS }] }
    )
    // No predecessor among them: treated as never recorded, so nothing waits.
    expect(result).toMatchObject({ imported: 2 })
    expect(serviceCalls.map((c) => c.target)).not.toContain("statement_import_batches")
  })

  it("takes the latest-ending previous part, not an earlier one of another split", async () => {
    const OTHER = "66666666-6666-4666-8666-666666666666"
    const other = `v1:${ACCOUNT}:${"a".repeat(64)}:part1of3:2026-09-20..2026-09-20`
    const err = await run(
      {
        data: [
          { id: OTHER, dedupe_key: other, processed_at: null },
          { id: PREVIOUS, dedupe_key: key(1), processed_at: null },
        ],
      },
      // Its own predecessor has no batch yet; the other split's part is not even asked about.
      { data: [] }
    ).catch((e: unknown) => e)
    expect(op(serviceCalls[1], "in")).toEqual(["inbound_event_id", [PREVIOUS]])
    expect(err).toMatchObject({ code: "STATEMENT_PART_WAITING" })
  })

  it("checks nothing for the first part or a file of one part", async () => {
    const db = fakeDb(handler, serviceCalls) as unknown as Db
    await runStatementEvent(db, { id: EVENT, payload: payload(), dedupe_key: key(1) })
    await runStatementEvent(db, { id: EVENT, payload: payload(), dedupe_key: `v1:${ACCOUNT}:${"a".repeat(64)}` })
    expect(serviceCalls.map((c) => c.target)).not.toContain("inbound_events")
  })
})

describe("statement_import processor", () => {
  it("is registered for the reprocess-inbound cron", () => {
    expect(inboundProcessors.statement_import).toBe(statementImportProcessor)
  })

  it("stages and imports a stored upload from its payload alone", async () => {
    const db = fakeDb(handler, serviceCalls) as unknown as Db
    expect(await runStatementEvent(db, { id: EVENT, payload: payload() })).toEqual({
      importBatchId: BATCH,
      created: true,
      imported: 2,
      duplicate: 0,
      ambiguous: 1,
      ready: 0,
    })
    expect(args("stage_statement_import")).toMatchObject({
      p_receiving_account_id: ACCOUNT,
      p_actor_id: ACTOR,
      p_inbound_event_id: EVENT,
      p_opening_balance: "100000",
      p_rows: payload().rows,
    })
  })

  it.each<[string, unknown]>([
    ["no payload", null],
    ["another version", { ...payload(), version: 2 }],
    ["no rows", { ...payload(), rows: [] }],
    ["a number amount", { ...payload(), rows: [{ ...payload().rows[0], amount: 50000 }] }],
    ["a bad account id", { ...payload(), account_id: "x" }],
  ])("refuses %s without calling the database", async (_name, body) => {
    const db = fakeDb(handler, serviceCalls) as unknown as Db
    await expect(runStatementEvent(db, { id: EVENT, payload: body })).rejects.toThrow("STATEMENT_PAYLOAD_INVALID")
    expect(serviceCalls).toEqual([])
  })

  it("stops between staging and import when the attempt is aborted", async () => {
    const controller = new AbortController()
    const db = fakeDb((call) => {
      if (call.target === "rpc:stage_statement_import") controller.abort()
      return handler(call)
    }, serviceCalls) as unknown as Db
    await expect(runStatementEvent(db, { id: EVENT, payload: payload() }, controller.signal)).rejects.toThrow()
    expect(rpc("import_statement_batch")).toBeUndefined()
  })

  it("is run by the cron on a pending event and completes it", async () => {
    const event = {
      id: EVENT,
      channel: "statement_import",
      dedupe_key: "v1:x",
      received_at: new Date(NOW.getTime() - REPROCESS_GRACE_MS - 1000).toISOString(),
    }
    const handle: Handler = (call) => {
      if (call.target === "inbound_events") {
        if (op(call, "select")?.[1]) return { count: 0 }
        if (op(call, "maybeSingle")) return { data: { dedupe_key: event.dedupe_key, payload: payload() } }
        // Never-tried events (attempts = 0) hold this one; no failed ones.
        return { data: call.ops.some(([name, column]) => name === "eq" && column === "attempts") ? [event] : [] }
      }
      if (call.target === "rpc:complete_inbound_event") {
        const p = (op(call, "args")?.[0] as { p_error: string | null }).p_error
        return { data: p === null ? NOW.toISOString() : null }
      }
      return handler(call)
    }
    const db = fakeDb(handle, serviceCalls) as unknown as Db
    const result = await reprocessPendingInboundEvents(db, { processors: inboundProcessors, now: () => NOW.getTime() })
    expect(result).toEqual({ processed: 1, failed: 0, waiting: 0, parked: 0 })
    expect(serviceCalls.filter((c) => c.target.startsWith("rpc:")).map((c) => c.target)).toEqual([
      "rpc:begin_inbound_attempt",
      "rpc:stage_statement_import",
      "rpc:import_statement_batch",
      "rpc:complete_inbound_event",
    ])
  })
})

describe("RPC wrappers", () => {
  it("map a GIVE_* error to its code and row, and keep other messages out", async () => {
    const db = fakeDb(
      () => ({ error: { code: "P0001", message: "GIVE_IMPORT_ROW_OUTSIDE_PERIOD: row 12" } }),
      []
    ) as unknown as Db
    const err = await stageStatementImport(db, {
      ...{ parser: "p", has_stable_row_id: true, has_running_balance: false, rows: [] },
      ...{ period_from: null, period_to: null, opening_balance: null, closing_balance: null },
      exported_at: NOW.toISOString(),
      accountId: ACCOUNT,
      actorId: ACTOR,
      inboundEventId: EVENT,
    }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(StatementImportError)
    expect(err).toMatchObject({ code: "GIVE_IMPORT_ROW_OUTSIDE_PERIOD", row: 12 })

    const other = fakeDb(() => ({ error: { code: "42501", message: "permission denied for 0123456789" } }), [])
    const plain = await importStatementBatch(other as unknown as Db, BATCH).catch((e: unknown) => e)
    expect(plain).not.toBeInstanceOf(StatementImportError)
    expect((plain as Error).message).toBe("import_statement_batch failed: 42501")
  })

  it("refuse a response without the expected rows", async () => {
    const empty = fakeDb(() => ({ data: null }), []) as unknown as Db
    await expect(recordStatementEvent(empty, "k", {})).rejects.toThrow("no event")
    await expect(importStatementBatch(empty, BATCH)).rejects.toThrow("no counts")
  })
})

describe("universal-vn cross-bank banner enforcement in importStatementFile (DOS/Give#609)", () => {
  const universalRegistry = new ParserRegistry([universalVnParser])
  const vcbBannerCsv = csvFile(
    "NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM (VIETCOMBANK)",
    "Từ ngày,01/10/2026,Đến ngày,02/10/2026",
    "Loại tiền,VND",
    "Số dư đầu kỳ,100000",
    "Số dư cuối kỳ,150000",
    "",
    "Ngày giao dịch,Phát sinh nợ,Phát sinh có,Số dư,Nội dung",
    "01/10/2026 09:15:00,,50000,150000,NGUYEN VAN A UNG HO"
  )

  it("rejects a Vietcombank-banner statement uploaded to an HDBank account via universal-vn before recording", async () => {
    account = { data: { id: ACCOUNT, channel: "statement_import", bank_bin: "970437" } }
    const err = await importStatementFile(
      { receivingAccountId: ACCOUNT, actorId: ACTOR, parser: "universal-vn", file: vcbBannerCsv },
      { ...dbs(), parsers: universalRegistry, now: NOW }
    ).catch((e: unknown) => e)

    expect(err).toBeInstanceOf(StatementImportError)
    expect((err as StatementImportError).code).toBe("STATEMENT_PARSE_FAILED")
    expect(serviceCalls).toHaveLength(0)
  })

  it("accepts the same Vietcombank-banner statement when uploaded to a Vietcombank account", async () => {
    account = { data: { id: ACCOUNT, channel: "statement_import", bank_bin: "970436" } }
    const result = await importStatementFile(
      { receivingAccountId: ACCOUNT, actorId: ACTOR, parser: "universal-vn", file: vcbBannerCsv },
      { ...dbs(), parsers: universalRegistry, now: NOW }
    )
    expect(result.status).toBe("imported")
  })
})

describe("importStatementFile auto-detect parser resolution (DOS/Give#730)", () => {
  const autoFallbackCsv = csvFile(
    "NGÂN HÀNG TMCP NGOẠI THƯƠNG VIỆT NAM (VIETCOMBANK)",
    "Từ ngày,01/10/2026,Đến ngày,02/10/2026",
    "Loại tiền,VND",
    "Số dư đầu kỳ,100000",
    "Số dư cuối kỳ,150000",
    "",
    "Ngày giao dịch,Phát sinh nợ,Phát sinh có,Số dư,Nội dung",
    "01/10/2026 09:15:00,,50000,150000,NGUYEN VAN A UNG HO GVABCDEF"
  )

  it("prioritizes the dedicated bank parser first when parser is 'auto' or omitted", async () => {
    const dedicatedHit = vi.fn(async (file: Uint8Array) => csvStatementParser().parse(file))
    const fallbackSpy = vi.fn(async (file: Uint8Array, ctx?: { bankBin?: string }) =>
      universalVnParser.parse(file, ctx)
    )
    const registry = new ParserRegistry([
      csvStatementParser({ name: "dedicated-vcb", bankBins: ["970436"], parse: dedicatedHit }),
      { ...universalVnParser, parse: fallbackSpy },
    ])

    const result = await importStatementFile(
      { receivingAccountId: ACCOUNT, actorId: ACTOR, parser: "auto", file: FILE },
      { ...dbs(), parsers: registry, now: NOW }
    )

    expect(result).toMatchObject({ status: "imported", parser: "dedicated-vcb", imported: 2 })
    expect(dedicatedHit).toHaveBeenCalledTimes(1)
    expect(fallbackSpy).not.toHaveBeenCalled()
    expect(args("stage_statement_import")).toMatchObject({
      p_parser: "dedicated-vcb",
      p_has_stable_row_id: true,
      p_has_running_balance: true,
    })

    // Omitted parser also resolves via auto-detect.
    serviceCalls.length = 0
    const omittedResult = await importStatementFile(
      { receivingAccountId: ACCOUNT, actorId: ACTOR, file: FILE },
      { ...dbs(), parsers: registry, now: NOW }
    )
    expect(omittedResult.parser).toBe("dedicated-vcb")
  })

  it("falls back from the dedicated parser to universal-vn ONLY on STATEMENT_PARSE_FAILED", async () => {
    const dedicatedMiss = vi.fn(async () => {
      throw new StatementImportError("STATEMENT_PARSE_FAILED")
    })
    const fallbackSpy = vi.fn(async (file: Uint8Array, ctx?: { bankBin?: string }) =>
      universalVnParser.parse(file, ctx)
    )
    const registry = new ParserRegistry([
      csvStatementParser({ name: "dedicated-vcb", bankBins: ["970436"], parse: dedicatedMiss }),
      { ...universalVnParser, parse: fallbackSpy },
    ])

    const result = await importStatementFile(
      { receivingAccountId: ACCOUNT, actorId: ACTOR, parser: "auto", file: autoFallbackCsv },
      { ...dbs(), parsers: registry, now: NOW }
    )

    expect(result).toMatchObject({ status: "imported", parser: "universal-vn" })
    expect(dedicatedMiss).toHaveBeenCalledTimes(1)
    expect(fallbackSpy).toHaveBeenCalledTimes(1)
    expect(args("stage_statement_import")).toMatchObject({
      p_parser: "universal-vn",
      p_has_stable_row_id: false,
      p_has_running_balance: true,
    })
  })

  it("never falls back to universal-vn on row, balance, period, or empty-rows errors", async () => {
    const fallbackSpy = vi.fn(async (file: Uint8Array, ctx?: { bankBin?: string }) =>
      universalVnParser.parse(file, ctx)
    )

    // 1. Row-level error thrown by dedicated parser (e.g. balance break or unreadable amount at row 2).
    const rowErrorRegistry = new ParserRegistry([
      csvStatementParser({
        name: "dedicated-vcb",
        bankBins: ["970436"],
        parse: () => {
          throw new StatementImportError("STATEMENT_ROW_INVALID", 2)
        },
      }),
      { ...universalVnParser, parse: fallbackSpy },
    ])
    await expect(
      importStatementFile(
        { receivingAccountId: ACCOUNT, actorId: ACTOR, parser: "auto", file: autoFallbackCsv },
        { ...dbs(), parsers: rowErrorRegistry, now: NOW }
      )
    ).rejects.toMatchObject({ code: "STATEMENT_ROW_INVALID", row: 2 })
    expect(fallbackSpy).not.toHaveBeenCalled()

    // 2. Empty rows after valid header parse (STATEMENT_ROWS_INVALID in normalizeStatement).
    const emptyRowsFile = csvFile("period_from,2026-10-01", "period_to,2026-10-02", CSV_COLUMNS)
    const standardRegistry = new ParserRegistry([
      csvStatementParser({ name: "dedicated-vcb", bankBins: ["970436"] }),
      { ...universalVnParser, parse: fallbackSpy },
    ])
    await expect(
      importStatementFile(
        { receivingAccountId: ACCOUNT, actorId: ACTOR, parser: "auto", file: emptyRowsFile },
        { ...dbs(), parsers: standardRegistry, now: NOW }
      )
    ).rejects.toMatchObject({ code: "STATEMENT_ROWS_INVALID" })
    expect(fallbackSpy).not.toHaveBeenCalled()

    // 3. Partial export refusal (STATEMENT_PARTIAL_EXPORT in normalizeStatement).
    const partialFile = csvFile(
      "period_from,2026-10-01",
      "period_to,2026-10-02",
      "coverage,partial",
      CSV_COLUMNS,
      "2026-10-01T09:15:00+07:00,in,50000,150000,FT001,UNG HO,,"
    )
    await expect(
      importStatementFile(
        { receivingAccountId: ACCOUNT, actorId: ACTOR, parser: "auto", file: partialFile },
        { ...dbs(), parsers: standardRegistry, now: NOW }
      )
    ).rejects.toMatchObject({ code: "STATEMENT_PARTIAL_EXPORT" })
    expect(fallbackSpy).not.toHaveBeenCalled()
  })

  it("preserves (receiving_account_id, parser) flag immutability on the resolved parser", async () => {
    const registry = new ParserRegistry([
      csvStatementParser({
        name: "dedicated-vcb",
        bankBins: ["970436"],
        parse: () => {
          throw new StatementImportError("STATEMENT_PARSE_FAILED")
        },
      }),
      universalVnParser,
    ])

    // When universal-vn was previously recorded with different flags, refuses with STATEMENT_PARSER_FLAGS_CHANGED.
    responses["statement_import_batches"] = { data: [{ has_stable_row_id: true, has_running_balance: true }] }
    await expect(
      importStatementFile(
        { receivingAccountId: ACCOUNT, actorId: ACTOR, parser: "auto", file: autoFallbackCsv },
        { ...dbs(), parsers: registry, now: NOW }
      )
    ).rejects.toMatchObject({ code: "STATEMENT_PARSER_FLAGS_CHANGED" })
    const lookup = serviceCalls.find((c) => c.target === "statement_import_batches")
    expect(lookup?.ops.filter(([name]) => name === "eq")).toEqual([
      ["eq", "receiving_account_id", ACCOUNT],
      ["eq", "parser", "universal-vn"],
    ])
  })

  it("refuses auto-detect when account has no bank_bin or no registered parser", async () => {
    account = { data: { id: ACCOUNT, channel: "statement_import", bank_bin: null } }
    await expect(upload({ parser: "auto" })).rejects.toMatchObject({ code: "STATEMENT_PARSER_WRONG_BANK" })

    account = { data: { id: ACCOUNT, channel: "statement_import", bank_bin: "970499" } }
    await expect(upload({ parser: "auto" })).rejects.toMatchObject({ code: "STATEMENT_PARSER_UNKNOWN" })
  })
})
