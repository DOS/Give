import { describe, expect, it } from "vitest"

import {
  buildBreadcrumbListJsonLd,
  buildCampaignJsonLd,
  buildCampaignReportJsonLd,
  buildDemoCampaignJsonLd,
  buildFaqPageJsonLd,
  buildOrganizationJsonLd,
  buildOrganizerReportJsonLd,
  buildProfilePageJsonLd,
  buildStatementDatasetJsonLd,
  buildStaticWebPageJsonLd,
  buildWebApplicationJsonLd,
  buildWebsiteJsonLd,
  canonicalJsonLdOrigin,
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
  it("builds WebPage + Project JSON-LD with DonateAction, public Person organizer, cover image, and zero PII", () => {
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
      startsAt: "2026-11-01T00:00:00Z",
      endsAt: "2026-12-31T23:59:59Z",
      goalAmount: 100_000_000,
      asset: "VND",
    })

    const expectedOrganizer = {
      "@type": "Person",
      name: "Anh Bình",
      url: "https://give.vn/u/anh-binh",
    }
    const expectedDonateAction = {
      "@type": "DonateAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: "https://give.vn/chien-dich/xay-truong-ban-may",
        inLanguage: "vi",
        actionPlatform: ["https://schema.org/DesktopWebPlatform", "https://schema.org/MobileWebPlatform"],
      },
      startTime: "2026-11-01T00:00:00Z",
      endTime: "2026-12-31T23:59:59Z",
      priceCurrency: "VND",
      recipient: expectedOrganizer,
    }

    expect(result).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: "Xây trường Bản Mây",
      description: "Cùng dựng lớp học mới cho 120 học sinh.",
      image: "https://give.vn/media/public/campaigns/c1/cover.webp",
      url: "https://give.vn/chien-dich/xay-truong-ban-may",
      organizer: expectedOrganizer,
      potentialAction: expectedDonateAction,
      mainEntity: {
        "@type": "Project",
        name: "Xây trường Bản Mây",
        description: "Cùng dựng lớp học mới cho 120 học sinh.",
        image: "https://give.vn/media/public/campaigns/c1/cover.webp",
        url: "https://give.vn/chien-dich/xay-truong-ban-may",
        startDate: "2026-11-01T00:00:00Z",
        endDate: "2026-12-31T23:59:59Z",
        funding: {
          "@type": "MonetaryGrant",
          name: "Mục tiêu gây quỹ",
          amount: {
            "@type": "MonetaryAmount",
            currency: "VND",
            value: 100_000_000,
          },
        },
        organizer: expectedOrganizer,
        potentialAction: expectedDonateAction,
      },
    })
    expect(JSON.stringify(result)).not.toMatch(/aggregateRating|ratingValue|taxDeductible|GV[2-9A-HJ-NP-Z]{6,}/)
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

    const expectedOrganizer = {
      "@type": "Organization",
      name: "Quỹ Bản Mây",
    }
    const expectedDonateAction = {
      "@type": "DonateAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: "https://give.vn/chien-dich/tu-sach-vung-cao",
        inLanguage: "vi",
        actionPlatform: ["https://schema.org/DesktopWebPlatform", "https://schema.org/MobileWebPlatform"],
      },
      priceCurrency: "VND",
      recipient: expectedOrganizer,
    }

    expect(result).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: 'Tủ sách </script><script>alert("xss")</script>',
      image: "https://give.vn/chien-dich/tu-sach-vung-cao/opengraph-image",
      url: "https://give.vn/chien-dich/tu-sach-vung-cao",
      organizer: expectedOrganizer,
      potentialAction: expectedDonateAction,
      mainEntity: {
        "@type": "Project",
        name: 'Tủ sách </script><script>alert("xss")</script>',
        image: "https://give.vn/chien-dich/tu-sach-vung-cao/opengraph-image",
        url: "https://give.vn/chien-dich/tu-sach-vung-cao",
        organizer: expectedOrganizer,
        potentialAction: expectedDonateAction,
      },
    })

    const serialized = safeJsonLd(result)
    expect(serialized).not.toContain("<script>")
    expect(JSON.parse(serialized)).toStrictEqual(result)
  })

  it("falls back to relative URLs when origin is unset, omits DonateAction without HTTPS origin, and rejects javascript: image URLs", () => {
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

  it("scrubs Decree-13 PII and GV codes, locks DonateAction target to safe HTTPS origin, and omits invalid dates/goals or closed actions", () => {
    const result = buildCampaignJsonLd({
      origin: "https://evil.example",
      slug: "chien-dich-an-toan",
      title: "Ủng hộ GV7K3M9PQ 0912345678",
      summary: "Liên hệ donor@example.com, mã GV-DEMO-1234, STK 19036888999012.",
      organizer: {
        displayName: "Quỹ Minh Bạch GV234567",
        kind: "organization",
        handle: "quy-minh-bach",
      },
      startsAt: "not-a-date",
      endsAt: "2026-12-31-extra",
      goalAmount: -50_000,
      acceptsActions: false,
    })

    expect(result.name).toBe("Ủng hộ [đã ẩn mã] ••••678")
    expect(result.description).toBe("Liên hệ [đã ẩn email theo NĐ 13], mã [đã ẩn mã], STK ••••9012.")
    expect(result.organizer?.name).toBe("Quỹ Minh Bạch [đã ẩn mã]")
    expect("potentialAction" in result).toBe(false)
    expect("potentialAction" in result.mainEntity).toBe(false)
    expect("startDate" in result.mainEntity).toBe(false)
    expect("endDate" in result.mainEntity).toBe(false)
    expect("funding" in result.mainEntity).toBe(false)

    const serialized = safeJsonLd(result)
    expect(serialized).not.toContain("0912345678")
    expect(serialized).not.toContain("donor@example.com")
    expect(serialized).not.toContain("19036888999012")
    expect(serialized).not.toContain("GV7K3M9PQ")
    expect(serialized).not.toContain("GV-DEMO-1234")
    expect(serialized).not.toContain("GV234567")

    const lockedAction = buildCampaignJsonLd({
      origin: "https://evil.example",
      slug: "chien-dich-an-toan",
      title: "Chiến dịch an toàn",
      organizer: { displayName: "Quỹ", kind: "organization", handle: "quy-an-toan" },
      goalAmount: 10_000_000,
      asset: "USD" as unknown as "VND",
    })
    expect(lockedAction.potentialAction?.target.urlTemplate).toBe("https://give.vn/chien-dich/chien-dich-an-toan")
    expect(lockedAction.potentialAction?.recipient?.url).toBe("https://give.vn/u/quy-an-toan")
    expect("priceCurrency" in (lockedAction.potentialAction ?? {})).toBe(false)
    expect("funding" in lockedAction.mainEntity).toBe(false)

    const backCampaign = buildCampaignJsonLd({
      origin: "https://give.vn",
      slug: "du-an-sang-tao",
      title: "Dự án sáng tạo",
      campaignType: "back",
      goalAmount: 50_000_000,
      asset: "VND",
      acceptsActions: true,
    })
    expect("potentialAction" in backCampaign).toBe(false)
    expect("potentialAction" in backCampaign.mainEntity).toBe(false)
    expect(backCampaign.mainEntity.funding).toStrictEqual({
      "@type": "MonetaryGrant",
      name: "Mục tiêu gây quỹ",
      amount: { "@type": "MonetaryAmount", currency: "VND", value: 50_000_000 },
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

  it("locks origin via canonicalJsonLdOrigin and masks Decree 13 PII in displayName and bio (Give v115A, DOS/Give#1546)", () => {
    for (const badOrigin of [
      "https://www.give.vn",
      "https://evil.example",
      "https://give-git-feat-metados.vercel.app",
    ]) {
      const result = buildProfilePageJsonLd({
        origin: badOrigin,
        handle: "quy-ban-may",
        displayName: "Quỹ Bản Mây 0912345678",
        kind: "organization",
        bio: "Liên hệ donor@example.com\nSTK 19036888999012.",
      })
      expect(result.url, badOrigin).toBe("https://give.vn/u/quy-ban-may")
      expect(result.mainEntity.url, badOrigin).toBe("https://give.vn/u/quy-ban-may")
      expect(result.mainEntity.name, badOrigin).toBe("Quỹ Bản Mây ••••678")
      expect(result.mainEntity.description, badOrigin).toBe("Liên hệ [đã ẩn email theo NĐ 13] STK ••••9012.")
    }

    const betaResult = buildProfilePageJsonLd({
      origin: "https://beta.give.vn",
      handle: "quy-ban-may",
      displayName: "Quỹ Bản Mây",
    })
    expect(betaResult.url).toBe("https://beta.give.vn/u/quy-ban-may")

    const invalidResult = buildProfilePageJsonLd({
      origin: "javascript:alert(1)",
      handle: "quy-ban-may",
      displayName: "   ",
    })
    expect(invalidResult.url).toBe("/u/quy-ban-may")
    expect(invalidResult.mainEntity.name).toBe("@quy-ban-may")

    const piiHandleResult = buildProfilePageJsonLd({
      origin: "https://give.vn",
      handle: "0912345678\u0007",
      displayName: "   ",
    })
    expect(piiHandleResult.url).toBe("https://give.vn/u/0912345678")
    expect(piiHandleResult.mainEntity.url).toBe("https://give.vn/u/0912345678")
    expect(piiHandleResult.mainEntity.name).toBe("@••••678")
    expect(piiHandleResult.mainEntity.alternateName).toBe("@••••678")

    const emailHandleResult = buildProfilePageJsonLd({
      origin: "https://give.vn",
      handle: "donor@example.com",
      displayName: "",
    })
    expect(emailHandleResult.mainEntity.name).toBe("@[đã ẩn email theo NĐ 13]")
    expect(emailHandleResult.mainEntity.alternateName).toBe("@[đã ẩn email theo NĐ 13]")

    const blankHandleResult = buildProfilePageJsonLd({
      origin: "https://give.vn",
      handle: "   ",
      displayName: "Quỹ Bản Mây",
    })
    expect("url" in blankHandleResult).toBe(false)
    expect("url" in blankHandleResult.mainEntity).toBe(false)
    expect(blankHandleResult.mainEntity.name).toBe("Quỹ Bản Mây")
    expect("alternateName" in blankHandleResult.mainEntity).toBe(false)
  })
})

describe("buildBreadcrumbListJsonLd", () => {
  it("returns null when no valid items are provided", () => {
    expect(buildBreadcrumbListJsonLd("https://give.vn", [])).toBeNull()
    expect(buildBreadcrumbListJsonLd("https://give.vn", [{ name: "   ", path: "/" }])).toBeNull()
  })

  it("builds sequential BreadcrumbList with Decree-13 masked names and normalized origin", () => {
    const result = buildBreadcrumbListJsonLd("https://give.vn///", [
      { name: "Trang chủ", path: "/" },
      { name: "Khám phá", path: "/chien-dich" },
      { name: "Xây trường 0912345678 donor@example.com", path: "/chien-dich/xay-truong" },
    ])

    expect(result).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Trang chủ", item: "https://give.vn/" },
        { "@type": "ListItem", position: 2, name: "Khám phá", item: "https://give.vn/chien-dich" },
        {
          "@type": "ListItem",
          position: 3,
          name: "Xây trường ••••678 [đã ẩn email theo NĐ 13]",
          item: "https://give.vn/chien-dich/xay-truong",
        },
      ],
    })
  })

  it("falls back to relative paths when origin is unset", () => {
    const result = buildBreadcrumbListJsonLd(undefined, [
      { name: "Trang chủ", path: "/" },
      { name: "Trải nghiệm", path: "trai-nghiem" },
    ])
    expect(result?.itemListElement[1]).toStrictEqual({
      "@type": "ListItem",
      position: 2,
      name: "Trải nghiệm",
      item: "/trai-nghiem",
    })
  })
})

describe("buildDemoCampaignJsonLd", () => {
  it("builds WebPage + Project JSON-LD for /trai-nghiem/[slug] with Decree-13 masking and OG fallback", () => {
    const result = buildDemoCampaignJsonLd({
      origin: "https://give.vn",
      slug: "nuoc-sach-ban-may",
      title: "Nước sạch Bản Mây (Dự án mẫu)",
      summary: "  Mô phỏng minh bạch với email test@example.com và STK 19036888999012.  ",
      organizerName: "Quỹ Bản Mây",
      organizerKind: "organization",
    })

    expect(result).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: "Nước sạch Bản Mây (Dự án mẫu)",
      description: "Mô phỏng minh bạch với email [đã ẩn email theo NĐ 13] và STK ••••9012.",
      inLanguage: "vi",
      image: "https://give.vn/trai-nghiem/nuoc-sach-ban-may/opengraph-image",
      url: "https://give.vn/trai-nghiem/nuoc-sach-ban-may",
      mainEntity: {
        "@type": "Project",
        name: "Nước sạch Bản Mây (Dự án mẫu)",
        description: "Mô phỏng minh bạch với email [đã ẩn email theo NĐ 13] và STK ••••9012.",
        image: "https://give.vn/trai-nghiem/nuoc-sach-ban-may/opengraph-image",
        url: "https://give.vn/trai-nghiem/nuoc-sach-ban-may",
        organizer: {
          "@type": "Organization",
          name: "Quỹ Bản Mây",
        },
      },
    })
  })
})

