import { describe, expect, it, vi } from "vitest"

import {
  buildKiemTraBookmarkletCode,
  buildKiemTraEmbedPath,
  buildKiemTraEmbedUrl,
  buildKiemTraIframeSnippet,
  escapeHtmlAttr,
  KIEM_TRA_CANONICAL_ORIGIN,
  KIEM_TRA_EMBED_HEIGHT_COMPACT,
  KIEM_TRA_EMBED_HEIGHT_DEFAULT,
  parseKiemTraEmbedOptions,
} from "./embed-snippet"

describe("embed-snippet (Give v103E Community Mod Toolkit, DOS/Give#1415)", () => {
  describe("parseKiemTraEmbedOptions", () => {
    it("defaults to light theme and non-compact mode", () => {
      expect(parseKiemTraEmbedOptions()).toEqual({ theme: "light", compact: false })
      expect(parseKiemTraEmbedOptions({})).toEqual({ theme: "light", compact: false })
    })

    it("parses allowlisted theme=dark and compact=1 parameters", () => {
      expect(parseKiemTraEmbedOptions({ theme: "dark", compact: "1" })).toEqual({
        theme: "dark",
        compact: true,
      })
      expect(parseKiemTraEmbedOptions({ theme: ["DARK", "light"], compact: ["1", "0"] })).toEqual({
        theme: "dark",
        compact: true,
      })
    })

    it("falls back safely on unknown, malformed, or injection query values", () => {
      expect(
        parseKiemTraEmbedOptions({
          theme: 'dark" onmouseover="alert(1)',
          compact: "true",
          extra: "ignored",
        })
      ).toEqual({ theme: "light", compact: false })
    })
  })

  describe("buildKiemTraEmbedPath & buildKiemTraEmbedUrl", () => {
    it("builds canonical URLs with strictly whitelisted query parameters", () => {
      expect(buildKiemTraEmbedPath()).toBe("/embed/kiem-tra")
      expect(buildKiemTraEmbedUrl()).toBe(`${KIEM_TRA_CANONICAL_ORIGIN}/embed/kiem-tra`)
      expect(buildKiemTraEmbedUrl({ theme: "light", compact: false })).toBe("https://give.vn/embed/kiem-tra")
      expect(buildKiemTraEmbedUrl({ theme: "dark" })).toBe("https://give.vn/embed/kiem-tra?theme=dark")
      expect(buildKiemTraEmbedUrl({ compact: true })).toBe("https://give.vn/embed/kiem-tra?compact=1")
      expect(buildKiemTraEmbedUrl({ theme: "dark", compact: true })).toBe(
        "https://give.vn/embed/kiem-tra?theme=dark&compact=1"
      )
    })

    it("accepts valid http(s) origins and rejects unsafe schemes or malformed origins", () => {
      expect(buildKiemTraEmbedUrl({ origin: "https://beta.give.vn/ignored?x=1", theme: "dark" })).toBe(
        "https://beta.give.vn/embed/kiem-tra?theme=dark"
      )
      for (const unsafeOrigin of [
        "javascript:alert(1)",
        "data:text/html,<script>alert(1)</script>",
        "file:///etc/passwd",
        "not-a-url",
        "",
      ]) {
        expect(buildKiemTraEmbedUrl({ origin: unsafeOrigin }), unsafeOrigin).toBe("https://give.vn/embed/kiem-tra")
      }

      // Runtime invalid theme must be ignored
      expect(buildKiemTraEmbedUrl({ theme: 'evil"><script>' as never })).toBe("https://give.vn/embed/kiem-tra")
    })
  })

  describe("buildKiemTraIframeSnippet", () => {
    it("emits a clean lazy-loaded iframe with referrerpolicy=no-referrer and expected dimensions", () => {
      const defaultSnippet = buildKiemTraIframeSnippet()
      expect(defaultSnippet).toContain('src="https://give.vn/embed/kiem-tra"')
      expect(defaultSnippet).toContain(`height="${KIEM_TRA_EMBED_HEIGHT_DEFAULT}"`)
      expect(defaultSnippet).toContain('loading="lazy"')
      expect(defaultSnippet).toContain('referrerpolicy="no-referrer"')
      expect(defaultSnippet.startsWith("<iframe ")).toBe(true)
      expect(defaultSnippet.endsWith("></iframe>")).toBe(true)

      const compactDarkSnippet = buildKiemTraIframeSnippet({ theme: "dark", compact: true })
      expect(compactDarkSnippet).toContain('src="https://give.vn/embed/kiem-tra?theme=dark&amp;compact=1"')
      expect(compactDarkSnippet).toContain(`height="${KIEM_TRA_EMBED_HEIGHT_COMPACT}"`)
    })

    it("strictly escapes special HTML attribute characters to prevent attribute breakout", () => {
      expect(escapeHtmlAttr(`&"'<>`)).toBe("&amp;&quot;&#39;&lt;&gt;")

      const maliciousTitle = 'Kiểm tra" onload="alert(1)" <script>x</script>'
      const snippet = buildKiemTraIframeSnippet({ title: maliciousTitle })
      expect(snippet).not.toContain('onload="alert(1)"')
      expect(snippet).not.toContain("<script>")
      expect(snippet).toContain("&quot; onload=&quot;alert(1)&quot; &lt;script&gt;x&lt;/script&gt;")
    })
  })

  describe("buildKiemTraBookmarkletCode", () => {
    it("generates a non-destructive javascript: bookmarklet using noopener,noreferrer and /kiem-tra?url=", () => {
      const code = buildKiemTraBookmarkletCode()
      expect(code.startsWith("javascript:")).toBe(true)
      expect(code).toContain("https://give.vn/kiem-tra?url=")
      expect(code).toContain("encodeURIComponent(u)")
      expect(code).toContain('"_blank","noopener,noreferrer"')
      expect(code).not.toMatch(/document\.createElement|fetch\(|XMLHttpRequest|eval\(|innerHTML/i)
      expect(code).not.toContain("\n")
    })

    it("rejects unsafe custom origins and falls back to https://give.vn", () => {
      const code = buildKiemTraBookmarkletCode({ origin: 'javascript:alert("xss")' })
      expect(code).toContain('"https://give.vn/kiem-tra?url="')
      expect(code).not.toContain("xss")
    })

    it("executes safely: encodes http(s) URLs with noopener,noreferrer and ignores non-http(s) pages", () => {
      const code = buildKiemTraBookmarkletCode()
      const jsBody = code.slice("javascript:".length)
      const run = new Function("location", "window", jsBody) as (
        loc: { href: string },
        win: { open: ReturnType<typeof vi.fn> }
      ) => void

      const openSpy = vi.fn()
      const fbPost = "https://www.facebook.com/share/p/1AbCdEf/?mibextid=wwXIfr"
      run({ href: fbPost }, { open: openSpy })
      expect(openSpy).toHaveBeenCalledTimes(1)
      expect(openSpy).toHaveBeenCalledWith(
        `https://give.vn/kiem-tra?url=${encodeURIComponent(fbPost)}`,
        "_blank",
        "noopener,noreferrer"
      )

      openSpy.mockClear()
      for (const nonHttpUrl of ["chrome://extensions", "about:blank", "file:///Users/test/a.html", "not-a-valid-url"]) {
        run({ href: nonHttpUrl }, { open: openSpy })
      }
      expect(openSpy).not.toHaveBeenCalled()
    })

    it("strips URL credentials, #hash fragments, and sensitive query parameters before encoding into /kiem-tra?url= (DOS/Give#1424)", () => {
      const code = buildKiemTraBookmarkletCode()
      const jsBody = code.slice("javascript:".length)
      const run = new Function("location", "window", jsBody) as (
        loc: { href: string },
        win: { open: ReturnType<typeof vi.fn> }
      ) => void

      const openSpy = vi.fn()
      run(
        {
          href: "https://alice:topsecret@example.org/bai-viet/123?story_fbid=999&access_token=tok_secret&refresh_token=rt_1&id_token=idt_1&session_id=sid_1&client_secret=cs_1&jwt=j_1&token=abc&email=donor@example.com&phone=0901234567&api_key=k1&q=0912345678&note=private@example.vn#access_token=frag_secret",
        },
        { open: openSpy }
      )

      expect(openSpy).toHaveBeenCalledTimes(1)
      const openedUrl = String(openSpy.mock.calls[0]?.[0] ?? "")
      const expectedTarget = "https://example.org/bai-viet/123?story_fbid=999"
      expect(openedUrl).toBe(`https://give.vn/kiem-tra?url=${encodeURIComponent(expectedTarget)}`)
      for (const leaked of [
        "alice",
        "topsecret",
        "tok_secret",
        "rt_1",
        "idt_1",
        "sid_1",
        "cs_1",
        "j_1",
        "frag_secret",
        "donor@example.com",
        "private@example.vn",
        "0901234567",
        "0912345678",
        "k1",
      ]) {
        expect(openedUrl, leaked).not.toContain(leaked)
      }
    })

    it("preserves numeric Facebook post-ID query params while still scrubbing VN phones in arbitrary params, non-Facebook ?id= phones, and emails/+84 in ID params (DOS/Give#1435)", () => {
      const code = buildKiemTraBookmarkletCode()
      const jsBody = code.slice("javascript:".length)
      const run = new Function("location", "window", jsBody) as (
        loc: { href: string },
        win: { open: ReturnType<typeof vi.fn> }
      ) => void

      const openSpy = vi.fn()
      const fbPermalink =
        "https://www.facebook.com/permalink.php?story_fbid=84912345678&fbid=84712345678&id=84312345678&fbclid=IwAR0912345678_abc&q=0912345999&ref=84901234567"
      run({ href: fbPermalink }, { open: openSpy })

      expect(openSpy).toHaveBeenCalledTimes(1)
      const openedFb = String(openSpy.mock.calls[0]?.[0] ?? "")
      const expectedFb =
        "https://www.facebook.com/permalink.php?story_fbid=84912345678&fbid=84712345678&id=84312345678&fbclid=IwAR0912345678_abc"
      expect(openedFb).toBe(`https://give.vn/kiem-tra?url=${encodeURIComponent(expectedFb)}`)
      expect(openedFb).not.toContain("0912345999")
      expect(openedFb).not.toContain("84901234567")

      // Still strips emails, domestic 0-prefix VN mobiles, or explicit +84 phones even under `id`/`fbid`
      openSpy.mockClear()
      run(
        {
          href: "https://www.facebook.com/story.php?story_fbid=pfbid0312345678&id=+84912345678&fbid=donor@example.com&comment_id=0987654321",
        },
        { open: openSpy }
      )
      expect(openSpy).toHaveBeenCalledTimes(1)
      const openedGuarded = String(openSpy.mock.calls[0]?.[0] ?? "")
      expect(openedGuarded).toBe(
        `https://give.vn/kiem-tra?url=${encodeURIComponent("https://www.facebook.com/story.php?story_fbid=pfbid0312345678")}`
      )

      // Non-Facebook hosts still strip ?id=<VN phone> in the browser so raw phones never leave the host page
      openSpy.mockClear()
      run({ href: "https://any-site.vn/user?id=0912345678&page=2" }, { open: openSpy })
      expect(openSpy).toHaveBeenCalledTimes(1)
      expect(String(openSpy.mock.calls[0]?.[0] ?? "")).toBe(
        `https://give.vn/kiem-tra?url=${encodeURIComponent("https://any-site.vn/user?page=2")}`
      )
    })
  })
})
