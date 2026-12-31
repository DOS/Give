import { describe, expect, it } from "vitest"

import type { OrganizerDirectoryEntry, OrganizerDirectorySnapshot } from "@/lib/organizer-directory"
import {
  buildOrganizerDirectoryCsv,
  buildOrganizerDirectoryJsonPayload,
  formatVietnamIsoDate,
  ORGANIZER_DIRECTORY_CSV_HEADERS,
  ORGANIZER_DIRECTORY_EXPORT_CACHE_CONTROL,
  ORGANIZER_DIRECTORY_EXPORT_LIMIT,
  ORGANIZER_DIRECTORY_EXPORT_SCHEMA_VERSION,
  organizerDirectoryCsvFilename,
  resolveOrganizerDirectoryGeneratedAt,
} from "@/lib/organizer-directory-export"

function makeEntry(overrides: Partial<OrganizerDirectoryEntry> = {}): OrganizerDirectoryEntry {
  return {
    handle: "quy-ban-may",
    displayName: "Quỹ Bản Mây",
    kind: "organization",
    verificationStatus: "verified",
    publicCampaignCount: 3,
    liveCampaignCount: 1,
    completedCampaignCount: 2,
    giveCampaignCount: 2,
    backCampaignCount: 1,
    totalVerifiedRaisedVnd: 150_000_000,
    totalDisbursedVnd: 100_000_000,
    totalExplainedOutVnd: 100_000_000,
    totalUnexplainedOutCount: 0,
    disbursementsExplainedPercent: 100,
    publishedImpactReportCount: 2,
    totalContributorsCount: 85,
    excludedNonVndCampaignCount: 0,
    ...overrides,
  }
}