describe("buildStatementDatasetJsonLd", () => {
  it("builds Dataset JSON-LD for /chien-dich/[slug]/sao-ke with CSV distribution, Decree-13 masking, and zero PII", () => {
    const result = buildStatementDatasetJsonLd({
      origin: "https://give.vn/",
      slug: "xay-truong-ban-may",
      title: 'Xây trường 0912345678 </script><script>alert("xss")</script>',
      organizer: {
        displayName: "Quỹ Bản Mây · secret@example.vn",
        kind: "organization",
        handle: "quy-ban-may",
      },
      dateModified: "2026-12-20T08:00:00Z",
    })

    expect(result).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "Dataset",
      name: 'Sao kê: Xây trường ••••678 </script><script>alert("xss")</script>',
      description: "Mọi khoản tiền vào và ra của tài khoản nhận, kèm giải trình chi của người tổ chức.",
      url: "https://give.vn/chien-dich/xay-truong-ban-may/sao-ke",
      inLanguage: "vi",
      isAccessibleForFree: true,
      dateModified: "2026-12-20T08:00:00Z",
      creator: {
        "@type": "Organization",
        name: "Quỹ Bản Mây · [đã ẩn email theo NĐ 13]",
        url: "https://give.vn/u/quy-ban-may",
      },
      publisher: {
        "@type": "Organization",
        name: "Give",
        url: "https://give.vn",
      },
      isPartOf: {
        "@type": "WebPage",
        name: 'Xây trường ••••678 </script><script>alert("xss")</script>',
        url: "https://give.vn/chien-dich/xay-truong-ban-may",
      },
      distribution: [
        {
          "@type": "DataDownload",
          encodingFormat: "text/csv",
          contentUrl: "https://give.vn/chien-dich/xay-truong-ban-may/sao-ke/export",
        },
      ],
    })

    const serialized = safeJsonLd(result)
    expect(serialized).not.toContain("<script>")
    expect(serialized).not.toContain("0912345678")
    expect(serialized).not.toContain("secret@example.vn")
    expect(JSON.parse(serialized)).toStrictEqual(result)
  })

  it("drops invalid dates and reserved organizer handles gracefully", () => {
    const result = buildStatementDatasetJsonLd({
      slug: "xay-truong-ban-may",
      title: "Xây trường Bản Mây",
      organizer: { displayName: "Anh Bình", kind: "individual", handle: "admin" },
      dateModified: "not-a-date",
    })

    expect(result.dateModified).toBeUndefined()
    expect(result.creator).toStrictEqual({ "@type": "Person", name: "Anh Bình" })
    expect(result.url).toBe("/chien-dich/xay-truong-ban-may/sao-ke")
  })
})

