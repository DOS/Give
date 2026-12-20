import { describe, expect, it, vi } from "vitest"

import {
  lookupVietnameseTaxCode,
  VIETQR_BUSINESS_API_BASE_URL,
  VIETQR_TAX_LOOKUP_MAX_RESPONSE_BYTES,
} from "./tax-lookup"

const FIXED_DATE = new Date("2026-12-20T10:30:00.000Z")

describe("lookupVietnameseTaxCode", () => {
  it("returns invalid_tax_code without calling fetch for malformed or injection MSTs", async () => {
    const mockFetch = vi.fn<typeof fetch>()

    for (const bad of ["", "12345", "0101248141/../banks", "0101248141?x=1", "abc", "01234-56789"]) {
      const result = await lookupVietnameseTaxCode(bad, { fetchImpl: mockFetch })
      expect(result).toEqual({ status: "invalid_tax_code" })
    }
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it("fetches strictly from https://api.vietqr.io/v2/business/<mst> with redirect: error and returns sanitized snapshot", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          code: "00",
          desc: "Success",
          data: {
            id: "0101248141",
            name: "<b>CÔNG TY CỔ PHẦN FPT</b>\n",
            internationalName: "FPT CORPORATION",
            shortName: "FPT",
            address: "Số 17 phố Duy Tân, Cầu Giấy, Hà Nội",
            status: "NNT đang hoạt động",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    )

    const result = await lookupVietnameseTaxCode(" 0101 248 141 ", {
      declaredOrgName: "CTY CP FPT",
      bankAccountHolderName: "CONG TY CO PHAN FPT",
      fetchImpl: mockFetch,
      now: () => FIXED_DATE,
    })

    expect(mockFetch).toHaveBeenCalledTimes(1)
    const [url, init] = mockFetch.mock.calls[0]
    expect(url).toBe(`${VIETQR_BUSINESS_API_BASE_URL}/0101248141`)
    expect(init?.method).toBe("GET")
    expect(init?.redirect).toBe("error")
    expect(init?.signal).toBeInstanceOf(AbortSignal)

    expect(result.status).toBe("found")
    if (result.status !== "found") return
    expect(result.snapshot).toMatchObject({
      taxCode: "0101248141",
      officialName: "CÔNG TY CỔ PHẦN FPT",
      internationalName: "FPT CORPORATION",
      shortName: "FPT",
      address: "Số 17 phố Duy Tân, Cầu Giấy, Hà Nội",
      taxStatus: "NNT đang hoạt động",
      provider: "vietqr_business",
      fetchedAtIso: "2026-12-20T10:30:00.000Z",
    })
    expect(result.snapshot.legalNameComparison?.matchLevel).toBe("strong_match")
    expect(result.snapshot.bankAccountHolderComparison?.matchLevel).toBe("exact")
  })

  it("supports 13-digit branch MSTs and handles null optional fields cleanly", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          code: "00",
          data: {
            id: "0123456789-001",
            name: "CHI NHÁNH CÔNG TY TNHH ÁNH DƯƠNG",
            internationalName: null,
            shortName: "",
            address: null,
            status: undefined,
          },
        }),
        { status: 200 }
      )
    )

    const result = await lookupVietnameseTaxCode("0123456789001", {
      fetchImpl: mockFetch,
      now: () => FIXED_DATE,
    })

    expect(mockFetch.mock.calls[0][0]).toBe(`${VIETQR_BUSINESS_API_BASE_URL}/0123456789-001`)
    expect(result).toEqual({
      status: "found",
      snapshot: {
        taxCode: "0123456789-001",
        officialName: "CHI NHÁNH CÔNG TY TNHH ÁNH DƯƠNG",
        internationalName: null,
        shortName: null,
        address: null,
        taxStatus: null,
        provider: "vietqr_business",
        fetchedAtIso: "2026-12-20T10:30:00.000Z",
      },
    })
  })

  it("maps VietQR not-found codes, invalid code 51, rate limits, HTTP 404/429/504/500 properly", async () => {
    const cases: Array<{ response: Response; expected: string }> = [
      {
        response: new Response(JSON.stringify({ code: "52", desc: "Tax not found" }), { status: 200 }),
        expected: "not_found",
      },
      { response: new Response(JSON.stringify({ code: "00", data: null }), { status: 200 }), expected: "not_found" },
      {
        response: new Response(JSON.stringify({ code: "51", desc: "Tax invalid" }), { status: 200 }),
        expected: "invalid_tax_code",
      },
      {
        response: new Response(JSON.stringify({ code: "429", desc: "Too many" }), { status: 200 }),
        expected: "rate_limited",
      },
      { response: new Response("", { status: 404 }), expected: "not_found" },
      { response: new Response("", { status: 429 }), expected: "rate_limited" },
      { response: new Response("", { status: 504 }), expected: "timeout" },
      { response: new Response("", { status: 408 }), expected: "timeout" },
      { response: new Response("", { status: 500 }), expected: "unavailable" },
      {
        response: new Response("", { status: 302, headers: { Location: "https://evil.example" } }),
        expected: "unavailable",
      },
      { response: new Response("{bad-json", { status: 200 }), expected: "unavailable" },
      {
        response: new Response(JSON.stringify({ code: "99", desc: "Error" }), { status: 200 }),
        expected: "unavailable",
      },
    ]

    for (const { response, expected } of cases) {
      const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(response)
      const result = await lookupVietnameseTaxCode("0101248141", { fetchImpl: mockFetch })
      expect(result.status).toBe(expected)
    }
  })

  it("rejects mismatched returned MST to prevent upstream key/cache mixup", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          code: "00",
          data: {
            id: "0999999999",
            name: "CÔNG TY KHÁC",
          },
        }),
        { status: 200 }
      )
    )

    const result = await lookupVietnameseTaxCode("0101248141", { fetchImpl: mockFetch })
    expect(result).toEqual({ status: "unavailable" })
  })

  it("enforces <= 64 KiB bounded response read via both Content-Length and streaming cap", async () => {
    // 1. Oversized Content-Length header
    const headerFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("{}", {
        status: 200,
        headers: { "Content-Length": String(VIETQR_TAX_LOOKUP_MAX_RESPONSE_BYTES + 1) },
      })
    )
    expect(await lookupVietnameseTaxCode("0101248141", { fetchImpl: headerFetch })).toEqual({ status: "unavailable" })

    // 2. Oversized streamed payload without Content-Length
    const hugeBody = JSON.stringify({
      code: "00",
      data: {
        id: "0101248141",
        name: "A".repeat(VIETQR_TAX_LOOKUP_MAX_RESPONSE_BYTES + 1024),
      },
    })
    const streamFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response(hugeBody, { status: 200 }))
    expect(await lookupVietnameseTaxCode("0101248141", { fetchImpl: streamFetch })).toEqual({ status: "unavailable" })
  })

  it("maps timeout and redirect/network errors fail-open without throwing", async () => {
    const timeoutFetch = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(init.signal?.reason ?? new DOMException("Timed out", "TimeoutError"))
        })
      })
    })
    expect(await lookupVietnameseTaxCode("0101248141", { fetchImpl: timeoutFetch, timeoutMs: 25 })).toEqual({
      status: "timeout",
    })

    const redirectErrorFetch = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("redirect mode is set to error"))
    expect(await lookupVietnameseTaxCode("0101248141", { fetchImpl: redirectErrorFetch })).toEqual({
      status: "unavailable",
    })

    // Mid-body streaming timeout after HTTP 200 headers arrive
    const stalledStreamFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"code":"00",'))
          },
        }),
        { status: 200 }
      )
    )
    expect(await lookupVietnameseTaxCode("0101248141", { fetchImpl: stalledStreamFetch, timeoutMs: 25 })).toEqual({
      status: "timeout",
    })

    // Caller-initiated AbortSignal cancellation maps to unavailable (not timeout)
    const callerController = new AbortController()
    callerController.abort(new DOMException("Cancelled by caller", "AbortError"))
    const abortedFetch = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      throw init?.signal?.reason ?? new DOMException("Aborted", "AbortError")
    })
    expect(
      await lookupVietnameseTaxCode("0101248141", {
        fetchImpl: abortedFetch,
        signal: callerController.signal,
      })
    ).toEqual({ status: "unavailable" })
  })
})
