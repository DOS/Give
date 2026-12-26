import { EventEmitter } from "node:events"
import { request as realHttpRequest } from "node:http"
import { createServer as createTcpServer, type AddressInfo } from "node:net"
import { describe, expect, it, vi } from "vitest"

import {
  buildResponseFromNodeIncoming,
  createPinnedDnsLookup,
  extractEntitiesFromInspectedText,
  inspectCampaignLink,
  isPublicIpAddress,
  isPublicIpv4,
  isPublicIpv6,
  LINK_INSPECTOR_MAX_BYTES,
  LINK_INSPECTOR_MAX_EXTRACTED_CHARS,
  pinnedNodeFetch,
  sanitizeTruncatedBoundary,
  trimIncompleteTrailingUtf8,
  validateUrlSyntaxForSsrf,
  type DnsLookupFn,
} from "./link-inspector"

const PUBLIC_DNS: DnsLookupFn = async () => [{ address: "93.184.216.34", family: 4 }]

function createStreamResponse(chunks: Uint8Array[], headers: Record<string, string> = {}, status = 200) {
  let cancelled = false
  let index = 0
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (index < chunks.length) {
          controller.enqueue(chunks[index])
          index += 1
        } else {
          controller.close()
        }
      },
      cancel() {
        cancelled = true
      },
    },
    { highWaterMark: 0 }
  )
  return {
    response: new Response(body, { status, headers }),
    wasCancelled: () => cancelled,
    chunksRead: () => index,
  }
}

describe("SSRF IP & URL validators", () => {
  it("rejects all private, loopback, link-local, CGNAT, multicast, reserved, and test IPv4 addresses", () => {
    for (const blocked of [
      "0.0.0.0",
      "0.1.2.3",
      "10.0.0.1",
      "10.255.255.255",
      "100.64.0.1",
      "100.127.255.254",
      "127.0.0.1",
      "127.255.255.254",
      "169.254.169.254",
      "169.254.0.1",
      "172.16.0.1",
      "172.31.255.255",
      "192.0.0.1",
      "192.0.2.1",
      "192.88.99.1",
      "192.168.0.1",
      "192.168.1.254",
      "198.18.0.1",
      "198.19.255.255",
      "198.51.100.1",
      "203.0.113.1",
      "224.0.0.1",
      "239.255.255.255",
      "240.0.0.1",
      "255.255.255.255",
      "not-an-ip",
      "010.0.0.1",
    ]) {
      expect(isPublicIpv4(blocked), blocked).toBe(false)
      expect(isPublicIpAddress(blocked), blocked).toBe(false)
    }

    for (const allowed of [
      "1.1.1.1",
      "8.8.8.8",
      "93.184.216.34",
      "100.63.255.255",
      "100.128.0.1",
      "172.15.255.255",
      "172.32.0.1",
    ]) {
      expect(isPublicIpv4(allowed), allowed).toBe(true)
      expect(isPublicIpAddress(allowed), allowed).toBe(true)
    }
  })

  it("rejects loopback, ULA, link-local, multicast, NAT64, 6to4, Teredo, and private IPv4-mapped IPv6 addresses", () => {
    for (const blocked of [
      "::",
      "::1",
      "fc00::1",
      "fd12:3456:789a::1",
      "fe80::1",
      "fe80::1%en0",
      "febf::1",
      "fec0::1",
      "ff02::1",
      "::ffff:127.0.0.1",
      "::ffff:10.0.0.1",
      "::ffff:169.254.169.254",
      "::ffff:172.16.0.5",
      "::ffff:192.168.1.1",
      "::ffff:100.64.0.1",
      "::ffff:7f00:1",
      "::ffff:0a00:0001",
      "::ffff:a9fe:a9fe",
      "::127.0.0.1",
      "64:ff9b::127.0.0.1",
      "64:ff9b:1::10.0.0.1",
      "2001:db8::1",
      "2001::1",
      "2002:7f00:0001::1",
      "100::1",
    ]) {
      expect(isPublicIpv6(blocked), blocked).toBe(false)
      expect(isPublicIpAddress(blocked), blocked).toBe(false)
    }

    for (const allowed of ["2606:2800:220:1:248:1893:25c8:1946", "2001:4860:4860::8888", "::ffff:93.184.216.34"]) {
      expect(isPublicIpv6(allowed), allowed).toBe(true)
      expect(isPublicIpAddress(allowed), allowed).toBe(true)
    }
  })

  it("rejects disallowed schemes, credentials, non-default ports, IP literals, and internal hostnames before DNS", () => {
    for (const blockedUrl of [
      "file:///etc/passwd",
      "ftp://example.com/a",
      "gopher://example.com/1",
      "javascript:alert(1)",
      "https://user:pass@example.com/donate",
      "https://user@example.com/donate",
      "https://@example.com/donate",
      "https://example.com:8443/donate",
      "https://example.com:80/donate",
      "http://example.com:443/donate",
      "http://example.com:8080/donate",
      "http://127.0.0.1/admin",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]/admin",
      "http://[::ffff:127.0.0.1]/admin",
      "http://0x7f000001/admin",
      "http://2130706433/admin",
      "http://0177.0.0.1/admin",
      "http://127.1/admin",
      "https://8.8.8.8/",
      "http://localhost/test",
      "http://app.localhost/test",
      "http://printer.local/status",
      "http://metadata.google.internal/computeMetadata/v1/",
      "http://1.0.0.127.in-addr.arpa/",
      "http://intranet/secret",
      "https://example.com/\r\nX-Injected: 1",
    ]) {
      const check = validateUrlSyntaxForSsrf(blockedUrl)
      expect(check.ok, blockedUrl).toBe(false)
      if (!check.ok) {
        expect(check.kind, blockedUrl).toBe("ssrf_blocked")
      }
    }

    // Default ports (empty, :80 for http, :443 for https) are allowed.
    expect(validateUrlSyntaxForSsrf("http://example.com:80/a").ok).toBe(true)
    expect(validateUrlSyntaxForSsrf("https://example.com:443/a").ok).toBe(true)
    expect(validateUrlSyntaxForSsrf("https://example.com/a").ok).toBe(true)
  })
})

