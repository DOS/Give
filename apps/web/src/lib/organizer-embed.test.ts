import { describe, expect, it } from "vitest"

import {
  buildOrganizerEmbedIframeCode,
  buildOrganizerEmbedPath,
  buildOrganizerEmbedUrl,
  buildOrganizerOutboundUrl,
  escapeHtmlAttr,
  ORGANIZER_EMBED_HEIGHT_COMPACT,
  ORGANIZER_EMBED_HEIGHT_DEFAULT,
  parseOrganizerEmbedOptions,
  type EmbedTheme,
} from "./organizer-embed"

describe("organizer embed helpers (DOS/Give#418)", () => {
  it("parses strictly allowlisted theme and compact query options safely", () => {
    expect(parseOrganizerEmbedOptions()).toEqual({ theme: "light", compact: false })
    expect(parseOrganizerEmbedOptions({ theme: "dark", compact: "1" })).toEqual({
      theme: "dark",
      compact: true,
    })
    expect(parseOrganizerEmbedOptions({ theme: "auto", compact: "0" })).toEqual({
      theme: "auto",
      compact: false,
    })

    // Untrusted, unknown, or XSS inputs fall back to safe defaults.
    expect(
      parseOrganizerEmbedOptions({
        theme: 'dark" onload="alert(1)',
        compact: "true",
        ref: "ignored",
        style: "background:red",
      })
    ).toEqual({
      theme: "light",
      compact: false,
    })

    // Array query parameters pick the first element safely.
    expect(parseOrganizerEmbedOptions({ theme: ["auto", "dark"], compact: ["1", "0"] })).toEqual({
      theme: "auto",
      compact: true,
    })
  })

  it("builds canonical organizer embed and outbound URLs while rejecting unsafe origins", () => {
    expect(buildOrganizerEmbedPath("quy-ban-may")).toBe("/embed/u/quy-ban-may")
    expect(buildOrganizerEmbedPath("quy-ban-may", { theme: "light", compact: false })).toBe("/embed/u/quy-ban-may")
    expect(buildOrganizerEmbedPath("quy-ban-may", { theme: "dark", compact: true })).toBe(
      "/embed/u/quy-ban-may?theme=dark&compact=1"
    )
    expect(buildOrganizerEmbedPath("quy-ban-may", { theme: "auto" })).toBe("/embed/u/quy-ban-may?theme=auto")
    expect(buildOrganizerEmbedPath("quy-ban-may", { theme: "evil" as EmbedTheme })).toBe("/embed/u/quy-ban-may")

    expect(buildOrganizerEmbedUrl("quy-ban-may", { origin: "https://give.vn/ignored?x=1" })).toBe(
      "https://give.vn/embed/u/quy-ban-may"
    )
    expect(buildOrganizerEmbedUrl("quy-ban-may", { origin: "http://localhost:3000" })).toBe(
      "http://localhost:3000/embed/u/quy-ban-may"
    )
    expect(buildOrganizerEmbedUrl("quy-ban-may", { origin: "javascript:alert(1)" })).toBe("/embed/u/quy-ban-may")
    expect(buildOrganizerEmbedUrl("quy-ban-may", { origin: "data:text/html,boom" })).toBe("/embed/u/quy-ban-may")
    expect(buildOrganizerEmbedUrl("quy-ban-may", { origin: "not a url" })).toBe("/embed/u/quy-ban-may")

    expect(buildOrganizerOutboundUrl("quy-ban-may", { origin: "https://give.vn/" })).toBe(
      "https://give.vn/u/quy-ban-may"
    )
    expect(buildOrganizerOutboundUrl("quy-ban-may", { origin: "javascript:alert(1)" })).toBe("/u/quy-ban-may")
    expect(buildOrganizerOutboundUrl("quy-ban-may")).toBe("/u/quy-ban-may")
  })

  it("escapes HTML attributes and generates valid default and compact iframe snippets", () => {
    expect(escapeHtmlAttr(`a & "b" 'c' <d>`)).toBe("a &amp; &quot;b&quot; &#39;c&#39; &lt;d&gt;")

    const defaultSnippet = buildOrganizerEmbedIframeCode({
      handle: "quy-ban-may",
      displayName: 'Quỹ "Bản Mây" & <Trẻ Em>',
      origin: "https://give.vn",
    })
    expect(defaultSnippet).toBe(
      '<iframe src="https://give.vn/embed/u/quy-ban-may" title="Hồ sơ minh bạch Quỹ &quot;Bản Mây&quot; &amp; &lt;Trẻ Em&gt; · Give" width="100%" height="280" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>'
    )
    expect(defaultSnippet).toContain(`height="${ORGANIZER_EMBED_HEIGHT_DEFAULT}"`)

    const compactDark = buildOrganizerEmbedIframeCode({
      handle: "quy-ban-may",
      displayName: "Quỹ\n  Bản Mây\t",
      origin: "https://give.vn",
      theme: "dark",
      compact: true,
    })
    expect(compactDark).toContain('src="https://give.vn/embed/u/quy-ban-may?theme=dark&amp;compact=1"')
    expect(compactDark).toContain('title="Hồ sơ minh bạch Quỹ Bản Mây · Give"')
    expect(compactDark).toContain(`height="${ORGANIZER_EMBED_HEIGHT_COMPACT}"`)
    expect(compactDark).toContain('referrerpolicy="strict-origin-when-cross-origin"')

    const blankName = buildOrganizerEmbedIframeCode({
      handle: "quy-ban-may",
      displayName: "   ",
      origin: "https://give.vn",
    })
    expect(blankName).toContain('title="Hồ sơ minh bạch Give"')
  })
})