describe("buildCampaignReportJsonLd", () => {
  it("builds Report JSON-LD for /chien-dich/[slug]/bao-cao with Decree-13 masking and OG fallback", () => {
    const result = buildCampaignReportJsonLd({
      origin: "https://give.vn",
      slug: "xay-truong-ban-may",
      title: "Xây trường Bản Mây (CCCD 079203001234)",
      documentTitle: "Hồ sơ quyết toán",
      organizer: {
        displayName: "Quỹ Bản Mây",
        kind: "organization",
        handle: "quy-ban-may",
      },
      datePublished: "2026-12-01T00:00:00Z",
      dateModified: "2026-12-20T00:00:00Z",
      imageUrl: "/media/private/campaigns/c1/secret.webp",
    })

    expect(result).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "Report",
      name: "Hồ sơ quyết toán: Xây trường Bản Mây (CCCD ••••1234)",
      description: "Hồ sơ minh bạch tài chính và quyết toán công khai theo tinh thần Nghị định 93/2021/NĐ-CP.",
      url: "https://give.vn/chien-dich/xay-truong-ban-may/bao-cao",
      image: "https://give.vn/chien-dich/xay-truong-ban-may/bao-cao/opengraph-image",
      inLanguage: "vi",
      datePublished: "2026-12-01T00:00:00Z",
      dateModified: "2026-12-20T00:00:00Z",
      author: {
        "@type": "Organization",
        name: "Quỹ Bản Mây",
        url: "https://give.vn/u/quy-ban-may",
      },
      publisher: {
        "@type": "Organization",
        name: "Give",
        url: "https://give.vn",
      },
      about: {
        "@type": "Project",
        name: "Xây trường Bản Mây (CCCD ••••1234)",
        url: "https://give.vn/chien-dich/xay-truong-ban-may",
      },
    })
  })
})

