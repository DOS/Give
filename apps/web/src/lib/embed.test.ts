import { describe, expect, it } from "vitest"

import {
  buildCampaignOutboundUrl,
  buildEmbedBadgeAltText,
  buildEmbedBadgeHtml,
  buildEmbedBadgeMarkdown,
  buildEmbedBadgePath,
  buildEmbedBadgeUrl,
  buildEmbedIframeCode,
  buildEmbedPath,
  buildEmbedUrl,
  EMBED_HEIGHT_COMPACT,
  EMBED_HEIGHT_DEFAULT,
  escapeHtmlAttr,
  escapeXml,
  parseEmbedBadgeOptions,
  parseEmbedOptions,
  renderTransparencyBadgeSvg,
} from "./embed"

describe("embed helpers (DOS/Give#335)", () => {
  it("parses allowlisted theme, compact, and ref query options safely", () => {
    expect(parseEmbedOptions()).toEqual({ theme: "light", compact: false, ref: null })
    expect(parseEmbedOptions({ theme: "dark", compact: "1", ref: "AB23CD45EF" })).toEqual({
      theme: "dark",
      compact: true,
      ref: "ab23cd45ef",
    })
    expect(parseEmbedOptions({ theme: "auto", compact: "0", ref: "1234abcd" })).toEqual({
      theme: "auto",
      compact: false,
      ref: "1234abcd",
    })
    // Untrusted/XSS values fall back to safe defaults
    expect(
      parseEmbedOptions({
        theme: 'dark" onload="alert(1)',
        compact: "true",
        ref: "javascript:alert(1)",
      })
    ).toEqual({
      theme: "light",
      compact: false,
      ref: null,
    })
    // Array query values pick first element safely
    expect(parseEmbedOptions({ theme: ["dark", "light"], compact: ["1", "0"] })).toEqual({
      theme: "dark",
      compact: true,
      ref: null,
    })
  })

  it("builds canonical embed and outbound campaign URLs without invalid origins or bad refs", () => {
    expect(buildEmbedPath("xay-truong")).toBe("/embed/xay-truong")
    expect(buildEmbedPath("xay-truong", { theme: "light", compact: false })).toBe("/embed/xay-truong")
    expect(buildEmbedPath("xay-truong", { theme: "dark", compact: true, ref: "AB23CD45EF" })).toBe(
      "/embed/xay-truong?theme=dark&compact=1&ref=ab23cd45ef"
    )

    expect(buildEmbedUrl("xay-truong", { origin: "https://give.vn/" })).toBe("https://give.vn/embed/xay-truong")
    expect(buildEmbedUrl("xay-truong", { origin: "javascript:alert(1)" })).toBe("/embed/xay-truong")

    expect(buildCampaignOutboundUrl("xay-truong", { origin: "https://give.vn", ref: "ab23cd45ef" })).toBe(
      "https://give.vn/chien-dich/xay-truong?ref=ab23cd45ef"
    )
    expect(buildCampaignOutboundUrl("xay-truong", { origin: "https://give.vn", ref: "bad!!ref" })).toBe(
      "https://give.vn/chien-dich/xay-truong"
    )
  })

  it("escapes HTML attributes and builds valid iframe snippets in default and compact modes", () => {
    expect(escapeHtmlAttr(`a & "b" 'c' <d>`)).toBe("a &amp; &quot;b&quot; &#39;c&#39; &lt;d&gt;")

    const defaultSnippet = buildEmbedIframeCode({
      slug: "xay-truong",
      title: 'Xây "trường" & lớp <mới>',
      origin: "https://give.vn",
    })
    expect(defaultSnippet).toBe(
      '<iframe src="https://give.vn/embed/xay-truong" title="Xây &quot;trường&quot; &amp; lớp &lt;mới&gt; · Give" width="100%" height="280" style="border:0;border-radius:6px;overflow:hidden" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>'
    )
    expect(defaultSnippet).toContain(`height="${EMBED_HEIGHT_DEFAULT}"`)

    const compactDark = buildEmbedIframeCode({
      slug: "xay-truong",
      title: "Xây trường\nBản Mây",
      origin: "https://give.vn",
      theme: "dark",
      compact: true,
      ref: "AB23CD45EF",
    })
    expect(compactDark).toContain('src="https://give.vn/embed/xay-truong?theme=dark&amp;compact=1&amp;ref=ab23cd45ef"')
    expect(compactDark).toContain('title="Xây trường Bản Mây · Give"')
    expect(compactDark).toContain(`height="${EMBED_HEIGHT_COMPACT}"`)
    expect(compactDark).toContain('referrerpolicy="strict-origin-when-cross-origin"')
  })
})

