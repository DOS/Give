import { describe, expect, it } from "vitest"

import { SCREENING_DISCLAIMER_VI } from "@/lib/ai-screening/types"

import { formatPlainDisclaimerVi } from "./checker-shared"

describe("formatPlainDisclaimerVi (DOS/Give#1140)", () => {
  it("falls back to SCREENING_DISCLAIMER_VI (rewritten to plain Vietnamese) when raw is undefined or blank", () => {
    const expected = SCREENING_DISCLAIMER_VI.replace(/dữ liệu đối chiếu DOSafe/gi, "dữ liệu cảnh báo an toàn").replace(
      /\bDOSafe\b/gi,
      "hệ thống cảnh báo an toàn"
    )
    expect(formatPlainDisclaimerVi(undefined)).toBe(expected)
    expect(formatPlainDisclaimerVi("")).toBe(expected)
    expect(formatPlainDisclaimerVi("   \n\t  ")).toBe(expected)
    expect(formatPlainDisclaimerVi(undefined)).not.toMatch(/DOSafe/i)
    expect(formatPlainDisclaimerVi(undefined)).toContain("dữ liệu cảnh báo an toàn")
  })

  it("rewrites 'dữ liệu đối chiếu DOSafe' and standalone 'DOSafe' case-insensitively", () => {
    expect(formatPlainDisclaimerVi("Dựa trên dữ liệu đối chiếu DOSafe và quy tắc cộng đồng.")).toBe(
      "Dựa trên dữ liệu cảnh báo an toàn và quy tắc cộng đồng."
    )
    expect(formatPlainDisclaimerVi("Đối chiếu nhanh qua dosafe không thay thế xác minh pháp lý.")).toBe(
      "Đối chiếu nhanh qua hệ thống cảnh báo an toàn không thay thế xác minh pháp lý."
    )
  })

  it("preserves already plain-Vietnamese disclaimer strings while trimming surrounding whitespace", () => {
    expect(formatPlainDisclaimerVi("  Kết quả chỉ mang tính tham khảo.  ")).toBe("Kết quả chỉ mang tính tham khảo.")
  })
})