describe("buildOrganizerReportJsonLd", () => {
  it("builds Report JSON-LD for /u/[handle]/report with Decree-13 masking and zero PII", () => {
    const result = buildOrganizerReportJsonLd({
      origin: "https://give.vn/",
      handle: "quy-ban-may",
      displayName: "Quỹ Bản Mây 0909888777",
      kind: "organization",
      description: "Hồ sơ minh bạch công khai của Quỹ Bản Mây (secret@example.vn).",
      dateModified: "2026-12-20T09:00:00Z",
      imageUrl: "javascript:alert(1)",
    })

    expect(result).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "Report",
      name: "Hồ sơ minh bạch: Quỹ Bản Mây ••••777",
      description: "Hồ sơ minh bạch công khai của Quỹ Bản Mây ([đã ẩn email theo NĐ 13]).",
      url: "https://give.vn/u/quy-ban-may/report",
      image: "https://give.vn/u/quy-ban-may/report/opengraph-image",
      inLanguage: "vi",
      dateModified: "2026-12-20T09:00:00Z",
      about: {
        "@type": "Organization",
        name: "Quỹ Bản Mây ••••777",
        alternateName: "@quy-ban-may",
        url: "https://give.vn/u/quy-ban-may",
      },
      publisher: {
        "@type": "Organization",
        name: "Give",
        url: "https://give.vn",
      },
    })
  })
})