describe("transparency badge SVG helpers (Give v138E, DOS/Give#1807)", () => {
  it("parses allowlisted style=flat|plastic and lang=vi options safely", () => {
    expect(parseEmbedBadgeOptions()).toEqual({ style: "flat", lang: "vi" })
    expect(parseEmbedBadgeOptions({ style: "plastic", lang: "vi" })).toEqual({ style: "plastic", lang: "vi" })
    expect(parseEmbedBadgeOptions({ style: 'flat" onload="alert(1)', lang: "en" })).toEqual({
      style: "flat",
      lang: "vi",
    })
    expect(parseEmbedBadgeOptions({ style: ["plastic", "flat"] })).toEqual({ style: "plastic", lang: "vi" })
  })

  it("builds badge paths, canonical URLs, Markdown and HTML snippets with strict escaping", () => {
    expect(buildEmbedBadgePath("xay-truong")).toBe("/embed/xay-truong/badge.svg")
    expect(buildEmbedBadgePath("xay-truong", { style: "plastic" })).toBe("/embed/xay-truong/badge.svg?style=plastic")
    expect(buildEmbedBadgeUrl("xay-truong", { origin: "https://give.vn/" })).toBe(
      "https://give.vn/embed/xay-truong/badge.svg"
    )
    expect(buildEmbedBadgeUrl("xay-truong", { origin: "javascript:alert(1)" })).toBe("/embed/xay-truong/badge.svg")
    expect(buildEmbedBadgeAltText("  Xây   trường  ")).toBe("Xây trường - Sao kê minh bạch | Give")
    expect(buildEmbedBadgeAltText("   ")).toBe("Sao kê minh bạch | Give")

    const md = buildEmbedBadgeMarkdown({
      slug: "xay-truong",
      title: "Xây [trường] <script> \\ Bản Mây",
      origin: "https://give.vn",
      style: "plastic",
      ref: "AB23CD45EF",
    })
    expect(md).toBe(
      "[![Xây \\[trường\\] script \\\\ Bản Mây - Sao kê minh bạch | Give](https://give.vn/embed/xay-truong/badge.svg?style=plastic)](https://give.vn/chien-dich/xay-truong?ref=ab23cd45ef)"
    )
    expect(md).not.toContain("<script>")
    expect(md).not.toContain("\u2014")

    const html = buildEmbedBadgeHtml({
      slug: "xay-truong",
      title: 'Xây "trường" & <lớp>',
      origin: "https://give.vn",
      ref: "AB23CD45EF",
    })
    expect(html).toBe(
      '<a href="https://give.vn/chien-dich/xay-truong?ref=ab23cd45ef" target="_blank" rel="noopener noreferrer"><img src="https://give.vn/embed/xay-truong/badge.svg" alt="Xây &quot;trường&quot; &amp; &lt;lớp&gt; - Sao kê minh bạch | Give" height="20" loading="lazy" /></a>'
    )
    expect(html).not.toContain("\u2014")
  })

  it("escapes XML cleanly and respects showProgressBar flag without leaking % when hidden", () => {
    expect(escapeXml(`a & <b> "c" 'd'\u0000\u0007\ufffe\uffff\ud800x\udc00\ud83d\ude00`)).toBe(
      "a &amp; &lt;b&gt; &quot;c&quot; &apos;d&apos;x\ud83d\ude00"
    )

    const shown = renderTransparencyBadgeSvg({
      title: "Xây trường <mới>",
      progressPercent: 145,
      showProgressBar: true,
      style: "flat",
    })
    expect(shown).toContain("100%")
    expect(shown).toContain("#065f46")
    expect(shown).toContain("Xây trường &lt;mới&gt;: 100% - Sao kê minh bạch | Give")
    expect(shown).toContain('rx="3"')

    const hidden = renderTransparencyBadgeSvg({
      title: "Xây trường Bản Mây",
      progressPercent: 75,
      showProgressBar: false,
      style: "plastic",
    })
    expect(hidden).toContain("Give.vn")
    expect(hidden).toContain("Sao kê minh bạch")
    expect(hidden).toContain('rx="4"')
    expect(hidden).not.toContain("%")
    expect(hidden).not.toContain("75")
  })
})