describe("organizer-directory-export (Give v120C, DOS/Give#1602)", () => {
  it("exports schema 1.0, CDN cache, and 5,000-campaign limit constants", () => {
    expect(ORGANIZER_DIRECTORY_EXPORT_SCHEMA_VERSION).toBe("1.0")
    expect(ORGANIZER_DIRECTORY_EXPORT_CACHE_CONTROL).toBe("public, s-maxage=300, stale-while-revalidate=600")
    expect(ORGANIZER_DIRECTORY_EXPORT_LIMIT).toBe(5000)
  })

  it("formats Vietnam UTC+7 ISO dates and CSV filenames accurately across midnight boundaries", () => {
    // 2026-12-31T18:30:00Z is 2027-01-01T01:30:00+07:00
    expect(formatVietnamIsoDate("2026-12-31T18:30:00.000Z")).toBe("2027-01-01")
    expect(organizerDirectoryCsvFilename("2026-12-31T18:30:00.000Z")).toBe("give-nguoi-to-chuc-2027-01-01.csv")
    expect(organizerDirectoryCsvFilename(new Date("2026-12-31T10:00:00.000Z"))).toBe(
      "give-nguoi-to-chuc-2026-12-31.csv"
    )
  })

  it("builds schema 1.0 JSON payload with honest summary math, truncated flag, and zero PII/internal fields", () => {
    const entryWithExtra = {
      ...makeEntry(),
      organizer_id: "secret-org-id",
      legal_name: "Legal Secret Name",
      phone: "0901234567",
      email: "secret@example.org",
    } as OrganizerDirectoryEntry

    const snapshot: OrganizerDirectorySnapshot = {
      organizers: [
        entryWithExtra,
        makeEntry({
          handle: "minh-anh",
          displayName: "Minh Anh",
          kind: "individual",
          verificationStatus: "unverified",
          publicCampaignCount: 2,
          liveCampaignCount: 0,
          completedCampaignCount: 1,
          giveCampaignCount: 2,
          backCampaignCount: 0,
          totalVerifiedRaisedVnd: 50_000_000,
          totalDisbursedVnd: 40_000_000,
          totalExplainedOutVnd: 40_000_000,
          totalUnexplainedOutCount: 1, // forces cap at 99% on both entry & summary
          disbursementsExplainedPercent: 100, // stale/wrong input must be recomputed honestly
          publishedImpactReportCount: 0,
          totalContributorsCount: 15,
          excludedNonVndCampaignCount: 1,
        }),
        makeEntry({
          handle: "INVALID HANDLE",
          displayName: "Should Be Filtered",
        }),
      ],
      scannedCampaignCount: 5000,
      excludedNonVndCampaignCount: 2,
      isTruncated: true,
    }

    const payload = buildOrganizerDirectoryJsonPayload(snapshot, {
      generatedAt: "2026-12-31T11:00:00.000Z",
    })

    expect(payload.schema_version).toBe("1.0")
    expect(payload.generated_at).toBe("2026-12-31T11:00:00.000Z")
    expect(payload.source).toBe("give.public_campaigns")
    expect(payload.currency).toBe("VND")
    expect(payload.limit).toBe(5000)
    expect(payload.scanned_campaign_count).toBe(5000)
    expect(payload.excluded_non_vnd_campaign_count).toBe(2)
    expect(payload.truncated).toBe(true)
    expect(payload.methodology).toMatchObject({
      zero_custody: true,
      pii_included: false,
    })

    expect(payload.summary).toEqual({
      organizer_count: 2,
      verified_organizer_count: 1,
      organization_count: 1,
      individual_count: 1,
      live_organizer_count: 1,
      total_public_campaign_count: 5,
      total_live_campaign_count: 1,
      total_verified_raised_vnd: 200_000_000,
      total_disbursed_vnd: 140_000_000,
      total_explained_out_vnd: 140_000_000,
      total_unexplained_out_count: 1,
      disbursements_explained_percent: 99,
      total_published_impact_report_count: 2,
      total_contributors_count: 100,
      excluded_non_vnd_campaign_count: 2,
    })

    expect(payload.organizers).toHaveLength(2)
    expect(payload.organizers[0]).toMatchObject({
      handle: "quy-ban-may",
      profile_path: "/u/quy-ban-may",
      disbursements_explained_percent: 100,
    })
    expect(payload.organizers[1]).toMatchObject({
      handle: "minh-anh",
      profile_path: "/u/minh-anh",
      disbursements_explained_percent: 99,
    })

    const raw = JSON.stringify(payload)
    expect(raw).not.toContain("organizer_id")
    expect(raw).not.toContain("secret-org-id")
    expect(raw).not.toContain("legal_name")
    expect(raw).not.toContain("Legal Secret Name")
    expect(raw).not.toContain("phone")
    expect(raw).not.toContain("0901234567")
    expect(raw).not.toContain("email")
    expect(raw).not.toContain("secret@example.org")
    expect(raw).not.toContain("Should Be Filtered")
  })

  it("returns null disbursements_explained_percent when total disbursed VND is 0", () => {
    const payload = buildOrganizerDirectoryJsonPayload(
      {
        organizers: [
          makeEntry({
            totalDisbursedVnd: 0,
            totalExplainedOutVnd: 0,
            totalUnexplainedOutCount: 0,
            disbursementsExplainedPercent: null,
          }),
        ],
        scannedCampaignCount: 1,
        excludedNonVndCampaignCount: 0,
        isTruncated: false,
      },
      { generatedAt: "2026-12-31T11:00:00.000Z" }
    )

    expect(payload.summary.disbursements_explained_percent).toBeNull()
    expect(payload.organizers[0]?.disbursements_explained_percent).toBeNull()
  })

  it("serializes DDE-safe UTF-8 BOM RFC-4180 CSV with Vietnamese headers and filters non-navigable handles", () => {
    const snapshot: OrganizerDirectorySnapshot = {
      organizers: [
        makeEntry({
          handle: "quy-formula",
          displayName: '=CMD|" /C calc"!A0',
          totalDisbursedVnd: 0,
          totalExplainedOutVnd: 0,
          disbursementsExplainedPercent: null,
        }),
        makeEntry({
          handle: "quy-plus",
          displayName: "+1+1, Quỹ Ánh Dương",
          totalUnexplainedOutCount: 2,
          totalDisbursedVnd: 10_000_000,
          totalExplainedOutVnd: 10_000_000,
        }),
        makeEntry({
          handle: "quy-at",
          displayName: " \t@SUM(A1)",
        }),
        makeEntry({
          handle: "admin", // reserved handle
          displayName: "Reserved Admin",
        }),
      ],
      scannedCampaignCount: 4,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
    }

    const csv = buildOrganizerDirectoryCsv(snapshot)
    expect(csv.startsWith("\uFEFF")).toBe(true)

    const lines = csv.slice(1).split("\r\n")
    expect(lines).toHaveLength(4)
    expect(lines[0]).toBe(ORGANIZER_DIRECTORY_CSV_HEADERS.join(","))
    expect(lines[1]).toContain('"\'=CMD|"" /C calc""!A0"')
    expect(lines[1]).toContain(",0,0,0,,2,85,0")
    expect(lines[2]).toContain('"\'+1+1, Quỹ Ánh Dương"')
    expect(lines[2]).toContain(",10000000,10000000,2,99,")
    expect(lines[3]).toContain("'@SUM(A1)")
    expect(csv).not.toContain("Reserved Admin")
  })

  it("reuses snapshot.generatedAt, sanitizes organizer display names/handles via embed guards, and strips phone numbers / spoofed verification claims (DOS/Give#1612)", () => {
    const snapshot: OrganizerDirectorySnapshot = {
      organizers: [
        makeEntry({
          handle: "quy-an-toan",
          displayName: "Quỹ Ánh Sáng 0901234567 (Đã xác minh)",
          verificationStatus: "unverified",
        }),
        makeEntry({
          handle: "quy-0901-234-567",
          displayName: "Handle có số điện thoại",
        }),
        makeEntry({
          handle: "0901234567",
          displayName: "Handle là số điện thoại",
        }),
      ],
      scannedCampaignCount: 3,
      excludedNonVndCampaignCount: 0,
      isTruncated: false,
      generatedAt: "2026-12-31T12:34:56.000Z",
    }

    const payload = buildOrganizerDirectoryJsonPayload(snapshot)
    expect(payload.generated_at).toBe("2026-12-31T12:34:56.000Z")
    expect(resolveOrganizerDirectoryGeneratedAt(snapshot)).toBe("2026-12-31T12:34:56.000Z")
    expect(resolveOrganizerDirectoryGeneratedAt(snapshot, { generatedAt: "2027-01-01T00:00:00.000Z" })).toBe(
      "2027-01-01T00:00:00.000Z"
    )
    expect(organizerDirectoryCsvFilename(resolveOrganizerDirectoryGeneratedAt(snapshot))).toBe(
      "give-nguoi-to-chuc-2026-12-31.csv"
    )
    expect(payload.organizers).toHaveLength(1)
    expect(payload.organizers[0]?.handle).toBe("quy-an-toan")
    expect(payload.organizers[0]?.display_name).toBe("Quỹ Ánh Sáng")
    const rawJson = JSON.stringify(payload)
    expect(rawJson).not.toContain("0901234567")
    expect(rawJson).not.toContain("0901-234-567")
    expect(rawJson).not.toContain("Đã xác minh")

    const csv = buildOrganizerDirectoryCsv(snapshot)
    expect(csv).toContain("quy-an-toan,Quỹ Ánh Sáng,")
    expect(csv).not.toContain("0901234567")
    expect(csv).not.toContain("0901-234-567")
    expect(csv).not.toContain("Đã xác minh")
  })
})