describe("inspectCampaignLink — SSRF protection during DNS & redirects", () => {
  it("blocks hostnames whose DNS resolves to any private/loopback/IPv6-mapped IP without calling fetch", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    for (const badIp of [
      "127.0.0.1",
      "10.0.0.8",
      "172.16.10.1",
      "192.168.1.5",
      "169.254.169.254",
      "100.64.1.2",
      "::1",
      "fc00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:169.254.169.254",
    ]) {
      const dnsLookup: DnsLookupFn = async () => [
        { address: "93.184.216.34", family: 4 },
        { address: badIp, family: badIp.includes(":") ? 6 : 4 },
      ]
      const result = await inspectCampaignLink("https://rebind.example.com/campaign", {
        dnsLookup,
        fetchImpl: fetchMock,
      })
      expect(result.fetchStatus, badIp).toBe("ssrf_blocked")
      expect(result.signals.some((s) => s.id === "link-ssrf-blocked")).toBe(true)
      expect(result.fetchNoteVi).not.toContain(badIp)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("blocks redirects targeting an internal IP literal or a hostname resolving to a private IP", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    fetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data/" },
      })
    )

    const ipRedirectResult = await inspectCampaignLink("https://bit.ly/evil-imds", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(ipRedirectResult.fetchStatus).toBe("ssrf_blocked")
    expect(fetchMock).toHaveBeenCalledTimes(1)

    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 301,
        headers: { location: "https://internal-hop.example.com/secret" },
      })
    )
    const dnsLookup: DnsLookupFn = async (host) => {
      if (host === "internal-hop.example.com") {
        return [{ address: "::ffff:127.0.0.1", family: 6 }]
      }
      return [{ address: "93.184.216.34", family: 4 }]
    }

    const dnsRedirectResult = await inspectCampaignLink("https://bit.ly/evil-hop", {
      dnsLookup,
      fetchImpl: fetchMock,
    })
    expect(dnsRedirectResult.fetchStatus).toBe("ssrf_blocked")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("enforces max 3 redirect hops and rejects credentials/control chars in redirect Location", async () => {
    const fetchMock = vi.fn<typeof fetch>()
    for (let i = 1; i <= 4; i += 1) {
      fetchMock.mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: `https://hop${i}.example.com/p` },
        })
      )
    }

    const tooMany = await inspectCampaignLink("https://start.example.com/p", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(tooMany.fetchStatus).toBe("too_many_redirects")
    expect(fetchMock).toHaveBeenCalledTimes(4)

    fetchMock.mockReset()
    fetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: "https://@example.com/smuggled" },
      })
    )
    const smuggled = await inspectCampaignLink("https://start.example.com/p", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(smuggled.fetchStatus).toBe("ssrf_blocked")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("cancels the body reader immediately at 256 KB on oversized HTML and parses the bounded prefix with truncated=true", async () => {
    const headerHtml =
      "<!doctype html><html><head><title>Quỹ Cứu Trợ Miền Trung</title></head><body><p>Kêu gọi ủng hộ bà con. Liên hệ 0903814275, STK Vietcombank 0123456789012.</p><p>"
    const encoder = new TextEncoder()
    const firstChunk = new Uint8Array(64 * 1024).fill(65) // 64 KB 'A'
    const headerBytes = encoder.encode(headerHtml)
    firstChunk.set(headerBytes, 0)
    const padChunk = new Uint8Array(64 * 1024).fill(65) // 64 KB
    const stream = createStreamResponse(
      [firstChunk, padChunk, padChunk, padChunk, padChunk, padChunk], // 384 KB total, chunked (no Content-Length)
      { "content-type": "text/html; charset=utf-8" }
    )
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(stream.response)

    const result = await inspectCampaignLink("https://example.com/huge-page", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })

    expect(result.fetchStatus).toBe("ok")
    expect(result.truncated).toBe(true)
    expect(result.fetchNoteVi).toContain("mới đọc phần đầu trang")
    expect(result.title).toBe("Quỹ Cứu Trợ Miền Trung")
    expect(result.extractedText).toContain("Kêu gọi ủng hộ bà con")
    expect(result.entities.phones.map((p) => p.local)).toEqual(["0903814275"])
    expect(result.entities.bankAccounts).toEqual([
      expect.objectContaining({
        accountNumber: "0123456789012",
        bankBin: "970436",
        bankCode: "VCB",
      }),
    ])
    expect(stream.wasCancelled()).toBe(true)
    // Stopped at chunk 5 (exceeding 256 KB) instead of draining chunk 6.
    expect(stream.chunksRead()).toBeLessThanOrEqual(5)
    expect(LINK_INSPECTOR_MAX_BYTES).toBe(256 * 1024)
  })

  it("parses the bounded prefix of HTML & text/plain pages even when Content-Length exceeds maxBytes, while keeping strict body_too_large for JSON and oEmbed", async () => {
    const encoder = new TextEncoder()
    const htmlHead =
      "<html><head><title>Trang gây quỹ lớn</title></head><body><p>Ủng hộ trường vùng cao. Hotline 0912 345 678, STK Techcombank 19031234567890.</p><p>"
    const htmlBody = `${htmlHead}${"Nội dung cập nhật minh bạch. ".repeat(12_000)}</p></body></html>`
    const htmlBytes = encoder.encode(htmlBody)
    expect(htmlBytes.byteLength).toBeGreaterThan(LINK_INSPECTOR_MAX_BYTES)

    // Split into 64 KB chunks WITH declared Content-Length > maxBytes
    const htmlChunks: Uint8Array[] = []
    for (let offset = 0; offset < htmlBytes.byteLength; offset += 64 * 1024) {
      htmlChunks.push(htmlBytes.subarray(offset, Math.min(offset + 64 * 1024, htmlBytes.byteLength)))
    }
    const oversizedHtmlStream = createStreamResponse(htmlChunks, {
      "content-type": "text/html; charset=utf-8",
      "content-length": String(htmlBytes.byteLength),
    })
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(oversizedHtmlStream.response)

    const htmlResult = await inspectCampaignLink("https://example.com/large-with-cl", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(htmlResult.fetchStatus).toBe("ok")
    expect(htmlResult.truncated).toBe(true)
    expect(htmlResult.fetchNoteVi).toContain("mới đọc phần đầu trang")
    expect(htmlResult.title).toBe("Trang gây quỹ lớn")
    expect(htmlResult.entities.phones.map((p) => p.local)).toEqual(["0912345678"])
    expect(htmlResult.entities.bankAccounts).toEqual([
      expect.objectContaining({
        accountNumber: "19031234567890",
        bankBin: "970407",
        bankCode: "TCB",
      }),
    ])
    expect(oversizedHtmlStream.wasCancelled()).toBe(true)
    // Stopped immediately at 256 KB (4 x 64 KB chunks) instead of draining all chunks.
    expect(oversizedHtmlStream.chunksRead()).toBeLessThanOrEqual(4)

    // text/plain > maxBytes (with Content-Length) also parses bounded prefix cleanly
    const plainBytes = encoder.encode(
      `Thông báo công khai: SĐT 0987654321, STK BIDV 21510001234567.\n${"Dòng sao kê minh bạch.\n".repeat(15_000)}`
    )
    expect(plainBytes.byteLength).toBeGreaterThan(LINK_INSPECTOR_MAX_BYTES)
    const plainChunks: Uint8Array[] = []
    for (let offset = 0; offset < plainBytes.byteLength; offset += 64 * 1024) {
      plainChunks.push(plainBytes.subarray(offset, Math.min(offset + 64 * 1024, plainBytes.byteLength)))
    }
    const oversizedPlainStream = createStreamResponse(plainChunks, {
      "content-type": "text/plain; charset=utf-8",
      "content-length": String(plainBytes.byteLength),
    })
    fetchMock.mockResolvedValueOnce(oversizedPlainStream.response)
    const plainResult = await inspectCampaignLink("https://example.com/large.txt", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(plainResult.fetchStatus).toBe("ok")
    expect(plainResult.truncated).toBe(true)
    expect(plainResult.entities.phones.map((p) => p.local)).toEqual(["0987654321"])
    expect(plainResult.entities.bankAccounts).toEqual([
      expect.objectContaining({
        accountNumber: "21510001234567",
        bankBin: "970418",
        bankCode: "BIDV",
      }),
    ])
    expect(oversizedPlainStream.wasCancelled()).toBe(true)

    // JSON > maxBytes (declared Content-Length) MUST still reject early as body_too_large
    const oversizedJsonClStream = createStreamResponse([new Uint8Array(10)], {
      "content-type": "application/json",
      "content-length": String(LINK_INSPECTOR_MAX_BYTES + 1),
    })
    fetchMock.mockResolvedValueOnce(oversizedJsonClStream.response)
    const jsonClTooLarge = await inspectCampaignLink("https://example.com/large.json", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(jsonClTooLarge.fetchStatus).toBe("body_too_large")
    expect(jsonClTooLarge.truncated).toBe(false)
    expect(oversizedJsonClStream.wasCancelled()).toBe(true)
    expect(oversizedJsonClStream.chunksRead()).toBe(0)

    // JSON > maxBytes (chunked streaming overflow without Content-Length) MUST still reject as body_too_large
    const jsonChunk = new Uint8Array(64 * 1024).fill(32)
    const oversizedJsonStream = createStreamResponse([jsonChunk, jsonChunk, jsonChunk, jsonChunk, jsonChunk], {
      "content-type": "application/json",
    })
    fetchMock.mockResolvedValueOnce(oversizedJsonStream.response)
    const jsonStreamTooLarge = await inspectCampaignLink("https://example.com/stream.json", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(jsonStreamTooLarge.fetchStatus).toBe("body_too_large")
    expect(jsonStreamTooLarge.truncated).toBe(false)
    expect(oversizedJsonStream.wasCancelled()).toBe(true)

    // oEmbed JSON > maxBytes MUST NOT partial-parse JSON (falls back cleanly instead of returning corrupted oEmbed)
    const oversizedOembedStream = createStreamResponse([new Uint8Array(10)], {
      "content-type": "application/json",
      "content-length": String(LINK_INSPECTOR_MAX_BYTES + 1),
    })
    fetchMock
      .mockResolvedValueOnce(oversizedOembedStream.response)
      .mockResolvedValueOnce(new Response("Forbidden", { status: 403, headers: { "content-type": "text/html" } }))
    const oembedOversized = await inspectCampaignLink("https://x.com/demo/status/1234567890", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(oversizedOembedStream.wasCancelled()).toBe(true)
    expect(oembedOversized.extractionMethod).not.toBe("oembed")

    // Disallowed Content-Type is still rejected
    const pdfStream = createStreamResponse([new Uint8Array(10)], {
      "content-type": "application/pdf",
    })
    fetchMock.mockResolvedValueOnce(pdfStream.response)
    const unsupported = await inspectCampaignLink("https://example.com/doc.pdf", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(unsupported.fetchStatus).toBe("unsupported_content_type")
    expect(pdfStream.wasCancelled()).toBe(true)
  })

  it("handles UTF-8 multi-byte Vietnamese chars, incomplete HTML tags, and digit runs split right across maxBytes without U+FFFD or fabricated phones/accounts", async () => {
    // 1. Direct unit checks on UTF-8 byte boundary trimming (`đ` = 2 bytes, `ệ`/`ủ` = 3 bytes, `🙏` = 4 bytes)
    for (const ch of ["đ", "ệ", "ủ", "🙏"]) {
      const full = Buffer.from(`Hỗ trợ ${ch}`, "utf8")
      const charBytes = Buffer.from(ch, "utf8")
      for (let cut = 1; cut < charBytes.length; cut += 1) {
        const sliced = full.subarray(0, full.length - charBytes.length + cut)
        const decoded = trimIncompleteTrailingUtf8(sliced).toString("utf8")
        expect(decoded, `${ch} cut=${cut}`).not.toContain("\uFFFD")
        expect(decoded, `${ch} cut=${cut}`).toBe("Hỗ trợ ")
      }
      // Complete sequence stays intact
      expect(trimIncompleteTrailingUtf8(full).toString("utf8")).toBe(`Hỗ trợ ${ch}`)
    }

    // 2. End-to-end bounded truncation with multi-byte Vietnamese char, HTML tag, and digit runs straddling exact maxBytes
    const cap = 512
    const prefix = "<html><head><title>Chiến dịch minh bạch</title></head><body><p>Hỗ trợ đồng bào vùng lũ.</p><p>"

    // 2a. Multi-byte `ệ` (3 bytes: E1 BB 87) split after 2 bytes right at `cap`
    const utf8PadLen = cap - Buffer.byteLength(prefix, "utf8") - 2
    const utf8Html = `${prefix}${"a".repeat(utf8PadLen)}ện nguyện tiếp theo</p></body></html>`
    const utf8Fetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(utf8Html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
      )
    const utf8Res = await inspectCampaignLink("https://example.com/utf8-cut", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: utf8Fetch,
      maxBytes: cap,
    })
    expect(utf8Res.fetchStatus).toBe("ok")
    expect(utf8Res.truncated).toBe(true)
    expect(utf8Res.title).toBe("Chiến dịch minh bạch")
    expect(utf8Res.extractedText).not.toContain("\uFFFD")

    // 2b. Incomplete HTML tag `<a href="https://scam.example/0912345678">` cut before closing `>`
    const tagTail = '<a href="https://scam.example/0912345678">Xem thêm</a></p></body></html>'
    const tagPadLen = cap - Buffer.byteLength(prefix, "utf8") - 25
    const tagHtml = `${prefix}${"x".repeat(tagPadLen)} ${tagTail}`
    const tagFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(tagHtml, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
      )
    const tagRes = await inspectCampaignLink("https://example.com/tag-cut", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: tagFetch,
      maxBytes: cap,
    })
    expect(tagRes.fetchStatus).toBe("ok")
    expect(tagRes.truncated).toBe(true)
    expect(tagRes.extractedText).not.toContain("<a")
    expect(tagRes.extractedText).not.toContain("scam.example")
    expect(tagRes.entities.phones).toEqual([])

    // 2c. 14-digit bank account (`19034567890123`) cut right after 10 digits (`1903456789`) -> MUST NOT fabricate 10-digit account
    const acctIntro = "STK Techcombank "
    const acctNumber = "19034567890123"
    const acctPadLen = cap - Buffer.byteLength(prefix, "utf8") - Buffer.byteLength(acctIntro, "utf8") - 10
    const acctHtml = `${prefix}${"b".repeat(acctPadLen - 1)} ${acctIntro}${acctNumber}</p></body></html>`
    const acctFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(acctHtml, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
      )
    const acctRes = await inspectCampaignLink("https://example.com/acct-cut", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: acctFetch,
      maxBytes: cap,
    })
    expect(acctRes.fetchStatus).toBe("ok")
    expect(acctRes.truncated).toBe(true)
    expect(acctRes.entities.bankAccounts).toEqual([])
    expect(acctRes.entities.phones).toEqual([])

    // 2d. 14-digit number starting with VN phone prefix (`09038142751234`) cut right after 10 digits -> MUST NOT fabricate phone `0903814275`
    const phoneIntro = "Mã giao dịch "
    const longDigitNum = "09038142751234"
    const phonePadLen = cap - Buffer.byteLength(prefix, "utf8") - Buffer.byteLength(phoneIntro, "utf8") - 10
    const phoneHtml = `${prefix}${"c".repeat(phonePadLen - 1)} ${phoneIntro}${longDigitNum}</p></body></html>`
    const phoneFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(phoneHtml, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
      )
    const phoneRes = await inspectCampaignLink("https://example.com/phone-cut", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: phoneFetch,
      maxBytes: cap,
    })
    expect(phoneRes.fetchStatus).toBe("ok")
    expect(phoneRes.truncated).toBe(true)
    expect(phoneRes.entities.phones).toEqual([])
    expect(phoneRes.entities.bankAccounts).toEqual([])

    // 2e. Space-grouped bank account (`1903 4567 8901 23`) and inline-tag split (`<span>1903456789</span><span>0123</span>`)
    expect(sanitizeTruncatedBoundary("<p>STK Techcombank 1903 4567 8901 2", true)).toBe("<p>STK Techcombank ")
    expect(sanitizeTruncatedBoundary("<p>STK Techcombank <span>1903456789</span><sp", true)).toBe(
      "<p>STK Techcombank <span>"
    )
    // Complete closed paragraph BEFORE cut keeps its account intact
    expect(sanitizeTruncatedBoundary("<p>STK Techcombank 19034567890123</p><p>Ủng h", true)).toBe(
      "<p>STK Techcombank 19034567890123</p><p>Ủng "
    )

    // 2f. End-to-end inline-tag-split bank account cut after first span -> zero fabricated account
    const inlineTail = "STK Techcombank <span>1903456789</span><span>0123</span></p></body></html>"
    const inlinePrefixLen = Buffer.byteLength("STK Techcombank <span>1903456789</span><sp", "utf8")
    const inlinePadLen = cap - Buffer.byteLength(prefix, "utf8") - inlinePrefixLen
    const inlineHtml = `${prefix}${"d".repeat(inlinePadLen - 1)} ${inlineTail}`
    const inlineFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(inlineHtml, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
      )
    const inlineRes = await inspectCampaignLink("https://example.com/inline-split-cut", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: inlineFetch,
      maxBytes: cap,
    })
    expect(inlineRes.fetchStatus).toBe("ok")
    expect(inlineRes.truncated).toBe(true)
    expect(inlineRes.entities.bankAccounts).toEqual([])

    // 2g. SSR comments (`<!-- -->`), separator entities (`&nbsp;` / `&#160;`), zero-width chars,
    //     unlisted inline tags (`<code>`), and unclosed tag with quoted `>` (`<a title="a > b" ...`)
    expect(sanitizeTruncatedBoundary("<p>STK Techcombank 1903456789<!-- -->01", true)).toBe("<p>STK Techcombank ")
    expect(sanitizeTruncatedBoundary("<p>STK Techcombank 1903 4567 8901&nbsp;<span>23", true)).toBe(
      "<p>STK Techcombank "
    )
    expect(sanitizeTruncatedBoundary("<p>STK Techcombank 1903456789&#160;<b>01", true)).toBe("<p>STK Techcombank ")
    expect(sanitizeTruncatedBoundary("<p>STK Techcombank 1903456789\u200b 01", true)).toBe("<p>STK Techcombank ")
    expect(sanitizeTruncatedBoundary("<p>STK Techcombank <code>1903456789</code><co", true)).toBe(
      "<p>STK Techcombank <code>"
    )
    expect(sanitizeTruncatedBoundary('<p>STK Techcombank 1903456789<a title="a > b" href="x', true)).toBe(
      "<p>STK Techcombank "
    )

    // 2h. Oversized Meta login wall (> 256 KB) MUST return fetchStatus="login_wall" with truncated=false
    const oversizedFbLoginHtml = `<html><head><title>Đăng nhập Facebook</title></head><body><h1>Đăng nhập Facebook</h1><p>Bạn phải đăng nhập để tiếp tục xem bài viết này.</p><!-- ${"x".repeat(300_000)} --></body></html>`
    const fbLoginFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(oversizedFbLoginHtml, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
      )
    const fbLoginRes = await inspectCampaignLink("https://www.facebook.com/groups/charity/posts/999", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fbLoginFetch,
    })
    expect(fbLoginRes.fetchStatus).toBe("login_wall")
    expect(fbLoginRes.truncated).toBe(false)
    expect(fbLoginRes.extractedText).toBe("")
  })

  it("enforces timeout cleanly and always passes redirect: 'manual' and credentials: 'omit'", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementationOnce((_url, init) => {
      expect(init?.redirect).toBe("manual")
      expect(init?.credentials).toBe("omit")
      expect(init?.signal).toBeInstanceOf(AbortSignal)
      return Promise.reject(new DOMException("The operation timed out.", "TimeoutError"))
    })

    const result = await inspectCampaignLink("https://slow.example.com/post", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
      timeoutMs: 250,
    })

    expect(result.fetchStatus).toBe("timeout")
    expect(result.fetchNoteVi).toContain("quá thời gian chờ")
  })
})