describe("buildWebApplicationJsonLd", () => {
  it("builds Schema.org WebApplication for free Vietnamese tools with VND 0 offer and Give publisher", () => {
    const result = buildWebApplicationJsonLd({
      origin: "https://give.vn/",
      path: "/kiem-tra-sao-ke",
      name: "Thử đọc & đối soát sao kê ngân hàng trong 5 giây",
      alternateName: "Kiểm tra sao kê ngân hàng Give.vn",
      description: "Công cụ đọc & đối soát sao kê ngân hàng 100% trên trình duyệt.",
      applicationCategory: "FinanceApplication",
    })

    expect(result).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "WebApplication",
      "@id": "https://give.vn/kiem-tra-sao-ke#webapp",
      name: "Thử đọc & đối soát sao kê ngân hàng trong 5 giây",
      alternateName: "Kiểm tra sao kê ngân hàng Give.vn",
      url: "https://give.vn/kiem-tra-sao-ke",
      applicationCategory: "FinanceApplication",
      operatingSystem: "Any",
      inLanguage: "vi",
      isAccessibleForFree: true,
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "VND",
      },
      description: "Công cụ đọc & đối soát sao kê ngân hàng 100% trên trình duyệt.",
      publisher: {
        "@type": "Organization",
        name: "Give",
        url: "https://give.vn",
      },
    })
  })

  it("masks Decree-13 PII, strips path queries/hashes, escapes via safeJsonLd, and defaults optional fields cleanly", () => {
    const result = buildWebApplicationJsonLd({
      path: "du-toan/?phone=0912345678#section",
      name: '  Lập dự toán 0912345678 </script><script>alert("xss")</script>  ',
      alternateName: "   ",
      description: "Liên hệ donor@example.com hoặc STK 19036888999012, CCCD 079203001234.",
    })

    expect(result).toStrictEqual({
      "@context": "https://schema.org",
      "@type": "WebApplication",
      "@id": "https://give.vn/du-toan#webapp",
      name: 'Lập dự toán ••••678 </script><script>alert("xss")</script>',
      url: "https://give.vn/du-toan",
      applicationCategory: "UtilitiesApplication",
      operatingSystem: "Any",
      inLanguage: "vi",
      isAccessibleForFree: true,
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "VND",
      },
      description: "Liên hệ [đã ẩn email theo NĐ 13] hoặc STK ••••9012, CCCD ••••1234.",
      publisher: {
        "@type": "Organization",
        name: "Give",
        url: "https://give.vn",
      },
    })

    const serialized = safeJsonLd(result)
    expect(serialized).not.toContain("<script>")
    expect(serialized).not.toContain("0912345678")
    expect(serialized).not.toContain("donor@example.com")
    expect(serialized).not.toContain("19036888999012")
    expect(serialized).not.toContain("079203001234")
    expect(JSON.parse(serialized)).toStrictEqual(result)
  })

  it("locks origin via sanitizeGiveShareOrigin (falls back to https://give.vn for unsafe/preview/third-party origins while allowing safe *.give.vn)", () => {
    for (const badOrigin of [
      undefined,
      null,
      "",
      "https://www.give.vn",
      "http://localhost:3000",
      "javascript:alert(1)",
      "https://evil.example",
      "https://give-git-feat-metados.vercel.app",
    ]) {
      const result = buildWebApplicationJsonLd({
        origin: badOrigin,
        path: "//nghi-dinh-93/",
        name: "   ",
      })
      expect(result.url, String(badOrigin)).toBe("https://give.vn/nghi-dinh-93")
      expect(result["@id"], String(badOrigin)).toBe("https://give.vn/nghi-dinh-93#webapp")
      expect(result.publisher.url, String(badOrigin)).toBe("https://give.vn")
      expect(result.name, String(badOrigin)).toBe("Công cụ miễn phí trên Give.vn")
    }

    const betaResult = buildWebApplicationJsonLd({
      origin: "https://beta.give.vn",
      path: "/tro-ly",
      name: "Trợ lý AI Give",
    })
    expect(betaResult.url).toBe("https://beta.give.vn/tro-ly")
    expect(betaResult["@id"]).toBe("https://beta.give.vn/tro-ly#webapp")
    expect(betaResult.publisher.url).toBe("https://beta.give.vn")
  })
})

