// @vitest-environment happy-dom
/**
 * Covers the finance review parts of the `/admin/statements` RSC
 * (DOS/Give#57): the review threshold section shows the stored threshold with
 * separators in the form, says so when it cannot be read, and a row waiting
 * for finance review offers rejection with review wording.
 */
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { DuplicateTargets, QueueRow, TingeeQueueContext } from "@/lib/statement-import"

const VIEWER = "11111111-1111-4111-8111-111111111111"
const ACCOUNT = "bbbbbbbb-0000-4000-8000-000000000001"

const state = vi.hoisted(() => ({
  settings: { thresholdVnd: 20000000, dailyLimitVnd: 100000000 } as {
    thresholdVnd: number
    dailyLimitVnd: number
  } | null,
  queue: [] as unknown[],
  blocks: [] as unknown[] | null,
  targets: { shown: [], total: 0 } as DuplicateTargets,
  voidIds: new Set<string>(),
  tingeeContext: {
    tingeeAccountIds: new Set<string>(),
    tingeeSourceTxIds: new Set<string>(),
  } as TingeeQueueContext,
  owners: new Map<string, string>(),
}))

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }))
vi.mock("next/navigation", () => ({
  notFound: vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND")
  }),
  redirect: vi.fn(),
  usePathname: () => "/admin/statements",
}))
vi.mock("@/lib/auth/session", () => ({
  requireSession: vi.fn(async () => ({ user: { id: VIEWER, email: null, name: null }, accessToken: "token" })),
  getSession: vi.fn(async () => null),
}))
vi.mock("@/lib/supabase", () => ({ dbAs: vi.fn(() => ({})), dbService: vi.fn(() => ({})) }))
vi.mock("@/lib/campaigns", async (original) => ({
  ...(await original<typeof import("@/lib/campaigns")>()),
  isStaff: vi.fn(async () => true),
}))
vi.mock("@/lib/staff", () => ({ listStaff: vi.fn(async () => []) }))
vi.mock("@/lib/statement-import", async (original) => ({
  ...(await original<typeof import("@/lib/statement-import")>()),
  listAmbiguousRows: vi.fn(async () => ({ rows: state.queue, total: state.queue.length })),
  listResolvedRows: vi.fn(async () => []),
  getReviewSettings: vi.fn(async () => state.settings),
  getCandidateRows: vi.fn(async () => ({ rows: new Map(), voidIds: state.voidIds })),
  getTingeeQueueContext: vi.fn(async () => state.tingeeContext),
  accountOwners: vi.fn(async () => state.owners),
  listAccountBindings: vi.fn(async () => []),
  listDuplicateTargets: vi.fn(async () => state.targets),
  accountLabels: vi.fn(async () => new Map()),
  listReconciliationAudit: vi.fn(async () => []),
  listTrustBlocks: vi.fn(async () => state.blocks),
}))
vi.mock("./actions", () => ({
  resolveStatementRow: vi.fn(async () => null),
  setReviewThreshold: vi.fn(async () => null),
  setReviewDailyLimit: vi.fn(async () => null),
  restoreCampaignTrust: vi.fn(async () => null),
}))

const { default: AdminStatementsPage } = await import("./page")

function row(overrides: Partial<QueueRow> = {}): QueueRow {
  return {
    id: "aaaaaaaa-0000-4000-8000-000000000001",
    import_batch_id: "cccccccc-0000-4000-8000-000000000001",
    row_no: 1,
    booked_at: "2026-10-01T02:00:00Z",
    booked_date_only: false,
    direction: "in",
    amount: 25000000,
    description: "ung ho",
    counterparty_name: null,
    counterparty_account_masked: null,
    balance_after: 26000000,
    provider_tx_id: null,
    status: "ambiguous",
    ambiguous_reason: "finance_review",
    bank_transaction_id: null,
    duplicate_of_row_id: null,
    candidate_row_id: null,
    resolution: null,
    resolved_at: null,
    resolution_note: null,
    batch: {
      id: "cccccccc-0000-4000-8000-000000000001",
      batch_no: 7,
      receiving_account_id: ACCOUNT,
      parser: "tcb-business",
      period_from: "2026-10-01",
      period_to: "2026-10-01",
      row_count: 1,
      staged_at: "2026-10-02T01:00:00Z",
      imported_at: "2026-10-02T01:00:00Z",
    },
    ...overrides,
  }
}

async function render(): Promise<Document> {
  const html = renderToStaticMarkup(await AdminStatementsPage())
  return new DOMParser().parseFromString(html, "text/html") as unknown as Document
}

