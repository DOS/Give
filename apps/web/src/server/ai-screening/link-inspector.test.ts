import { describe, expect, it, vi } from "vitest"

import {
  extractEntitiesFromInspectedText,
  inspectCampaignLink,
  isPublicIpAddress,
  isPublicIpv4,
  isPublicIpv6,
  LINK_INSPECTOR_MAX_BYTES,
  LINK_INSPECTOR_MAX_EXTRACTED_CHARS,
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

  it("cancels the body reader immediately when streaming response exceeds 256 KB", async () => {
    const chunk = new Uint8Array(64 * 1024).fill(65) // 64 KB
    const stream = createStreamResponse(
      [chunk, chunk, chunk, chunk, chunk, chunk], // 384 KB total
      { "content-type": "text/html; charset=utf-8" }
    )
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(stream.response)

    const result = await inspectCampaignLink("https://example.com/huge-page", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })

    expect(result.fetchStatus).toBe("body_too_large")
    expect(stream.wasCancelled()).toBe(true)
    // Stopped at chunk 5 (exceeding 256 KB) instead of draining chunk 6.
    expect(stream.chunksRead()).toBeLessThanOrEqual(5)
    expect(LINK_INSPECTOR_MAX_BYTES).toBe(256 * 1024)
  })

  it("rejects oversized Content-Length before reading and rejects disallowed Content-Type", async () => {
    const oversizedStream = createStreamResponse([new Uint8Array(10)], {
      "content-type": "text/html",
      "content-length": String(LINK_INSPECTOR_MAX_BYTES + 1),
    })
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(oversizedStream.response)
    const tooLarge = await inspectCampaignLink("https://example.com/large", {
      dnsLookup: PUBLIC_DNS,
      fetchImpl: fetchMock,
    })
    expect(tooLarge.fetchStatus).toBe("body_too_large")
    expect(oversizedStream.wasCancelled()).toBe(true)
    expect(oversizedStream.chunksRead()).toBe(0)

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

  it("does not misclassify standalone dates or phone numbers as bank accounts unless paired with STK/bank cue", () => {
    const entities = extractEntitiesFromInspectedText(
      "Chiến dịch từ ngày 01.03.2026 đến 30.04.2026. Hotline hỗ trợ: 0912345678. Mã bài viết 123456789."
    )
    expect(entities.phones.map((p) => p.local)).toEqual(["0912345678"])
    expect(entities.bankAccounts).toEqual([])
  })
})