describe("buildStaticWebPageJsonLd (Give v114E, DOS/Give#1539)", () => {
  it("builds WebPage, AboutPage, and ContactPage entities on the canonical origin", () => {
    for (const type of ["WebPage", "AboutPage", "ContactPage"] as const) {
      expect(
        buildStaticWebPageJsonLd({
          origin: "https://give.vn/ignored",
          type,
          path: "/gioi-thieu",
          name: "Giới thiệu Give",
          description: "Nền tảng gây quỹ minh bạch.",
        })
      ).toStrictEqual({
        "@context": "https://schema.org",
        "@type": type,
        name: "Giới thiệu Give",
        description: "Nền tảng gây quỹ minh bạch.",
        url: "https://give.vn/gioi-thieu",
        inLanguage: "vi",
        isPartOf: { "@type": "WebSite", name: "Give", url: "https://give.vn" },
        publisher: { "@type": "Organization", name: "Give", url: "https://give.vn" },
      })
    }
    expect(buildStaticWebPageJsonLd({ origin: "https://give.vn", path: "/x", name: "X" })?.["@type"]).toBe("WebPage")
  })

  it("returns null when the origin is unset or invalid, or the name is empty", () => {
    for (const origin of [undefined, null, "", "   ", "not a url", "javascript:alert(1)", "ftp://give.vn"]) {
      expect(canonicalJsonLdOrigin(origin), String(origin)).toBeUndefined()
      expect(buildStaticWebPageJsonLd({ origin, path: "/lien-he", name: "Liên hệ" }), String(origin)).toBeNull()
    }
    expect(buildStaticWebPageJsonLd({ origin: "https://give.vn", path: "/lien-he", name: " \n " })).toBeNull()
  })

  it("locks other origins to give.vn and keeps safe *.give.vn subdomains", () => {
    for (const origin of ["https://www.give.vn", "https://evil.example", "https://give-git-x-metados.vercel.app"]) {
      expect(canonicalJsonLdOrigin(origin), origin).toBe("https://give.vn")
    }
    expect(canonicalJsonLdOrigin("https://beta.give.vn")).toBe("https://beta.give.vn")
  })

  it("masks PII and serializes safely, omitting an empty description", () => {
    const result = buildStaticWebPageJsonLd({
      origin: "https://give.vn",
      path: "//lien-he",
      name: "Liên hệ 0912345678 </script>\u2028",
      description: "  ",
    })
    expect(result).not.toHaveProperty("description")
    expect(result?.url).toBe("https://give.vn/lien-he")
    const serialized = safeJsonLd(result)
    expect(serialized).not.toContain("0912345678")
    expect(serialized).not.toContain("</script>")
    expect(serialized).not.toContain("\u2028")
    expect(JSON.parse(serialized)).toStrictEqual(result)
  })
})