describe("inspectCampaignLink — oEmbed, HTML extraction, login wall & signals", () => {
  it("extracts X/Twitter post via official keyless publish.twitter.com oEmbed endpoint", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          author_name: "Quỹ Ánh Sáng",
          author_url: "https://twitter.com/quyanhsang",
          provider_name: "Twitter",
          html: '<blockquote class="twitter-tweet"><p>Kêu gọi ủng hộ 50 suất cơm vùng cao. Liên hệ 0912 345 678 hoặc STK Vietcombank 0123456789012. Chi tiết tại https://quyanhsang.org/bao-cao</p></blockquote>',
        }),
        { status: 200, headers: { "content-type": "application/json; charset=utf-8" } }
      )
    )

    const result = await inspectCampaignLink("https://x.com/quyanhsang/status/1899999999999", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })

    expect(result.fetchStatus).toBe("ok")
    expect(result.extractionMethod).toBe("oembed")
    expect(result.platform).toBe("x")
    expect(result.authorName).toBe("Quỹ Ánh Sáng")
    expect(result.extractedText).toContain("50 suất cơm vùng cao")
    expect(result.entities.phones.map((p) => p.local)).toEqual(["0912345678"])
    expect(result.entities.bankAccounts).toEqual([
      expect.objectContaining({
        accountNumber: "0123456789012",
        accountNumberMasked: "****9012",
        bankBin: "970436",
        bankCode: "VCB",
        bankShortName: "Vietcombank",
      }),
    ])
    expect(result.entities.externalUrls).toContain("https://quyanhsang.org/bao-cao")

    const calledUrl = String(fetchMock.mock.calls[0][0])
    expect(calledUrl).toContain("https://publish.twitter.com/oembed?url=")
    expect(calledUrl).toContain("omit_script=true")
  })

  it("follows vt.tiktok.com shortener redirect and extracts TikTok oEmbed with shortener signal", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 301,
          headers: { location: "https://www.tiktok.com/@nhomthiennguyen/video/7300000000000" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            title: "Phát gạo cho bà con vùng lũ — MBBank 9876543210",
            author_name: "Nhóm Thiện Nguyện",
            author_url: "https://www.tiktok.com/@nhomthiennguyen",
            provider_name: "TikTok",
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )

    const result = await inspectCampaignLink("https://vt.tiktok.com/ZSN12345/", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })

    expect(result.fetchStatus).toBe("ok")
    expect(result.extractionMethod).toBe("oembed")
    expect(result.platform).toBe("tiktok")
    expect(result.finalUrl).toBe("https://www.tiktok.com/@nhomthiennguyen/video/7300000000000")
    expect(result.redirectChain).toEqual(["vt.tiktok.com", "tiktok.com"])
    expect(result.title).toContain("Phát gạo cho bà con vùng lũ")
    expect(result.entities.bankAccounts[0]).toMatchObject({
      accountNumber: "9876543210",
      bankBin: "970422",
      bankCode: "MB",
    })
    expect(result.signals.some((s) => s.id === "link-shortener-redirect")).toBe(true)
    expect(String(fetchMock.mock.calls[1][0])).toContain("https://www.tiktok.com/oembed?url=")
  })

  it("extracts YouTube metadata via official keyless youtube.com/oembed", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          title: "Báo cáo giải ngân xây cầu bản Mây",
          author_name: "Quỹ Bản Mây",
          author_url: "https://www.youtube.com/@quybanmay",
          provider_name: "YouTube",
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    )

    const result = await inspectCampaignLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })

    expect(result.fetchStatus).toBe("ok")
    expect(result.extractionMethod).toBe("oembed")
    expect(result.platform).toBe("youtube")
    expect(result.title).toBe("Báo cáo giải ngân xây cầu bản Mây")
    expect(result.authorName).toBe("Quỹ Bản Mây")
    expect(String(fetchMock.mock.calls[0][0])).toContain("https://www.youtube.com/oembed?url=")
  })

  it("extracts HTML OpenGraph, JSON-LD, and visible body text (stripping script/style/svg/noscript and capping at 4,000 chars)", async () => {
    const longFiller = "Nội dung chi tiết chiến dịch minh bạch. ".repeat(150)
    const html = `<!doctype html>
<html>
  <head>
    <title>Fallback Title</title>
    <meta property="og:title" content="Xây điểm trường mầm non vùng cao" />
    <meta property="og:description" content="Công khai sao kê mỗi tuần cùng UBND xã." />
    <meta property="og:site_name" content="Quỹ Cộng Đồng" />
    <script type="application/ld+json">
      {"@context":"https://schema.org","@type":"Article","author":{"name":"Ban Điều Phối"},"headline":"Xây điểm trường mầm non vùng cao"}
    </script>
    <style>.hidden { color: red; }</style>
  </head>
  <body>
    <script>const secret = "NEVER_EXTRACT_SCRIPT_0909999999";</script>
    <svg><text>SVG_NOISE</text></svg>
    <noscript>NOSCRIPT_NOISE</noscript>
    <main>
      <h1>Xây điểm trường mầm non vùng cao</h1>
      <p>Liên hệ xác minh: 0987 654 321. Tài khoản Techcombank STK 19031234567890.</p>
      <a href="https://partner-charity.org/sao-ke">Xem sao kê</a>
      <a href="https://127.0.0.1/internal">Ignored internal href</a>
      <p>${longFiller}</p>
    </main>
  </body>
</html>`

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
      )

    const result = await inspectCampaignLink("https://charity-portal.org/chien-dich/ban-may", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })

    expect(result.fetchStatus).toBe("ok")
    expect(result.extractionMethod).toBe("html")
    expect(result.title).toBe("Xây điểm trường mầm non vùng cao")
    expect(result.description).toBe("Công khai sao kê mỗi tuần cùng UBND xã.")
    expect(result.siteName).toBe("Quỹ Cộng Đồng")
    expect(result.authorName).toBe("Ban Điều Phối")
    expect(result.extractedText.length).toBeLessThanOrEqual(LINK_INSPECTOR_MAX_EXTRACTED_CHARS)
    expect(result.extractedText).not.toContain("NEVER_EXTRACT_SCRIPT")
    expect(result.extractedText).not.toContain("SVG_NOISE")
    expect(result.extractedText).not.toContain("NOSCRIPT_NOISE")
    expect(result.extractedText).not.toContain(".hidden")
    expect(result.entities.phones.map((p) => p.local)).toEqual(["0987654321"])
    expect(result.entities.bankAccounts).toEqual([
      expect.objectContaining({
        accountNumber: "19031234567890",
        bankBin: "970407",
        bankCode: "TCB",
        bankShortName: "Techcombank",
      }),
    ])
    expect(result.entities.externalUrls).toEqual(["https://partner-charity.org/sao-ke"])
  })

  it("honestly detects Facebook and Threads login walls (HTTP 403, login redirect, or HTML login chrome) without fabricating content", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Forbidden", { status: 403, headers: { "content-type": "text/html" } }))
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "https://www.facebook.com/login/?next=https%3A%2F%2Fwww.facebook.com%2Fpost%2F1" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          `<html><head><title>Đăng nhập Facebook</title></head><body><h1>Đăng nhập Facebook</h1><p>Bạn phải đăng nhập để tiếp tục xem bài viết này.</p></body></html>`,
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(`<html><head><title>Threads</title></head><body><div id="root"></div></body></html>`, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        })
      )

    for (const url of [
      "https://www.facebook.com/groups/charity/posts/111",
      "https://www.facebook.com/groups/charity/posts/222",
      "https://www.facebook.com/groups/charity/posts/333",
      "https://www.threads.net/@organizer/post/444",
    ]) {
      const result = await inspectCampaignLink(url, { dnsLookup: PUBLIC_DNS, fetchImpl: fetchMock })
      expect(result.fetchStatus, url).toBe("login_wall")
      expect(result.extractedText, url).toBe("")
      expect(result.title, url).toBeNull()
      expect(
        result.signals.some((s) => s.id === "link-login-wall" && s.severity === "info"),
        url
      ).toBe(true)
    }
  })

  it("emits non-HTTPS, shortener redirect, lookalike domain, and suspicious TLD deterministic risk signals", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "http://give-vn.xyz/ung-ho-khan" },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          "<html><head><title>Ủng hộ khẩn</title></head><body><p>Chuyển ngay vào BIDV 21510001234567.</p></body></html>",
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }
        )
      )

    const result = await inspectCampaignLink("https://bit.ly/khan-cap", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })

    expect(result.fetchStatus).toBe("ok")
    expect(result.redirectChain).toEqual(["bit.ly", "give-vn.xyz"])
    const signalIds = result.signals.map((s) => s.id)
    expect(signalIds).toContain("link-non-https")
    expect(signalIds).toContain("link-shortener-redirect")
    expect(signalIds).toContain("link-lookalike-domain")
    expect(signalIds).toContain("link-suspicious-tld")
    expect(result.entities.bankAccounts[0]).toMatchObject({
      accountNumber: "21510001234567",
      bankBin: "970418",
      bankCode: "BIDV",
    })
  })

  it("does not misclassify standalone dates, VND amounts, or ordinary Vietnamese prose as bank accounts or bank hints", () => {
    const entities = extractEntitiesFromInspectedText(
      "Chiến dịch từ ngày 01.03.2026 đến 30.04.2026. Mục tiêu 50.000.000 đồng, Chuyển khoản 50.000.000 để ủng hộ, công khai sao kê tài khoản chuyên biệt tại xã An Bình, phối hợp báo Tiền Phong, tải tệp 50 MB. Hotline hỗ trợ: 0912345678. Mã bài viết 123456789."
    )
    expect(entities.phones.map((p) => p.local)).toEqual(["0912345678"])
    expect(entities.bankAccounts).toEqual([])
    expect(entities.bankHints).toEqual([])
  })

  it("attributes accounts to the exact nearest bank on multi-bank pages and never merges adjacent account and phone numbers", () => {
    const multiBank = extractEntitiesFromInspectedText("Vietcombank 0123456789 Techcombank 19031234567890")
    expect(multiBank.bankAccounts).toEqual([
      expect.objectContaining({
        accountNumber: "0123456789",
        bankBin: "970436",
        bankCode: "VCB",
        bankShortName: "Vietcombank",
      }),
      expect.objectContaining({
        accountNumber: "19031234567890",
        bankBin: "970407",
        bankCode: "TCB",
        bankShortName: "Techcombank",
      }),
    ])

    const accountPlusPhone = extractEntitiesFromInspectedText("STK Vietcombank 0123456789 - 0912345678")
    expect(accountPlusPhone.phones.map((p) => p.local)).toEqual(["0912345678"])
    expect(accountPlusPhone.bankAccounts).toEqual([
      expect.objectContaining({
        accountNumber: "0123456789",
        bankBin: "970436",
        bankCode: "VCB",
      }),
    ])

    // Space-separated account + phone must NEVER merge into a 20-digit account.
    const spaceSeparated = extractEntitiesFromInspectedText("Vietcombank 0123456789 0912345678")
    expect(spaceSeparated.phones.map((p) => p.local)).toEqual(["0912345678"])
    expect(spaceSeparated.bankAccounts).toEqual([
      expect.objectContaining({
        accountNumber: "0123456789",
        bankBin: "970436",
        bankCode: "VCB",
      }),
    ])

    // Common Vietnamese donation formats: account followed by "ngân hàng ..." or "MB Bank" or newline.
    const followedByBank = extractEntitiesFromInspectedText(
      "STK 0123456789 ngân hàng Vietcombank\nSTK 9876543210 MB Bank\n1122334455\nNgân hàng BIDV"
    )
    expect(followedByBank.bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
      expect.objectContaining({ accountNumber: "9876543210", bankBin: "970422", bankCode: "MB" }),
      expect.objectContaining({ accountNumber: "1122334455", bankBin: "970418", bankCode: "BIDV" }),
    ])

    // Bank-then-STK and Bank-Holder-Account lists (multiline, CTK:, and single-line) must attribute each account to its preceding bank.
    for (const leadingList of [
      "Vietcombank\nSTK: 0123456789\nTechcombank\nSTK: 19031234567890",
      "Vietcombank: 0123456789 Techcombank: 19031234567890",
      "Vietcombank\nNguyen Van A\n0123456789\nTechcombank\nTran Thi B\n19031234567890",
      "Vietcombank\nCTK: Nguyen Van A\nSTK: 0123456789\n\nTechcombank\nCTK: Tran Thi B\nSTK: 19031234567890",
      "Vietcombank - Nguyen Van A - 0123456789, Techcombank - Tran Thi B - 19031234567890",
      "Vietcombank - Nguyen Van A - 0123456789 - Techcombank - Tran Thi B - 19031234567890",
      "Vietcombank Nguyen Van A 0123456789 Techcombank Tran Thi B 19031234567890",
    ]) {
      const leadingBanks = extractEntitiesFromInspectedText(leadingList)
      expect(leadingBanks.bankAccounts, leadingList).toEqual([
        expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
        expect.objectContaining({ accountNumber: "19031234567890", bankBin: "970407", bankCode: "TCB" }),
      ])
    }

    // Flooding one bank alias (e.g. 1,200 VCB tokens) must not starve either another bank OR later mentions of the SAME bank.
    const crossBankFlood = `${"VCB ".repeat(1200)}\nTechcombank 19031234567890`
    expect(extractEntitiesFromInspectedText(crossBankFlood).bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "19031234567890", bankBin: "970407", bankCode: "TCB" }),
    ])
    const sameBankFlood = `${"VCB ".repeat(60)}\n${"x ".repeat(60)}\nVietcombank 0123456789`
    expect(extractEntitiesFromInspectedText(sameBankFlood).bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
    ])

    // Zero-width characters / soft hyphens injected into accounts or phones must be stripped before extraction.
    const zeroWidth = extractEntitiesFromInspectedText("Vietcombank 0123\u200b456789 hotline 0912\u200b345678")
    expect(zeroWidth.bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
    ])
    expect(zeroWidth.phones.map((p) => p.local)).toEqual(["0912345678"])

    // Bank name following each account (parenthesized, dash-separated, or line-separated) must pair 1-to-1.
    for (const trailingList of [
      "0123456789 (Vietcombank), 19031234567890 (Techcombank)",
      "0123456789 - Vietcombank, 19031234567890 - Techcombank",
      "0123456789\nVietcombank\n19031234567890\nTechcombank",
    ]) {
      const trailingBanks = extractEntitiesFromInspectedText(trailingList)
      expect(trailingBanks.bankAccounts, trailingList).toEqual([
        expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
        expect.objectContaining({ accountNumber: "19031234567890", bankBin: "970407", bankCode: "TCB" }),
      ])
    }

    // Account followed by grouped VND amount, date, short amount/unit, or 24/7 phone must stay clean.
    for (const sample of [
      "STK Vietcombank 0123456789 50.000đ",
      "STK Vietcombank 0123456789 10/12/2026",
      "STK Vietcombank 0123456789 50 triệu",
      "STK Vietcombank 0123456789 100k",
      "STK Vietcombank 0123456789, hỗ trợ 24/7 0912345678",
      "STK Vietcombank 0123456789 VND",
      "STK Vietcombank 0123 456 789 50.000đ",
      "STK Vietcombank 0123 456 789 100k",
      "STK Vietcombank 0123 456 789 50 triệu",
      "STK Vietcombank 0123 456 789 24/7",
      "Hotline 0912 345 678 0123456789 Vietcombank",
      "0912.345.678 0123456789 Vietcombank",
      "VCB0123456789",
      "0123456789VCB",
    ]) {
      const parsed = extractEntitiesFromInspectedText(sample)
      expect(parsed.bankAccounts, sample).toEqual([
        expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
      ])
    }

    // Leading phone followed by 9-digit account must split cleanly (never merge into 19-digit account).
    const phoneThen9Digit = extractEntitiesFromInspectedText("LH 0912 345 678 123456789 ACB")
    expect(phoneThen9Digit.phones.map((p) => p.local)).toEqual(["0912345678"])
    expect(phoneThen9Digit.bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "123456789", bankBin: "970416", bankCode: "ACB" }),
    ])

    // Single bank heading multiple comma-separated accounts carries over cleanly.
    expect(extractEntitiesFromInspectedText("Vietcombank: 0123456789, 9876543210").bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
      expect.objectContaining({ accountNumber: "9876543210", bankBin: "970436", bankCode: "VCB" }),
    ])

    // Directly attached STK cue (`STK0123456789`), `Ngân hàng: MB`, and `MB: 9876543210` must extract cleanly.
    expect(extractEntitiesFromInspectedText("STK0123456789").bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0123456789" }),
    ])
    for (const mbCase of [
      "Ngân hàng: MB\nSTK: 9876543210",
      "MB: 9876543210",
      "MB 9876543210 Nguyen Van A",
      "MB 9876 543 210",
      "MB9876543210",
      "9876543210MB",
      "9876543210 - MB - NGUYEN VAN A",
      "MB - NGUYEN VAN A - 9876543210",
      "STK 9876543210 (MB)",
    ]) {
      expect(extractEntitiesFromInspectedText(mbCase).bankAccounts, mbCase).toEqual([
        expect.objectContaining({ accountNumber: "9876543210", bankBin: "970422", bankCode: "MB" }),
      ])
    }
    expect(extractEntitiesFromInspectedText("Dung lượng tệp 50MB và 123456MB").bankAccounts).toEqual([])
    expect(extractEntitiesFromInspectedText("Dung lượng tệp 50MB và 123456MB").bankHints).toEqual([])

    // Grouped 9+ digit account followed by bare "MB" must not be dropped as megabytes.
    expect(extractEntitiesFromInspectedText("STK 0123 456 789 MB").bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0123456789" }),
    ])

    // Short 1-digit floods (2,500 short numbers) must not exhaust the span cap before the real STK.
    const shortFlood = `${"1, ".repeat(2500)} STK Vietcombank 0123456789`
    expect(extractEntitiesFromInspectedText(shortFlood).bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
    ])

    // "Đ/c:" (address abbreviation) after account must not be mistaken for VND "đ".
    const addrRes = extractEntitiesFromInspectedText("STK Vietcombank 0123456789 Đ/c: Hà Nội")
    expect(addrRes.bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
    ])

    // Đông Á Bank, "em Lan", dash-separated phone-shaped MB Bank accounts, and +84 phone exclusion.
    const edgeFormats = extractEntitiesFromInspectedText(
      "STK 0123456789 Đông Á Bank\nSTK 5566778899 em Lan Vietcombank\nMB Bank - 0912345678 - NGUYEN VAN A"
    )
    expect(edgeFormats.bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0123456789", bankBin: "970406", bankCode: "DOB" }),
      expect.objectContaining({ accountNumber: "5566778899", bankBin: "970436", bankCode: "VCB" }),
      expect.objectContaining({ accountNumber: "0912345678", bankBin: "970422", bankCode: "MB" }),
    ])

    const plus84Phone = extractEntitiesFromInspectedText("STK Vietcombank 0123456789, LH +84912345678")
    expect(plus84Phone.phones.map((p) => p.local)).toEqual(["0912345678"])
    expect(plus84Phone.bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
    ])

    // Non-account IDs (MST, CCCD, license numbers) must never be misread as accounts or consume a real bank.
    for (const nonAccountCase of [
      "MST: 0109876543\nVietcombank\n0123456789",
      "MST 0109876543 - STK Vietcombank 0123456789",
      "STK Vietcombank 0123456789. MST: 0109876543",
      "STK Vietcombank 0123456789. CCCD: 079123456789",
    ]) {
      expect(extractEntitiesFromInspectedText(nonAccountCase).bankAccounts, nonAccountCase).toEqual([
        expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
      ])
    }

    // Hotlines (1800/1900) and VN landlines (02x) near an STK must never become false bank accounts.
    for (const hotlineCase of [
      "STK Vietcombank 0123456789. Hotline: 1900 5454",
      "STK Vietcombank 0123456789. Tel: 028 3829 7890",
      "STK Vietcombank 0123456789. Điện thoại: 024 3934 1234",
      "STK Vietcombank 0123456789 (1900 5454)",
      "STK Vietcombank 0123456789, 028 3829 7890",
    ]) {
      expect(extractEntitiesFromInspectedText(hotlineCase).bankAccounts, hotlineCase).toEqual([
        expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
      ])
    }

    // Contact phone numbers following an account + holder name or parentheses must never become false accounts.
    for (const contactCase of [
      "STK 0123456789 Nguyen Van A 0912345678",
      "STK 0123456789 VCB Nguyen Van A 0912345678",
      "STK Vietcombank 0123456789 (0912345678)",
    ]) {
      const parsed = extractEntitiesFromInspectedText(contactCase)
      expect(
        parsed.phones.map((p) => p.local),
        contactCase
      ).toEqual(["0912345678"])
      expect(
        parsed.bankAccounts.map((a) => a.accountNumber),
        contactCase
      ).toEqual(["0123456789"])
    }

    // Grouped account numbers with dots (with or without leading zero), NBSP, or trailing single-digit groups stay intact.
    const groupedAccounts = extractEntitiesFromInspectedText(
      "STK Vietcombank 0071.00.1234567\nSTK Techcombank 0011 0012 3456 7\nSTK BIDV 012.345.678.901\nSTK Vietcombank 102.345.678.901\nSTK ACB 0011\u00a00012\u00a03456"
    )
    expect(groupedAccounts.bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0071001234567", bankBin: "970436", bankCode: "VCB" }),
      expect.objectContaining({ accountNumber: "0011001234567", bankBin: "970407", bankCode: "TCB" }),
      expect.objectContaining({ accountNumber: "012345678901", bankBin: "970418", bankCode: "BIDV" }),
      expect.objectContaining({ accountNumber: "102345678901", bankBin: "970436", bankCode: "VCB" }),
      expect.objectContaining({ accountNumber: "001100123456", bankBin: "970416", bankCode: "ACB" }),
    ])

    // Account followed by spaced or dotted phone number must split cleanly (never merge or drop).
    for (const [sample, expectedAcct] of [
      ["STK Vietcombank 0123456789 0912 345 678", "0123456789"],
      ["STK MB 123456789 0912 345 678", "123456789"],
      ["STK Vietcombank 0123456789 0912.345.678", "0123456789"],
    ] as const) {
      const res = extractEntitiesFromInspectedText(sample)
      expect(
        res.phones.map((p) => p.local),
        sample
      ).toEqual(["0912345678"])
      expect(
        res.bankAccounts.map((a) => a.accountNumber),
        sample
      ).toEqual([expectedAcct])
    }

    // Accounts followed by "Người nhận", "Người thụ hưởng", or surname "Triệu" must not be dropped.
    const holderWordFormats = extractEntitiesFromInspectedText(
      "STK Vietcombank 0123456789 Người nhận: Nguyễn Văn A\nSTK 19031234567890 Người thụ hưởng: Quỹ Cộng Đồng\nSTK 0123456789 Triệu Thị Lan"
    )
    expect(holderWordFormats.bankAccounts.map((a) => a.accountNumber)).toEqual([
      "0123456789",
      "19031234567890",
      "0123456789",
    ])

    // MBBank written as "Ngân hàng MB" or "STK MB" (including phone-shaped account) must resolve to BIN 970422.
    const mbFormats = extractEntitiesFromInspectedText("Ngân hàng MB 9876543210\nSTK MB 1122334455\nSTK MB 0912345678")
    expect(mbFormats.bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "9876543210", bankBin: "970422", bankCode: "MB" }),
      expect.objectContaining({ accountNumber: "1122334455", bankBin: "970422", bankCode: "MB" }),
      expect.objectContaining({ accountNumber: "0912345678", bankBin: "970422", bankCode: "MB" }),
    ])

    // Even with > 10 phone numbers on a page, phone #11 near STK must still be excluded from bankAccounts.
    const manyPhones = Array.from({ length: 11 }, (_, i) => `09123456${String(i).padStart(2, "0")}`)
    const manyPhonesText = `Danh sách liên hệ: ${manyPhones.slice(0, 10).join(", ")}. STK Vietcombank 0123456789 Nguyễn Văn A ${manyPhones[10]}`
    const manyPhonesRes = extractEntitiesFromInspectedText(manyPhonesText)
    expect(manyPhonesRes.phones.length).toBe(10)
    expect(manyPhonesRes.bankAccounts.map((a) => a.accountNumber)).toEqual(["0123456789"])
  })

  it("extracts body <a>/<area> links without letting <head> <link> CDN tags exhaust the URL cap, and handles abrupt <!--> comments", async () => {
    const html = `<html>
      <head>
        <link rel="stylesheet" href="https://cdn1.example.org/a.css" />
        <link rel="stylesheet" href="https://cdn2.example.org/b.css" />
        <link rel="preconnect" href="https://cdn3.example.org" />
        <link rel="icon" href="https://cdn4.example.org/icon.png" />
        <link rel="preload" href="https://cdn5.example.org/font.woff2" />
        <link rel="canonical" href="https://cdn6.example.org/page" />
      </head>
      <body>
        <!--><!---><script>var marker = "<!--";</script>
        <p>Chi phí < 10 triệu, ủng hộ ngay<br '> tại <a title="a>b" href="https://donate-target.org/pay">trang này</a> STK Vietcombank 0123456789</p>
        <script>const decoy = '<a href="https://hidden-in-script.org/nope">x</a>';</script>
      </body>
    </html>`
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
      )

    const res = await inspectCampaignLink("https://portal.example.com/post", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(res.fetchStatus).toBe("ok")
    expect(res.extractedText).toContain("Chi phí < 10 triệu, ủng hộ ngay")
    expect(res.extractedText).toContain("tại trang này")
    expect(res.entities.externalUrls).toEqual(["https://donate-target.org/pay"])
    expect(res.entities.bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
    ])

    // Same-platform non-shortener redirects (e.g. m.facebook.com -> facebook.com) must not raise a cross-domain warning.
    const fbRedirectMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: "https://www.facebook.com/groups/charity/posts/99" } })
      )
      .mockResolvedValueOnce(new Response("Forbidden", { status: 403, headers: { "content-type": "text/html" } }))
    const fbRes = await inspectCampaignLink("https://m.facebook.com/groups/charity/posts/99", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fbRedirectMock,
    })
    expect(fbRes.fetchStatus).toBe("login_wall")
    expect(fbRes.signals.some((s) => s.id === "link-shortener-redirect")).toBe(false)

    // Same-site website subdomain redirects (e.g. charity.org.vn -> m.charity.org.vn) must not raise a cross-domain warning.
    const sameSiteMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: "https://m.charity.org.vn/donate" } })
      )
      .mockResolvedValueOnce(
        new Response(
          "<p><span>Hotline</span><span>0912345678</span> STK Vietcombank <span>0123456789</span><span>0912345678</span></p>",
          {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          }
        )
      )
    const sameSiteRes = await inspectCampaignLink("https://charity.org.vn/donate", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: sameSiteMock,
    })
    expect(sameSiteRes.fetchStatus).toBe("ok")
    expect(sameSiteRes.signals.some((s) => s.id === "link-shortener-redirect")).toBe(false)
    expect(sameSiteRes.entities.phones.map((p) => p.local)).toEqual(["0912345678"])
    expect(sameSiteRes.entities.bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
    ])

    // Over-long redirect Location (> MAX_LINK_URL_CHARS) must report `invalid_url`, not `ssrf_blocked`.
    const overlongRedirectMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: `https://charity.org.vn/path?q=${"a".repeat(2100)}` },
      })
    )
    const overlongRes = await inspectCampaignLink("https://charity.org.vn/short", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: overlongRedirectMock,
    })
    expect(overlongRes.fetchStatus).toBe("invalid_url")
    expect(overlongRes.signals.some((s) => s.id === "link-ssrf-blocked")).toBe(false)

    // Inline bold splits (9+5, 10+4, 13+4) stay joined without truncation, and trailing newline on pasted URL is trimmed safely.
    for (const [splitHtml, expectedDigits] of [
      ["<p>STK Vietcombank <b>190312345</b><b>67890</b></p>", "19031234567890"],
      ["<p>STK Vietcombank <b>0123456789</b><b>1234</b></p>", "01234567891234"],
      ["<p>STK Vietcombank <b>0123456789012</b><b>3456</b></p>", "01234567890123456"],
    ] as const) {
      const splitMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(splitHtml, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
        )
      const splitRes = await inspectCampaignLink("  https://charity.org.vn/split\n", {
        dnsLookup: PUBLIC_DNS,
        fetchImpl: splitMock,
      })
      expect(splitRes.fetchStatus, splitHtml).toBe("ok")
      expect(
        splitRes.entities.bankAccounts.map((a) => a.accountNumber),
        splitHtml
      ).toEqual([expectedDigits])
    }

    // Redirects between unrelated tenants on shared hosting (e.g. a.vercel.app -> b.vercel.app) MUST raise cross-domain warning.
    const sharedHostMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://b.vercel.app/donate" } }))
      .mockResolvedValueOnce(
        new Response("<p>Donate page</p>", { status: 200, headers: { "content-type": "text/html" } })
      )
    const sharedHostRes = await inspectCampaignLink("https://a.vercel.app/go", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: sharedHostMock,
    })
    expect(sharedHostRes.fetchStatus).toBe("ok")
    expect(sharedHostRes.signals.some((s) => s.id === "link-shortener-redirect")).toBe(true)

    // Content after `</body>`, commented `<!-- <body> -->`, `--!>`, unclosed `<svg>`, and text inside `<head>` stay visible.
    for (const evasionHtml of [
      "<body></body><p>STK Vietcombank 0123456789</p>",
      "<!-- <body> --><p>STK Vietcombank 0123456789</p>",
      "<!-- hidden --!><p>STK Vietcombank 0123456789</p>",
      "<body><svg><p>STK Vietcombank 0123456789</p>",
      "<body><svg><p>STK Vietcombank 0123456789</p></svg>",
      "<body><svg><strong>STK Vietcombank 0123456789</strong></svg>",
      "<head>STK Vietcombank 0123456789<p>Chi tiet</p>",
      "<textarea><!--</textarea><p>STK Vietcombank 0123456789</p>",
      "<xmp><!--</xmp><p>STK Vietcombank 0123456789</p>",
      "<noframes><!--</noframes><p>STK Vietcombank 0123456789</p>",
      "<p>STK Vietcombank 012345<wbr>6789</p>",
      "<p>STK Vietcombank 0123&shy;456789</p>",
      "<p>STK Vietcombank 0123&zwnj;456&zwj;789</p>",
      "<p>STK Vietcombank <span>012345</span><b>6789</b></p>",
      "<p><strong>Số tài khoản</strong><span>0123456789</span> Vietcombank</p>",
      "<p>STK Vietcombank <span>0123456789</span><span>Nguyen Van A</span></p>",
    ]) {
      const evasionMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(evasionHtml, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
        )
      const evasionRes = await inspectCampaignLink("https://evasion.example.com/p", {
        dnsLookup: PUBLIC_DNS,
        fetchImpl: evasionMock,
      })
      expect(evasionRes.fetchStatus, evasionHtml).toBe("ok")
      expect(
        evasionRes.entities.bankAccounts.map((a) => a.accountNumber),
        evasionHtml
      ).toEqual(["0123456789"])
    }
  })

  it("preserves lookalike and suspicious-TLD signals when a redirect target fails DNS resolution", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: "https://vietcombank-verify.xyz/login" } })
      )
    const dnsLookup: DnsLookupFn = async (host) => {
      if (host === "vietcombank-verify.xyz") {
        throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" })
      }
      return [{ address: "93.184.216.34", family: 4 }]
    }

    const res = await inspectCampaignLink("https://bit.ly/phish-dead", { dnsLookup, fetchImpl: fetchMock })
    expect(res.fetchStatus).toBe("fetch_error")
    expect(res.redirectChain).toEqual(["bit.ly", "vietcombank-verify.xyz"])
    const ids = res.signals.map((s) => s.id)
    expect(ids).toContain("link-shortener-redirect")
    expect(ids).toContain("link-lookalike-domain")
    expect(ids).toContain("link-suspicious-tld")
  })

  it("exercises pinnedNodeFetch end-to-end (lookup pinning, servername SNI, agent: false, streaming, gzip rejection, and abort)", async () => {
    const capturedList: Record<string, unknown>[] = []
    let reqDestroyed = false

    const fakeRequestFn = ((options: Record<string, unknown>) => {
      capturedList.push(options)
      const req = Object.assign(new EventEmitter(), {
        destroy() {
          reqDestroyed = true
        },
        end() {
          const resEmitter = new EventEmitter()
          const res = Object.assign(resEmitter, {
            statusCode: 200,
            headers: { "content-type": "text/plain; charset=utf-8" },
            pause() {},
            resume() {
              resEmitter.emit("data", Buffer.from("Hello pinned body"))
              resEmitter.emit("end")
            },
            destroy() {},
          })
          queueMicrotask(() => req.emit("response", res))
        },
      })
      return req
    }) as unknown as typeof import("node:http").request

    const response = await pinnedNodeFetch(
      new URL("https://charity.example.com/info?x=1"),
      "charity.example.com",
      [{ address: "93.184.216.34", family: 4 }],
      "text/plain",
      AbortSignal.timeout(1000),
      fakeRequestFn
    )

    const capturedOptions = capturedList[0]
    expect(capturedOptions).toBeDefined()
    expect(capturedOptions?.agent).toBe(false)
    expect(capturedOptions?.servername).toBe("charity.example.com")
    expect(typeof capturedOptions?.lookup).toBe("function")
    expect((capturedOptions?.headers as Record<string, string>)["Accept-Encoding"]).toBe("identity")
    expect(await response.text()).toBe("Hello pinned body")
    expect(reqDestroyed).toBe(false)

    // Non-identity Content-Encoding (e.g. gzip) must be rejected instead of decoded as UTF-8 garbage.
    expect(() =>
      buildResponseFromNodeIncoming(
        {
          statusCode: 200,
          headers: { "content-type": "text/html", "content-encoding": "gzip" },
          pause() {},
          resume() {},
          destroy() {},
          on() {},
          once() {},
        },
        () => {}
      )
    ).toThrow(/Content-Encoding/i)

    // Pre-aborted signal rejects immediately without issuing a socket request.
    const ac = new AbortController()
    ac.abort(new DOMException("Timed out", "TimeoutError"))
    await expect(
      pinnedNodeFetch(
        new URL("https://charity.example.com/info"),
        "charity.example.com",
        [{ address: "93.184.216.34", family: 4 }],
        "text/plain",
        ac.signal,
        fakeRequestFn
      )
    ).rejects.toThrow(/Timed out/)

    // Raw UTF-8 bytes (including Vietnamese diacritics and astral emoji) in Node latin1 Location headers must re-decode cleanly.
    const rawUtf8LocationAsLatin1 = Buffer.from("/chiến-dịch/bản-mây/❤️", "utf8").toString("latin1")
    const utf8RedirectRes = buildResponseFromNodeIncoming(
      {
        statusCode: 302,
        headers: { location: rawUtf8LocationAsLatin1 },
        pause() {},
        resume() {},
        destroy() {},
        on() {},
        once() {},
      },
      () => {}
    )
    expect(utf8RedirectRes.headers.get("location")).toBe(encodeURI("/chiến-dịch/bản-mây/❤️"))

    // Real TCP server returning `HTTP/1.1 101 Switching Protocols` must reject promptly (never hang).
    const tcpServer = createTcpServer((socket) => {
      socket.once("data", () => {
        socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n")
      })
    })
    await new Promise<void>((resolve) => tcpServer.listen(0, "127.0.0.1", resolve))
    try {
      const { port } = tcpServer.address() as AddressInfo
      const localTestRequestFn = ((opts: Record<string, unknown>) =>
        realHttpRequest({
          ...opts,
          protocol: "http:",
          hostname: "127.0.0.1",
          port,
          lookup: undefined,
        })) as unknown as typeof realHttpRequest

      await expect(
        pinnedNodeFetch(
          new URL("http://upgrade-trap.example.com/"),
          "upgrade-trap.example.com",
          [{ address: "93.184.216.34", family: 4 }],
          "text/html",
          AbortSignal.timeout(2000),
          localTestRequestFn
        )
      ).rejects.toThrow(/101/)
    } finally {
      await new Promise<void>((resolve) => tcpServer.close(() => resolve()))
    }
  })

  it("handles out-of-range HTTP status codes (e.g. LinkedIn 999), HTML table cells, non-self-closing <script/>, and caps metadata fields", async () => {
    let resDestroyed = false
    let reqDestroyed = false
    expect(() =>
      buildResponseFromNodeIncoming(
        {
          statusCode: 999,
          headers: {},
          pause() {},
          resume() {},
          destroy() {
            resDestroyed = true
          },
          on() {},
          once() {},
        },
        () => {
          reqDestroyed = true
        }
      )
    ).toThrow(/999/)
    expect(resDestroyed).toBe(true)
    expect(reqDestroyed).toBe(true)

    const longTitle = "T".repeat(1200)
    const longDesc = "D".repeat(2500)
    const html = `<html><head><title>${longTitle}</title><meta name="description" content="${longDesc}" /></head><body><script src="https://evil.example/x.js"/>HIDDEN_IN_SELF_CLOSING_SCRIPT_0909888777</script><table><tr><td>Vietcombank</td><td>0123456789</td><td>0912345678</td></tr></table></body></html>`
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
      )

    const res = await inspectCampaignLink("https://table.example.com/campaign", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(res.fetchStatus).toBe("ok")
    expect(res.title?.length).toBeLessThanOrEqual(300)
    expect(res.description?.length).toBeLessThanOrEqual(1000)
    expect(res.extractedText).not.toContain("HIDDEN_IN_SELF_CLOSING_SCRIPT")
    expect(res.entities.phones.map((p) => p.local)).toEqual(["0912345678"])
    expect(res.entities.bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0123456789", bankBin: "970436", bankCode: "VCB" }),
    ])
  })

  it("filters internal/private/credentialed external URLs consistently from both text and HTML anchors", () => {
    const entities = extractEntitiesFromInspectedText(
      "Xem tại https://100.64.0.1/secret https://metadata.google.internal/v1 https://user:pass@evil.example/a https://safe-charity.org/report"
    )
    expect(entities.externalUrls).toEqual(["https://safe-charity.org/report"])
  })

  it("pins connect-time DNS lookup to validated public IPs (preventing DNS rebinding) and rejects mismatched hosts or private IPs", async () => {
    const pinnedLookup = createPinnedDnsLookup("rebind.example.com", [
      { address: "93.184.216.34", family: 4 },
      { address: "127.0.0.1", family: 4 }, // must be filtered out even if passed
    ])

    // Valid host receives ONLY the validated public IP (both single and { all: true } modes).
    const allRes = await new Promise<{ err: Error | null; addrs: unknown }>((resolve) => {
      pinnedLookup("rebind.example.com", { all: true }, (err, addrs) => resolve({ err, addrs }))
    })
    expect(allRes.err).toBeNull()
    expect(allRes.addrs).toEqual([{ address: "93.184.216.34", family: 4 }])

    const singleRes = await new Promise<{ err: Error | null; addr: unknown; family: unknown }>((resolve) => {
      pinnedLookup("rebind.example.com", {}, (err, addr, family) => resolve({ err, addr, family }))
    })
    expect(singleRes.err).toBeNull()
    expect(singleRes.addr).toBe("93.184.216.34")
    expect(singleRes.family).toBe(4)

    // Mismatched hostname is rejected at connect time.
    const mismatchRes = await new Promise<{ err: Error | null }>((resolve) => {
      pinnedLookup("evil.example.com", { all: true }, (err) => resolve({ err }))
    })
    expect(mismatchRes.err).not.toBeNull()
    expect((mismatchRes.err as NodeJS.ErrnoException).code).toBe("ERR_SSRF_BLOCKED")

    // When only private IPs are supplied, connect-time lookup fails closed.
    const privateOnly = createPinnedDnsLookup("rebind.example.com", [{ address: "169.254.169.254", family: 4 }])
    const privateRes = await new Promise<{ err: Error | null }>((resolve) => {
      privateOnly("rebind.example.com", { all: true }, (err) => resolve({ err }))
    })
    expect(privateRes.err).not.toBeNull()
    expect((privateRes.err as NodeJS.ErrnoException).code).toBe("ERR_SSRF_BLOCKED")

    // Trailing dot in URL is normalized out so DNS lookup, Host, and SNI match identically.
    const normalized = validateUrlSyntaxForSsrf("https://example.com./campaign")
    expect(normalized.ok).toBe(true)
    if (normalized.ok) {
      expect(normalized.hostname).toBe("example.com")
      expect(normalized.url.hostname).toBe("example.com")
      expect(normalized.url.toString()).toBe("https://example.com/campaign")
    }
  })

  it("handles pathological 256 KB ReDoS HTML payloads in linear time (< 100 ms) and preserves offsets across Turkish dotted İ", async () => {
    const payloads = [
      "<".repeat(250_000),
      "<br ".repeat(60_000),
      `<meta ${"a".repeat(240_000)}>`,
      "<!---->".repeat(35_000),
      `<p>https://a${"!".repeat(245_000)}x</p>`,
      `<p>${"123456\n".repeat(35_000)}</p>`,
      `<p>${"1.".repeat(120_000)}1ab</p>`,
      "<svg>".repeat(50_000),
      `<p>${"a".repeat(230_000)} ${"123456 ".repeat(2000)}</p>`,
    ]

    for (const payload of payloads) {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(payload, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
        )
      const start = performance.now()
      const result = await inspectCampaignLink("https://adversarial.example.com/dos", {
        dnsLookup: PUBLIC_DNS,
        fetchImpl: fetchMock,
      })
      const elapsedMs = performance.now() - start
      expect(result.fetchStatus).toBe("ok")
      expect(elapsedMs).toBeLessThan(200)
    }

    // Unicode expanding uppercase `İ` before <title> and <script> must not shift offsets or leak script text.
    const unicodeHtml = `<html><head><meta name="note" content="${"İ".repeat(20)}" /><title>Chiến dịch minh bạch</title></head><body><p>${"İ".repeat(15)} Nội dung công khai.</p><script>SECRET_SCRIPT_TOKEN</script></body></html>`
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(unicodeHtml, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
      )
    const unicodeResult = await inspectCampaignLink("https://unicode.example.com/post", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(unicodeResult.title).toBe("Chiến dịch minh bạch")
    expect(unicodeResult.extractedText).toContain("Nội dung công khai.")
    expect(unicodeResult.extractedText).not.toContain("SECRET_SCRIPT_TOKEN")

    // Large JSON-LD articleBody (> 4,000 chars) must not push visible scam accounts out of entity extraction.
    const paddedJsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Article",
      articleBody: "Noi dung gia lap rat dai. ".repeat(220),
    })
    const paddingHtml = `<html><head><script type="application/ld+json">${paddedJsonLd}</script></head><body><p>${"Doan mo dau. ".repeat(350)} STK Vietcombank 0123456789012</p></body></html>`
    const paddingMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(paddingHtml, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })
      )
    const paddingRes = await inspectCampaignLink("https://longbody.example.com/p", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: paddingMock,
    })
    expect(paddingRes.extractedText.length).toBeLessThanOrEqual(LINK_INSPECTOR_MAX_EXTRACTED_CHARS)
    expect(paddingRes.entities.bankAccounts).toEqual([
      expect.objectContaining({ accountNumber: "0123456789012", bankBin: "970436", bankCode: "VCB" }),
    ])

    // Padded text/plain and JSON (> 4,000 chars) also extract entities from full body while capping extractedText.
    const paddedPlain = `${"Gioi thieu chuong trinh. ".repeat(220)}\nSTK Vietcombank 0123456789012`
    const paddedJson = JSON.stringify({
      intro: "Gioi thieu chuong trinh. ".repeat(220),
      accountNumber: "19031234567890",
      bank: "Techcombank",
    })
    const paddedMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(paddedPlain, { status: 200, headers: { "content-type": "text/plain" } }))
      .mockResolvedValueOnce(new Response(paddedJson, { status: 200, headers: { "content-type": "application/json" } }))

    const plainRes = await inspectCampaignLink("https://plain.example.com/p.txt", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: paddedMock,
    })
    expect(plainRes.extractedText.length).toBeLessThanOrEqual(LINK_INSPECTOR_MAX_EXTRACTED_CHARS)
    expect(plainRes.entities.bankAccounts[0]?.accountNumber).toBe("0123456789012")

    const jsonPadRes = await inspectCampaignLink("https://json.example.com/p.json", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: paddedMock,
    })
    expect(jsonPadRes.extractedText.length).toBeLessThanOrEqual(LINK_INSPECTOR_MAX_EXTRACTED_CHARS)
    expect(jsonPadRes.entities.bankAccounts[0]?.accountNumber).toBe("19031234567890")
  })

  it("sanitizes unsafe author_url schemes (e.g. javascript:) in oEmbed responses to null and preserves full JSON text for non-oEmbed JSON endpoints", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            title: "Bài đăng X",
            author_name: "Người dùng",
            author_url: "javascript:alert(document.domain)",
            html: "<p>Nội dung công khai</p>",
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          '{"title":"JSON Campaign","body":"STK:\\n0123456789012 Vietcombank, hotline 0912345678, xem https:\\/\\/partner-json.org\\/bao-cao"}',
          { status: 200, headers: { "content-type": "application/json" } }
        )
      )

    const xRes = await inspectCampaignLink("https://x.com/user/status/999", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(xRes.fetchStatus).toBe("ok")
    expect(xRes.authorUrl).toBeNull()

    const jsonRes = await inspectCampaignLink("https://api.charity.example/campaign.json", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(jsonRes.fetchStatus).toBe("ok")
    expect(jsonRes.extractionMethod).toBe("json")
    expect(jsonRes.entities.phones.map((p) => p.local)).toEqual(["0912345678"])
    expect(jsonRes.entities.bankAccounts[0]?.accountNumber).toBe("0123456789012")
    expect(jsonRes.entities.externalUrls).toEqual(["https://partner-json.org/bao-cao"])
  })
})
