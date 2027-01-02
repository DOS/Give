import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  buildVietnamCarrierCsv,
  DEFAULT_CARRIER_WEIGHT_GRAMS,
  evaluateCarrierRow,
  evaluateCarrierRows,
  extractVietnamProvinceAndRegion,
  filterEvaluatedCarrierRows,
  normalizeVietnamCarrierPhone,
  summarizeFulfillmentReadiness,
  VIETNAM_CARRIER_PRESETS,
  vietnamCarrierCsvFilename,
  type CarrierExportRowInput,
} from "./vietnam-carrier-export"

function makeRow(overrides: Partial<CarrierExportRowInput> = {}): CarrierExportRowInput {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    referenceCode: "GVBK1001",
    backerName: "Nguyễn Minh Anh",
    tierTitle: "Gói Bản Sớm",
    requiresShipping: true,
    intendedAmount: 350_000,
    shippingAddress: {
      recipient: "Nguyễn Minh Anh",
      phone: "0901234567",
      address: "12 Lê Lợi, Phường Bến Nghé, Quận 1, TP.HCM",
    },
    fulfillmentStatus: "pending",
    fulfillmentNote: null,
    surveySummary: null,
    ...overrides,
  }
}

function parseCsvLines(csv: string): string[][] {
  expect(csv.startsWith("\uFEFF")).toBe(true)
  const content = csv.slice(1)
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let inQuotes = false

  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i]
    if (inQuotes) {
      if (ch === '"' && content[i + 1] === '"') {
        cell += '"'
        i += 1
      } else if (ch === '"') {
        inQuotes = false
      } else {
        cell += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
    } else if (ch === ",") {
      row.push(cell)
      cell = ""
    } else if (ch === "\r" && content[i + 1] === "\n") {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ""
      i += 1
    } else if (ch === "\n") {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ""
    } else {
      cell += ch
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

describe("extractVietnamProvinceAndRegion", () => {
  it.each([
    ["12 Lê Lợi, Phường Bến Nghé, Quận 1, TP.HCM", "TP. Hồ Chí Minh", "Miền Nam"],
    ["88 Nguyễn Huệ, Sài Gòn", "TP. Hồ Chí Minh", "Miền Nam"],
    ["45 Cầu Giấy, Quan Cau Giay, Ha Noi", "Hà Nội", "Miền Bắc"],
    ["101 Lạch Tray, Ngô Quyền, HP", "Hải Phòng", "Miền Bắc"],
    ["22 Bạch Đằng, Hải Châu, Đà Nẵng", "Đà Nẵng", "Miền Trung"],
    ["5 Lê Lợi, TP. Huế, Thừa Thiên Huế", "Thừa Thiên Huế", "Miền Trung"],
    ["19 Trần Phú, Nha Trang, Khánh Hòa", "Khánh Hòa", "Miền Trung"],
    ["14 Đại lộ Hòa Bình, Ninh Kiều, Cần Thơ", "Cần Thơ", "Miền Nam"],
    ["77 Đường 30/4, Vũng Tàu, BR-VT", "Bà Rịa - Vũng Tàu", "Miền Nam"],
    ["77 Đường 30/4, Phường 1, BR-VT", "Bà Rịa - Vũng Tàu", "Miền Nam"],
    ["12 Điện Biên Phủ, Quận 1 TPHCM", "TP. Hồ Chí Minh", "Miền Nam"],
    ["Số 12, Điện Biên Phủ, Quận 1 TPHCM", "TP. Hồ Chí Minh", "Miền Nam"],
    ["12 Lê Lợi\nQuận 1\nTP.HCM", "TP. Hồ Chí Minh", "Miền Nam"],
    ["15 Nguyễn Trãi, Biên Hòa, Đồng Nai", "Đồng Nai", "Miền Nam"],
    ["Phường Tân Phong, Biên Hòa, DN", "Đồng Nai", "Miền Nam"],
    ["123 Đường ABC, Khu phố 2, Đà Lạt, Lâm Đồng", "Lâm Đồng", "Miền Trung"],
    ["Nha Trang, Số 123 Thái Nguyên", "Khánh Hòa", "Miền Trung"],
    ["Nha Trang, Số 12/4a Thái Nguyên", "Khánh Hòa", "Miền Trung"],
    ["Nha Trang, Số 12-4a Thái Nguyên", "Khánh Hòa", "Miền Trung"],
    ["12 Q1 TPHCM", "TP. Hồ Chí Minh", "Miền Nam"],
  ])("detects province and region for %s", (address, expectedProvince, expectedRegion) => {
    const result = extractVietnamProvinceAndRegion(address)
    expect(result).toEqual({
      province: expectedProvince,
      region: expectedRegion,
      hasKnownProvince: true,
    })
  })

  it("prefers explicit province hint when provided", () => {
    const result = extractVietnamProvinceAndRegion("12 Đường không ghi tỉnh", "Bình Dương")
    expect(result).toEqual({
      province: "Bình Dương",
      region: "Miền Nam",
      hasKnownProvince: true,
    })
  })

  it("returns unknown fallback when no Vietnam province matches and avoids street-name false positives", () => {
    for (const ambiguous of [
      "Số 5 ngõ 12 đường An Dương Vương",
      "88 Nguyễn Huệ",
      "12 Lê Lợi, Phường Quang Vinh",
      "123 Điện Biên Phủ",
      "Số 12, Điện Biên Phủ, Quận Bình Thạnh",
      "123 Điện Biên Phủ, Phường 15, Quận Bình Thạnh",
      "159 Xa lộ Hà Nội",
      "55 Đường Hà Nội",
      "Số 123 Thái Nguyên",
      "Số 12/4a Thái Nguyên",
      "Số 12-4a Thái Nguyên",
      "12/4 Thái Nguyên",
      "",
    ]) {
      expect(extractVietnamProvinceAndRegion(ambiguous)).toEqual({
        province: "Chưa rõ tỉnh/thành",
        region: "Khác",
        hasKnownProvince: false,
      })
    }
  })

  it("scans segments right-to-left so destination city wins over street name", () => {
    const result = extractVietnamProvinceAndRegion("55 Đường Hà Nội, Quận 1, TP. Hồ Chí Minh")
    expect(result.province).toBe("TP. Hồ Chí Minh")
    expect(result.region).toBe("Miền Nam")
  })
})

describe("evaluateCarrierRow & summarizeFulfillmentReadiness", () => {
  it("classifies ready, missing_address, and no_shipping rows accurately", () => {
    const ready = evaluateCarrierRow(makeRow())
    expect(ready.readiness).toBe("ready")
    expect(ready.missingFields).toEqual([])
    expect(ready.shipping.province).toBe("TP. Hồ Chí Minh")

    const noShipping = evaluateCarrierRow(
      makeRow({
        id: "2",
        requiresShipping: false,
        shippingAddress: null,
      })
    )
    expect(noShipping.readiness).toBe("no_shipping")
    expect(noShipping.missingFields).toEqual([])

    const digitalWithAddress = evaluateCarrierRow(
      makeRow({
        id: "3",
        requiresShipping: false,
      })
    )
    expect(digitalWithAddress.readiness).toBe("no_shipping")

    const missingAll = evaluateCarrierRow(
      makeRow({
        id: "4",
        requiresShipping: true,
        shippingAddress: null,
      })
    )
    expect(missingAll.readiness).toBe("missing_address")
    expect(missingAll.missingFields).toEqual(["recipient", "phone", "address"])

    const badPhoneAndShortAddr = evaluateCarrierRow(
      makeRow({
        id: "5",
        requiresShipping: true,
        shippingAddress: {
          recipient: "Trần Hà",
          phone: "12345",
          address: "Hà Nội",
        },
      })
    )
    expect(badPhoneAndShortAddr.readiness).toBe("missing_address")
    expect(badPhoneAndShortAddr.missingFields).toEqual(["phone", "address"])

    const shipped = evaluateCarrierRow(makeRow({ id: "6", fulfillmentStatus: "shipped" }))
    expect(shipped.readiness).toBe("already_shipped")
    expect(shipped.missingFields).toEqual([])

    const delivered = evaluateCarrierRow(makeRow({ id: "7", fulfillmentStatus: "delivered" }))
    expect(delivered.readiness).toBe("already_shipped")
    expect(delivered.missingFields).toEqual([])

    const issue = evaluateCarrierRow(makeRow({ id: "7b", fulfillmentStatus: "issue" }))
    expect(issue.readiness).toBe("has_issue")
    expect(issue.missingFields).toEqual([])

    const emptyStreet = evaluateCarrierRow(
      makeRow({
        id: "8",
        shippingAddress: {
          recipient: "Trần Hà",
          phone: "0901234567",
          address: "",
          ward: "Phường Bến Nghé",
          district: "Quận 1",
          province: "TP. Hồ Chí Minh",
        },
      })
    )
    expect(emptyStreet.readiness).toBe("missing_address")
    expect(emptyStreet.missingFields).toEqual(["address"])

    const foreignPhone = evaluateCarrierRow(
      makeRow({
        id: "9",
        shippingAddress: {
          recipient: "Trần Hà",
          phone: "+14155551234",
          address: "12 Lê Lợi, Quận 1, TP.HCM",
        },
      })
    )
    expect(foreignPhone.readiness).toBe("missing_address")
    expect(foreignPhone.missingFields).toEqual(["phone"])
  })

  it("normalizes Vietnamese +84 / 84 phone numbers to domestic 0xxxxxxxxx and rejects non-VN numbers", () => {
    expect(normalizeVietnamCarrierPhone("0901234567")).toBe("0901234567")
    expect(normalizeVietnamCarrierPhone("+84901234567")).toBe("0901234567")
    expect(normalizeVietnamCarrierPhone("+84 90 123 4567")).toBe("0901234567")
    expect(normalizeVietnamCarrierPhone("+84 0901234567")).toBe("0901234567")
    expect(normalizeVietnamCarrierPhone("84901234567")).toBe("0901234567")
    expect(normalizeVietnamCarrierPhone("84 0901234567")).toBe("0901234567")
    expect(normalizeVietnamCarrierPhone("8402838234567")).toBe("02838234567")
    expect(normalizeVietnamCarrierPhone("028-3823-4567")).toBe("02838234567")
    expect(normalizeVietnamCarrierPhone("090123456")).toBeNull()
    expect(normalizeVietnamCarrierPhone("0283823456")).toBeNull()
    expect(normalizeVietnamCarrierPhone("+14155551234")).toBeNull()
    expect(normalizeVietnamCarrierPhone("+SUM(1,2)")).toBeNull()
    expect(normalizeVietnamCarrierPhone("12345")).toBeNull()
  })

  it("merges structured ward/district/province using token-boundary dedup (Phường 1 vs Phường 15) and gates survey summary behind opt-in", () => {
    const input = makeRow({
      shippingAddress: {
        recipient: "Phạm Lan",
        phone: "0912345678",
        address: "42 Đường Phường 15",
        ward: "Phường 1",
        district: "Quận 5",
        province: "TP. Hồ Chí Minh",
        note: "Gọi trước khi giao",
      },
      surveySummary: "Kích cỡ: L",
      fulfillmentNote: "Đóng gói kỹ",
    })
    const defaultRow = evaluateCarrierRow(input)
    expect(defaultRow.readiness).toBe("ready")
    expect(defaultRow.shipping.fullAddress).toBe("42 Đường Phường 15, Phường 1, Quận 5, TP. Hồ Chí Minh")
    expect(defaultRow.shipping.deliveryNote).toBe("Gọi trước khi giao | Đóng gói kỹ")

    const optInRow = evaluateCarrierRow(input, { includeSurveySummary: true })
    expect(optInRow.shipping.deliveryNote).toBe("Gọi trước khi giao | Kích cỡ: L | Đóng gói kỹ")
  })

  it("filters rows and aggregates regions/provinces only for shippable ready rows", () => {
    const evaluated = evaluateCarrierRows([
      makeRow({ id: "1", referenceCode: "GV1" }),
      makeRow({
        id: "2",
        referenceCode: "GV2",
        shippingAddress: { recipient: "B", phone: "0911111111", address: "12 Lý Thường Kiệt, TP.HCM" },
      }),
      makeRow({
        id: "3",
        referenceCode: "GV3",
        shippingAddress: { recipient: "An", phone: "0922222222", address: "88 Cầu Giấy, Hà Nội" },
      }),
      makeRow({
        id: "4",
        referenceCode: "GV4",
        shippingAddress: { recipient: "Bình", phone: "0933333333", address: "15 Nguyễn Văn Linh, Đà Nẵng" },
      }),
      makeRow({ id: "5", referenceCode: "GV5", shippingAddress: null }),
      makeRow({ id: "6", referenceCode: "GV6", requiresShipping: false, shippingAddress: null }),
      makeRow({ id: "7", referenceCode: "GV7", fulfillmentStatus: "shipped" }),
      makeRow({ id: "8", referenceCode: "GV8", fulfillmentStatus: "delivered" }),
      makeRow({ id: "9", referenceCode: "GV9", fulfillmentStatus: "issue" }),
    ])

    expect(filterEvaluatedCarrierRows(evaluated, "all")).toHaveLength(9)
    expect(filterEvaluatedCarrierRows(evaluated, "ready").map((r) => r.input.referenceCode)).toEqual([
      "GV1",
      "GV3",
      "GV4",
    ])
    expect(filterEvaluatedCarrierRows(evaluated, "missing_address").map((r) => r.input.referenceCode)).toEqual([
      "GV2",
      "GV5",
    ])

    const summary = summarizeFulfillmentReadiness(evaluated)
    expect(summary.total).toBe(9)
    expect(summary.readyCount).toBe(3)
    expect(summary.missingAddressCount).toBe(2)
    expect(summary.alreadyShippedCount).toBe(2)
    expect(summary.issueCount).toBe(1)
    expect(summary.noShippingCount).toBe(1)
    expect(summary.regions).toEqual([
      { region: "Miền Bắc", count: 1 },
      { region: "Miền Trung", count: 1 },
      { region: "Miền Nam", count: 1 },
    ])
    expect(summary.provinces).toEqual([
      { province: "Đà Nẵng", region: "Miền Trung", count: 1 },
      { province: "Hà Nội", region: "Miền Bắc", count: 1 },
      { province: "TP. Hồ Chí Minh", region: "Miền Nam", count: 1 },
    ])
  })
})

describe("buildVietnamCarrierCsv", () => {
  it.each([
    ["ghtk", 11, "van-don-ghtk-den-go-thu-cong-2027-01-02.csv"],
    ["ghn", 12, "van-don-ghn-den-go-thu-cong-2027-01-02.csv"],
    ["vtp", 14, "van-don-vtp-den-go-thu-cong-2027-01-02.csv"],
  ] as const)(
    "formats %s bulk CSV with UTF-8 BOM, CRLF, exact columns, and skipped counts",
    (carrier, expectedCols, expectedFilename) => {
      const inputs = [
        makeRow({
          id: "r1",
          referenceCode: "GVBK1001",
          tierTitle: "Đèn gỗ bản chuẩn",
          intendedAmount: 5_000_000,
          declaredValue: 350_000,
          surveySummary: "Màu: Vàng ấm",
        }),
        makeRow({
          id: "r2",
          referenceCode: "GVBK1002",
          shippingAddress: null,
        }),
        makeRow({
          id: "r3",
          referenceCode: "GVBK1003",
          requiresShipping: false,
          shippingAddress: null,
        }),
        makeRow({
          id: "r4",
          referenceCode: "GVBK1004",
          fulfillmentStatus: "shipped",
        }),
        makeRow({
          id: "r5",
          referenceCode: "GVBK1005",
          fulfillmentStatus: "issue",
        }),
      ]

      const result = buildVietnamCarrierCsv(inputs, carrier, {
        campaignSlug: "Đèn gỗ thủ công!",
        dateStamp: "2027-01-02",
        includeSurveySummary: true,
      })

      expect(result.carrier).toBe(carrier)
      expect(result.filename).toBe(expectedFilename)
      expect(vietnamCarrierCsvFilename(carrier, "Đèn gỗ thủ công!", "2027-01-02")).toBe(expectedFilename)
      expect(result.exportedCount).toBe(1)
      expect(result.skippedIncompleteCount).toBe(1)
      expect(result.skippedAlreadyShippedCount).toBe(1)
      expect(result.skippedIssueCount).toBe(1)
      expect(result.skippedNoShippingCount).toBe(1)
      expect(result.skippedTotalCount).toBe(4)
      expect(result.skippedReferenceCodes).toEqual(["GVBK1002"])

      const parsed = parseCsvLines(result.csv)
      expect(parsed).toHaveLength(2)
      expect(parsed[0]).toEqual([...VIETNAM_CARRIER_PRESETS[carrier].headers])
      expect(parsed[0]).toHaveLength(expectedCols)
      expect(parsed[1]).toHaveLength(expectedCols)

      expect(parsed[1][0]).toBe("GVBK1001")
      expect(parsed[1][1]).toBe("Nguyễn Minh Anh")
      expect(parsed[1][2]).toBe("0901234567")
      expect(parsed[1][3]).toBe("12 Lê Lợi, Phường Bến Nghé, Quận 1, TP.HCM")
      expect(parsed[1][4]).toBe("TP. Hồ Chí Minh")
      expect(parsed[1][5]).toBe("Đèn gỗ bản chuẩn")

      if (carrier === "ghtk") {
        expect(parsed[1][6]).toBe("1")
        expect(parsed[1][7]).toBe(String(DEFAULT_CARRIER_WEIGHT_GRAMS))
        expect(parsed[1][8]).toBe("350000")
        expect(parsed[1][9]).toBe("0")
        expect(parsed[1][10]).toBe("Màu: Vàng ấm")
      } else if (carrier === "ghn") {
        expect(parsed[1][6]).toBe("1")
        expect(parsed[1][7]).toBe(String(DEFAULT_CARRIER_WEIGHT_GRAMS))
        expect(parsed[1][8]).toBe("350000")
        expect(parsed[1][9]).toBe("0")
        expect(parsed[1][10]).toBe("Cho xem hàng, không cho thử")
        expect(parsed[1][11]).toBe("Màu: Vàng ấm")
      } else {
        expect(parsed[1][6]).toBe("Hàng hóa")
        expect(parsed[1][7]).toBe("VCN")
        expect(parsed[1][8]).toBe("1")
        expect(parsed[1][9]).toBe(String(DEFAULT_CARRIER_WEIGHT_GRAMS))
        expect(parsed[1][10]).toBe("350000")
        expect(parsed[1][11]).toBe("0")
        expect(parsed[1][12]).toBe("Cả ngày")
        expect(parsed[1][13]).toBe("Màu: Vàng ấm")
      }
    }
  )

  it("neutralizes spreadsheet formula injection (=, +, -, @, tab, CR, leading ignorable) on every exported cell", () => {
    const poisoned = makeRow({
      referenceCode: "=CMD|' /C calc'!A0",
      tierTitle: '\t=HYPERLINK("https://evil.example")',
      shippingAddress: {
        recipient: "+SUM(1,2)",
        phone: "+84901234567",
        address: '@IMPORTXML("http://x","//a"), 12 Lê Lợi, Hà Nội',
        note: "-2+3",
      },
      fulfillmentNote: "\r=1+1",
      surveySummary: "\u200B+MALICIOUS",
    })

    const result = buildVietnamCarrierCsv([poisoned], "ghtk", {
      campaignSlug: "test",
      dateStamp: "2027-01-02",
      includeSurveySummary: true,
    })
    const parsed = parseCsvLines(result.csv)
    expect(parsed).toHaveLength(2)

    // Every formula-trigger cell is prefixed with a leading single quote by canonical buildCsv();
    // Vietnamese +84 phone is normalized to clean domestic 0901234567 for carrier portal acceptance.
    expect(parsed[1][0]).toBe("'=CMD|' /C calc'!A0")
    expect(parsed[1][1]).toBe("'+SUM(1,2)")
    expect(parsed[1][2]).toBe("0901234567")
    expect(parsed[1][3]).toBe('\'@IMPORTXML("http://x","//a"), 12 Lê Lợi, Hà Nội')
    expect(parsed[1][5]).toBe('\'=HYPERLINK("https://evil.example")')
    expect(parsed[1][10]).toBe("'-2+3 | \u200B+MALICIOUS | =1+1")

    // Leading tab/CR on untrimmed fields (e.g. referenceCode) are also neutralized directly.
    const tabCr = buildVietnamCarrierCsv(
      [makeRow({ id: "t1", referenceCode: "\tGVBK1" }), makeRow({ id: "t2", referenceCode: "\rGVBK2" })],
      "ghtk",
      { campaignSlug: "test", dateStamp: "2027-01-02" }
    )
    const tabCrParsed = parseCsvLines(tabCr.csv)
    expect(tabCrParsed[1][0]).toBe("'\tGVBK1")
    expect(tabCrParsed[2][0]).toBe("'\rGVBK2")
  })

  it("documents carrier presets as normalized CSV exports for Excel mapping rather than direct upload", () => {
    for (const preset of Object.values(VIETNAM_CARRIER_PRESETS)) {
      expect(preset.portalHint).toContain("Dữ liệu đã chuẩn hóa sẵn (CSV mở bằng Excel)")
      expect(preset.portalHint).toContain("sao chép hoặc ghép cột vào mẫu Excel chính thức")
    }
  })

  it("never uses U+2014 em-dashes or Safari < 16.4 regex lookbehinds", () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const src = readFileSync(resolve(dir, "vietnam-carrier-export.ts"), "utf8")
    expect(src).not.toContain("\u2014")
    expect(src).not.toMatch(/\(\?<[=!]/)
  })
})