beforeEach(() => {
  state.settings = { thresholdVnd: 20000000, dailyLimitVnd: 100000000 }
  state.queue = []
  state.blocks = []
  state.targets = { shown: [], total: 0 }
  state.voidIds = new Set()
  state.tingeeContext = { tingeeAccountIds: new Set(), tingeeSourceTxIds: new Set() }
  state.owners = new Map()
})

describe("AdminStatementsPage finance review (DOS/Give#57)", () => {
  it("shows the threshold, and puts it in the form with separators", async () => {
    const doc = await render()
    const section = doc.querySelector('section[aria-labelledby="review-threshold"]')
    expect(section?.textContent).toContain("Ngưỡng duyệt sao kê")
    expect(section?.textContent).toContain("20.000.000")
    const input = doc.querySelector<HTMLInputElement>("#review-threshold-amount")
    expect(input?.getAttribute("value")).toBe("20.000.000")
    expect(Number(input?.getAttribute("maxlength"))).toBeGreaterThanOrEqual("9.999.999.999.999 VND".length)
    expect(doc.querySelector("#review-threshold-note")?.hasAttribute("required")).toBe(true)
  })

  it("shows the daily limit next to the threshold, with its own form", async () => {
    const doc = await render()
    expect(doc.querySelector('section[aria-labelledby="review-threshold"]')?.textContent).toContain("100.000.000")
    expect(doc.querySelector("#review-daily-limit-amount")?.getAttribute("value")).toBe("100.000.000")
    expect(doc.querySelector("#review-daily-limit-note")?.hasAttribute("required")).toBe(true)
  })

  it("says so when the threshold cannot be read, without a form", async () => {
    state.settings = null
    const doc = await render()
    expect(doc.querySelector('section[aria-labelledby="review-threshold"]')?.textContent).toContain(
      "Chưa đọc được ngưỡng duyệt"
    )
    expect(doc.querySelector("#review-threshold-amount")).toBeNull()
  })

  it("offers approval and rejection of a row waiting for finance review", async () => {
    state.queue = [row()]
    const text = (await render()).body.textContent ?? ""
    expect(text).toContain("Chờ đội tài chính duyệt")
    expect(text).toContain("Nhập thành giao dịch mới")
    expect(text).toContain("Không phải giao dịch thật")
    expect(text).toContain("Từ chối: chỉ chọn khi dòng này không có trên sao kê của tài khoản")
  })

  it("keeps the dismissed-upload wording for a row of a dismissed upload", async () => {
    state.queue = [row({ ambiguous_reason: "event_dismissed" })]
    const text = (await render()).body.textContent ?? ""
    expect(text).toContain("ví dụ file thử, tải nhầm tài khoản")
    expect(text).not.toContain("Từ chối:")
  })

  it("lists campaigns whose trust a rejection blocks, each with a restore form", async () => {
    state.blocks = [
      {
        campaign_id: "dddddddd-0000-4000-8000-000000000001",
        slug: "quy-a",
        title: "Quỹ A",
        rejected: 2,
        last_rejected_at: "2026-11-18T02:00:00Z",
        last_restored_at: null,
        last_rejected_row_id: "77777777-7777-4777-8777-000000000001",
      },
    ]
    const doc = await render()
    const section = doc.querySelector('section[aria-labelledby="trust-blocks"]')
    expect(section?.textContent).toContain("Quỹ A")
    expect(section?.textContent).toContain("2 dòng bị từ chối")
    expect(section?.textContent).toContain("Khôi phục tin cậy")
    expect(doc.querySelector("#restore-note-dddddddd-0000-4000-8000-000000000001")?.hasAttribute("required")).toBe(true)
  })

  it("says so when no campaign is blocked", async () => {
    const doc = await render()
    expect(doc.querySelector('section[aria-labelledby="trust-blocks"]')?.textContent).toContain(
      "Không có chiến dịch nào bị chặn"
    )
  })

  it("says the blocks list is unavailable when it cannot be read, not that none is blocked", async () => {
    state.blocks = null
    const text = (await render()).querySelector('section[aria-labelledby="trust-blocks"]')?.textContent ?? ""
    expect(text).toContain("Chưa đọc được danh sách")
    expect(text).not.toContain("Không có chiến dịch nào bị chặn")
  })

  it("labels Tingee targets and requires override_candidate on import (DOS/Give#57)", async () => {
    state.queue = [row({ ambiguous_reason: "possible_recorded", candidate_row_id: null })]
    state.targets = {
      shown: [
        {
          id: "eeeeeeee-0000-4000-8000-000000000001",
          provider_tx_id: "TINGEE-TX-99",
          booked_at: "2026-10-01T02:01:00Z",
          booked_date_only: false,
          amount: 25000000,
          description: "ung ho",
          counterparty_name: "NGUYEN B",
          source: "tingee",
        },
      ],
      total: 1,
    }
    const doc = await render()
    const body = doc.body.textContent ?? ""
    expect(body).toContain("(Tingee)")
    expect(body).toContain("khác với giao dịch đã ghi qua Tingee")

    const overrideCheckbox = doc.querySelector<HTMLInputElement>('input[type="checkbox"][name="override_candidate"]')
    expect(overrideCheckbox).not.toBeNull()
    expect(overrideCheckbox?.hasAttribute("required")).toBe(true)
  })

  it("shows override_candidate for provider_id_conflict without a statement candidate (DOS/Give#57)", async () => {
    state.queue = [row({ ambiguous_reason: "provider_id_conflict", candidate_row_id: null })]
    state.targets = { shown: [], total: 0 }
    const doc = await render()
    const overrideCheckbox = doc.querySelector<HTMLInputElement>('input[type="checkbox"][name="override_candidate"]')
    expect(overrideCheckbox).not.toBeNull()
    expect(overrideCheckbox?.hasAttribute("required")).toBe(true)
  })

  it("uses required checkbox instead of hidden override_candidate for voidCandidate on Tingee accounts", async () => {
    const candidateId = "ffffffff-0000-4000-8000-000000000001"
    state.queue = [row({ ambiguous_reason: "overlap_mismatch", candidate_row_id: candidateId })]
    state.voidIds = new Set([candidateId])
    state.tingeeContext = { tingeeAccountIds: new Set([ACCOUNT]), tingeeSourceTxIds: new Set() }

    const doc = await render()
    expect(doc.querySelector('input[type="hidden"][name="override_candidate"]')).toBeNull()
    const overrideCheckbox = doc.querySelector<HTMLInputElement>('input[type="checkbox"][name="override_candidate"]')
    expect(overrideCheckbox).not.toBeNull()
    expect(overrideCheckbox?.hasAttribute("required")).toBe(true)
  })

  it("labels statement-first Tingee-paired targets via tingeeSourceTxIds and requires override_candidate", async () => {
    const pairedTxId = "eeeeeeee-0000-4000-8000-000000000002"
    state.queue = [row({ ambiguous_reason: "finance_review", candidate_row_id: null })]
    state.targets = {
      shown: [
        {
          id: pairedTxId,
          provider_tx_id: "FT263009",
          booked_at: "2026-10-01T02:01:00Z",
          booked_date_only: false,
          amount: 25000000,
          description: "ung ho",
          counterparty_name: "NGUYEN C",
          source: "statement_import",
        },
      ],
      total: 1,
    }
    state.tingeeContext = { tingeeAccountIds: new Set([ACCOUNT]), tingeeSourceTxIds: new Set([pairedTxId]) }

    const doc = await render()
    expect(doc.body.textContent ?? "").toContain("(Tingee)")
    const overrideCheckbox = doc.querySelector<HTMLInputElement>('input[type="checkbox"][name="override_candidate"]')
    expect(overrideCheckbox).not.toBeNull()
    expect(overrideCheckbox?.hasAttribute("required")).toBe(true)
  })

  it("preserves hidden override_candidate for voidCandidate on a non-Tingee statement_import account", async () => {
    const candidateId = "ffffffff-0000-4000-8000-000000000002"
    state.queue = [row({ ambiguous_reason: "overlap_mismatch", candidate_row_id: candidateId })]
    state.voidIds = new Set([candidateId])
    state.tingeeContext = { tingeeAccountIds: new Set(), tingeeSourceTxIds: new Set() }

    const doc = await render()
    const hidden = doc.querySelector<HTMLInputElement>('input[type="hidden"][name="override_candidate"]')
    expect(hidden?.getAttribute("value")).toBe("on")
    expect(doc.querySelector('input[type="checkbox"][name="override_candidate"]')).toBeNull()
  })

  it("condenses the page intro into a concise lead plus InfoTip and collapses ReviewThreshold editing forms (DOS/Give#1120)", async () => {
    const doc = await render()

    const infoTrigger = doc.querySelector('button[popovertarget="admin-statements-rules-info"]')
    expect(infoTrigger?.getAttribute("aria-label")).toBe("Quy định đối soát sao kê và nhật ký kiểm toán")
    const infoPopover = doc.querySelector("#admin-statements-rules-info")
    expect(infoPopover?.textContent).toContain("nhật ký kiểm toán")

    const thresholdEditor = doc.querySelector("details[data-review-threshold-editor]")
    expect(thresholdEditor).not.toBeNull()
    expect(thresholdEditor?.hasAttribute("open")).toBe(false)
    expect(thresholdEditor?.className).toContain("group/review-threshold")
    expect(thresholdEditor?.querySelector("summary")?.textContent).toContain("Chỉnh sửa ngưỡng duyệt & giới hạn ngày")
    const thresholdChevronClass = thresholdEditor?.querySelector("summary svg")?.getAttribute("class") ?? ""
    expect(thresholdChevronClass).toContain("group-open/review-threshold:rotate-0")
    expect(thresholdChevronClass).toContain("motion-reduce:transition-none")
    expect(thresholdEditor?.querySelector("#review-threshold-amount")).not.toBeNull()
    expect(thresholdEditor?.querySelector("#review-daily-limit-amount")).not.toBeNull()
  })

  it("keeps primary import visible and collapses duplicate and not_a_transaction into named disclosures while preserving 4-eyes own guard (DOS/Give#1120)", async () => {
    state.queue = [row()]
    state.targets = {
      shown: [
        {
          id: "eeeeeeee-0000-4000-8000-000000000009",
          provider_tx_id: "FT263099",
          booked_at: "2026-10-01T02:01:00Z",
          booked_date_only: false,
          amount: 25000000,
          description: "ung ho",
          counterparty_name: "NGUYEN D",
          source: "statement_import",
        },
      ],
      total: 1,
    }

    const doc = await render()
    const queueSection = doc.querySelector('section[aria-labelledby="queue"]')!
    // Primary import form sits outside any <details> and warns when duplicate targets exist.
    const importResolution = queueSection.querySelector('input[name="resolution"][value="import"]')!
    expect(importResolution.closest("details")).toBeNull()
    expect(importResolution.closest("form")?.textContent).toContain("Có 1 giao dịch đã ghi cùng chiều, cùng số tiền")

    // Secondary duplicate and destructive not_a_transaction sit inside collapsed named <details>.
    const dupDetails = queueSection.querySelector('details[data-statement-action="duplicate"]')!
    expect(dupDetails).not.toBeNull()
    expect(dupDetails.hasAttribute("open")).toBe(false)
    expect(dupDetails.className).toContain("group/duplicate")
    expect(dupDetails.querySelector("summary")?.textContent).toContain("Là giao dịch đã ghi (1): lần #7 dòng 1")
    const dupChevronClass = dupDetails.querySelector("summary svg")?.getAttribute("class") ?? ""
    expect(dupChevronClass).toContain("group-open/duplicate:rotate-0")
    expect(dupChevronClass).toContain("motion-reduce:transition-none")

    const notTxDetails = queueSection.querySelector('details[data-statement-action="not_a_transaction"]')!
    expect(notTxDetails).not.toBeNull()
    expect(notTxDetails.hasAttribute("open")).toBe(false)
    expect(notTxDetails.className).toContain("group/not-a-transaction")
    expect(notTxDetails.querySelector("summary")?.textContent).toContain("Không phải giao dịch thật: lần #7 dòng 1")
    const notTxChevronClass = notTxDetails.querySelector("summary svg")?.getAttribute("class") ?? ""
    expect(notTxChevronClass).toContain("group-open/not-a-transaction:rotate-0")
    expect(notTxChevronClass).toContain("motion-reduce:transition-none")

    // Non-rejectable reasons omit the not_a_transaction disclosure.
    state.queue = [row({ ambiguous_reason: "overlap_mismatch" })]
    const overlapDoc = await render()
    expect(overlapDoc.querySelector('details[data-statement-action="not_a_transaction"]')).toBeNull()
    state.queue = [row()]

    // 4-eyes own guard still blocks all action forms and disclosures.
    state.owners = new Map([[ACCOUNT, VIEWER]])
    const ownDoc = await render()
    const ownQueueSection = ownDoc.querySelector('section[aria-labelledby="queue"]')!
    expect(ownQueueSection.textContent).toContain("Một nhân viên tài chính khác cần xử lý dòng này.")
    expect(ownQueueSection.querySelectorAll("form")).toHaveLength(0)
    expect(ownQueueSection.querySelector("details[data-statement-action]")).toBeNull()
  })

  it("emits static route-scoped A4 @page print CSS, repeating thead/tfoot, and print:hidden action chrome while preserving four-eyes (Give v98E, DOS/Give#1338)", async () => {
    const RAW_PALETTE_CLASS =
      /\b(?:bg|text|border|outline|ring)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/

    state.queue = [row()]
    state.blocks = [
      {
        campaign_id: "dddddddd-0000-4000-8000-000000000001",
        slug: "quy-a",
        title: "Quỹ A",
        rejected: 1,
        last_rejected_at: "2026-11-18T02:00:00Z",
        last_restored_at: null,
        last_rejected_row_id: "77777777-7777-4777-8777-000000000001",
      },
    ]

    const html = renderToStaticMarkup(await AdminStatementsPage())
    const doc = new DOMParser().parseFromString(html, "text/html") as unknown as Document

    const root = doc.querySelector("[data-admin-statements-root]")
    expect(root).not.toBeNull()
    const styleEl = root?.querySelector("style[data-admin-statements-print-css]")
    expect(styleEl).not.toBeNull()
    const css = styleEl?.textContent ?? ""
    expect(css).toContain("@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }")
    expect(css).toContain("@media print {")
    expect(css).toContain("[data-admin-statements-root]")
    expect(css).toContain("background: #ffffff !important;")
    expect(css).toContain("color: #111318 !important;")
    expect(css).toContain("-webkit-print-color-adjust: exact;")
    expect(css).toContain("print-color-adjust: exact;")
    expect(css).toContain(
      ".container-page:has([data-admin-statements-root]) > div:not(:has([data-admin-statements-root]))"
    )
    expect(css).toContain('[data-admin-statements-root] [data-slot="table-container"]')
    expect(css).toContain("overflow: visible !important;")
    expect(css).toContain("display: table-header-group;")
    expect(css).toContain("display: table-footer-group;")
    expect(css).toContain("break-inside: auto !important;")
    expect(css).toContain("break-after: avoid;")
    expect(css).toContain("break-inside: avoid;")
    expect(css).not.toMatch(/ul\s*\{[^}]*break-inside:\s*avoid/)
    expect(css).not.toMatch(/table\s*\{[^}]*break-inside:\s*avoid/)

    // Upload CTA, queue reconciliation actions, trust restore actions, and threshold editor carry print:hidden
    expect(doc.querySelector('a[href="/quan-ly/sao-ke"]')?.getAttribute("class")).toContain("print:hidden")
    expect(doc.querySelector("details[data-review-threshold-editor]")?.getAttribute("class")).toContain("print:hidden")
    const importForm = doc.querySelector('section[aria-labelledby="queue"] form')
    expect(importForm?.parentElement?.getAttribute("class")).toContain("print:hidden")
    const trustForm = doc.querySelector('section[aria-labelledby="trust-blocks"] form')
    expect(trustForm?.parentElement?.getAttribute("class")).toContain("print:hidden")

    // Section count badges wrap inside min-w-0 headings
    const queueCountBadge = doc.querySelector("h2#queue span")
    expect(queueCountBadge?.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["h-auto", "min-h-7", "max-w-full", "whitespace-normal"])
    )
    expect(queueCountBadge?.parentElement?.className.split(/\s+/)).toContain("min-w-0")

    // Four-eyes own card keeps its warning callout outside print:hidden while hiding forms
    state.owners = new Map([[ACCOUNT, VIEWER]])
    const ownHtml = renderToStaticMarkup(await AdminStatementsPage())
    const ownDoc = new DOMParser().parseFromString(ownHtml, "text/html") as unknown as Document
    const ownCallout = Array.from(
      ownDoc.querySelectorAll('section[aria-labelledby="queue"] [data-slot="callout"]')
    ).find((el) => el.textContent?.includes("Một nhân viên tài chính khác cần xử lý dòng này."))
    expect(ownCallout).toBeDefined()
    expect(ownCallout?.closest(".print\\:hidden")).toBeNull()
    expect(ownDoc.querySelectorAll('section[aria-labelledby="queue"] form')).toHaveLength(0)

    // Empty state emits root marker and static CSS with zero raw palette classes
    state.owners = new Map()
    state.queue = []
    state.blocks = []
    const emptyHtml = renderToStaticMarkup(await AdminStatementsPage())
    const emptyDoc = new DOMParser().parseFromString(emptyHtml, "text/html") as unknown as Document
    expect(emptyDoc.querySelector("style[data-admin-statements-print-css]")?.textContent ?? "").toContain(
      "@page { size: A4 portrait; margin: 14mm 12mm 16mm 12mm; }"
    )

    for (const rendered of [html, ownHtml, emptyHtml]) {
      expect(rendered).not.toMatch(RAW_PALETTE_CLASS)
    }
  })
})
