import { describe, expect, it } from "vitest"

import {
  buildCampaignJsonLd,
  buildFaqPageJsonLd,
  buildOrganizationJsonLd,
  buildProfilePageJsonLd,
  buildWebsiteJsonLd,
  safeJsonLd,
} from "./jsonld"

describe("safeJsonLd", () => {
  it("escapes <, U+2028, and U+2029 while preserving valid JSON round-tripping", () => {
    const payload = {
      name: 'Quỹ </script><script>alert("xss")</script> <!-- test',
      lineSep: "line1\u2028line2\u2029line3",
      vietnamese: "Xây trường Bản Mây ễ ặ ỗ đ Đ",
    }

    const serialized = safeJsonLd(payload)

    expect(serialized).not.toContain("<")
    expect(serialized).not.toContain("\u2028")
    expect(serialized).not.toContain("\u2029")
    expect(serialized).toContain("\\u003c/script>\\u003cscript>")
    expect(serialized).toContain("\\u003c!--")
    expect(serialized).toContain("line1\\u2028line2\\u2029line3")
    expect(JSON.parse(serialized)).toStrictEqual(payload)
  })

  it("handles undefined and null cleanly without throwing", () => {
    expect(safeJsonLd(undefined)).toBe("null")
    expect(safeJsonLd(null)).toBe("null")
  })
})

describe("buildWebsiteJsonLd", () => {
  it("builds schema.org WebSite with SearchAction targeting /chien-dich?q=", () => {
    expect(buildWebsiteJsonLd("https://give.vn")).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Give",
      url: "https://give.vn",
      potentialAction: {
        "@type": "SearchAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: "https://give.vn/chien-dich?q={search_term_string}",
        },
        "query-input": "required name=search_term_string",
      },
    })
  })

  it("strips trailing slashes from origin", () => {
    const result = buildWebsiteJsonLd("https://give.vn///")
    expect(result.url).toBe("https://give.vn")
    expect(result.potentialAction.target.urlTemplate).toBe("https://give.vn/chien-dich?q={search_term_string}")
  })
})

describe("buildOrganizationJsonLd", () => {
  it("builds schema.org Organization with Give logo and hi@give.vn contactPoint", () => {
    expect(buildOrganizationJsonLd("https://give.vn///")).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "Give",
      url: "https://give.vn",
      logo: "https://give.vn/opengraph-image",
      contactPoint: {
        "@type": "ContactPoint",
        email: "hi@give.vn",
        contactType: "customer support",
        availableLanguage: "vi",
      },
    })
  })
})

describe("buildCampaignJsonLd", () => {
  it("builds WebPage + Project JSON-LD with public Person organizer, cover image, and zero PII", () => {
    const result = buildCampaignJsonLd({
      origin: "https://give.vn/",
      slug: "xay-truong-ban-may",
      title: "Xây trường Bản Mây",
      summary: "  Cùng dựng lớp học mới cho 120 học sinh.  ",
      imageUrl: "/media/public/campaigns/c1/cover.webp",
      organizer: {
        displayName: "  Anh Bình  ",
        kind: "individual",
        handle: "anh-binh",
      },
    })

    expect(result).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: "Xây trường Bản Mây",
      description: "Cùng dựng lớp học mới cho 120 học sinh.",
      image: "https://give.vn/media/public/campaigns/c1/cover.webp",
      url: "https://give.vn/chien-dich/xay-truong-ban-may",
      organizer: {
        "@type": "Person",
        name: "Anh Bình",
        url: "https://give.vn/u/anh-binh",
      },
      mainEntity: {
        "@type": "Project",
        name: "Xây trường Bản Mây",
        description: "Cùng dựng lớp học mới cho 120 học sinh.",
        image: "https://give.vn/media/public/campaigns/c1/cover.webp",
        url: "https://give.vn/chien-dich/xay-truong-ban-may",
        organizer: {
          "@type": "Person",
          name: "Anh Bình",
          url: "https://give.vn/u/anh-binh",
        },
      },
    })
  })

  it("supports Organization kind, omits reserved/invalid organizer handles, rejects private/unsafe image URLs, and falls back to campaign OG card", () => {
    const result = buildCampaignJsonLd({
      origin: "https://give.vn",
      slug: "tu-sach-vung-cao",
      title: 'Tủ sách </script><script>alert("xss")</script>',
      summary: "   ",
      imageUrl: "/media/private/campaigns/c1/secret.webp",
      organizer: {
        displayName: "Quỹ Bản Mây",
        kind: "organization",
        handle: "admin",
      },
    })

    expect(result).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: 'Tủ sách </script><script>alert("xss")</script>',
      image: "https://give.vn/chien-dich/tu-sach-vung-cao/opengraph-image",
      url: "https://give.vn/chien-dich/tu-sach-vung-cao",
      organizer: {
        "@type": "Organization",
        name: "Quỹ Bản Mây",
      },
      mainEntity: {
        "@type": "Project",
        name: 'Tủ sách </script><script>alert("xss")</script>',
        image: "https://give.vn/chien-dich/tu-sach-vung-cao/opengraph-image",
        url: "https://give.vn/chien-dich/tu-sach-vung-cao",
        organizer: {
          "@type": "Organization",
          name: "Quỹ Bản Mây",
        },
      },
    })

    const serialized = safeJsonLd(result)
    expect(serialized).not.toContain("<script>")
    expect(JSON.parse(serialized)).toStrictEqual(result)
  })

  it("falls back to relative URLs when origin is unset and rejects javascript: image URLs", () => {
    const result = buildCampaignJsonLd({
      slug: "xay-truong-ban-may",
      title: "Xây trường Bản Mây",
      imageUrl: "javascript:alert(1)",
      organizer: null,
    })

    expect(result).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: "Xây trường Bản Mây",
      image: "/chien-dich/xay-truong-ban-may/opengraph-image",
      url: "/chien-dich/xay-truong-ban-may",
      mainEntity: {
        "@type": "Project",
        name: "Xây trường Bản Mây",
        image: "/chien-dich/xay-truong-ban-may/opengraph-image",
        url: "/chien-dich/xay-truong-ban-may",
      },
    })
  })
})

describe("buildFaqPageJsonLd", () => {
  it("returns null when faqs is empty", () => {
    expect(buildFaqPageJsonLd([])).toBeNull()
  })

  it("builds schema.org FAQPage with Question and Answer entries", () => {
    expect(
      buildFaqPageJsonLd([
        { question: "Tiền đi đâu?", answer: "Vào thẳng tài khoản chiến dịch." },
        { question: "Có sao kê không?", answer: "Có, công khai theo thời gian thực." },
      ])
    ).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "Tiền đi đâu?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Vào thẳng tài khoản chiến dịch.",
          },
        },
        {
          "@type": "Question",
          name: "Có sao kê không?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Có, công khai theo thời gian thực.",
          },
        },
      ],
    })
  })
})

describe("buildProfilePageJsonLd", () => {
  it("builds ProfilePage with Person by default and omits empty optional fields", () => {
    expect(
      buildProfilePageJsonLd({
        origin: "https://give.vn",
        handle: "anh-binh",
        displayName: "Anh Bình",
        bio: "   ",
        avatarUrl: null,
      })
    ).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "ProfilePage",
      url: "https://give.vn/u/anh-binh",
      mainEntity: {
        "@type": "Person",
        name: "Anh Bình",
        alternateName: "@anh-binh",
        url: "https://give.vn/u/anh-binh",
      },
    })
  })

  it("builds ProfilePage with Organization, safe avatarUrl, trimmed bio, and valid dateCreated", () => {
    expect(
      buildProfilePageJsonLd({
        origin: "https://give.vn/",
        handle: "quy-ban-may",
        displayName: "Quỹ Bản Mây",
        kind: "organization",
        bio: "  Hỗ trợ trẻ em vùng cao.  ",
        avatarUrl: "https://cdn.dos.me/avatars/ban-may.webp",
        dateCreated: "2026-10-01T00:00:00Z",
      })
    ).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "ProfilePage",
      url: "https://give.vn/u/quy-ban-may",
      dateCreated: "2026-10-01T00:00:00Z",
      mainEntity: {
        "@type": "Organization",
        name: "Quỹ Bản Mây",
        alternateName: "@quy-ban-may",
        url: "https://give.vn/u/quy-ban-may",
        description: "Hỗ trợ trẻ em vùng cao.",
        image: "https://cdn.dos.me/avatars/ban-may.webp",
      },
    })
  })

  it("strips unsafe avatar URLs and non-ISO dateCreated values while keeping ISO-8601 dates", () => {
    for (const badDate of ["not-a-date", "Jan 1, 2026", "2026", "2026-10-01-extra"]) {
      const result = buildProfilePageJsonLd({
        origin: "https://give.vn",
        handle: "quy ban/test",
        displayName: "Test",
        bio: "Bio",
        avatarUrl: "javascript:alert(1)",
        dateCreated: badDate,
      })

      expect(result).toStrictEqual({
        "@context": "https://schema.org",
        "@type": "ProfilePage",
        url: "https://give.vn/u/quy%20ban%2Ftest",
        mainEntity: {
          "@type": "Person",
          name: "Test",
          alternateName: "@quy ban/test",
          url: "https://give.vn/u/quy%20ban%2Ftest",
          description: "Bio",
        },
      })
    }

    expect(
      buildProfilePageJsonLd({
        origin: "https://give.vn",
        handle: "anh-binh",
        displayName: "Anh Bình",
        dateCreated: " 2026-10-01 ",
      }).dateCreated
    ).toBe("2026-10-01")
  })
})
