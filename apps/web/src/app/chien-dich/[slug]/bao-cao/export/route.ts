import { NextResponse, type NextRequest } from "next/server"

import { siteOrigin } from "@/lib/auth/origin"
import {
  buildDecree93DossierFiles,
  DECREE_93_DOSSIER_FILES,
  decree93DossierZipFilename,
} from "@/lib/decree-93-dossier-files"
import { DECREE_93_MAX_SLUG_LENGTH, DECREE_93_PRIVACY_NOTICE, sanitizeDecree93Origin } from "@/lib/decree-93-report"
import {
  buildDossierManifest,
  DOSSIER_MANIFEST_FILENAME,
  DOSSIER_MANIFEST_SCHEMA_VERSION,
} from "@/lib/dossier-manifest"
import { SLUG_PATTERN } from "@/lib/slug"
import { dbAs } from "@/lib/supabase"
import { buildZipStore } from "@/lib/zip-store"
import { loadPublicDecree93ReportData } from "@/server/decree-93-report/loader"
import { loadPublicStatementCsvSnapshot } from "@/server/decree-93-report/statement-snapshot"

export const dynamic = "force-dynamic"

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
}

function emptyStatus(status: number) {
  return new NextResponse(null, { status, headers: NO_STORE_HEADERS })
}

/**
 * Anonymous, CDN-cacheable Decree 93/2021 public dossier `.zip` export
 * (`GET /chien-dich/[slug]/bao-cao/export`, DOS/Give#708).
 *
 * Security, privacy & money invariants:
 * - Reads strictly through the anonymous `dbAs()` client — ZERO `dbService()`,
 *   ZERO `cookies()`, ZERO `Set-Cookie`, ZERO authenticated user context.
 * - Fails closed with HTTP 404 (`Cache-Control: no-store`) on invalid slugs
 *   (`SLUG_PATTERN`, length <= 80), missing or non-public campaigns, or
 *   unavailable public totals.
 * - Fails closed with HTTP 503 (`Cache-Control: no-store`) on transient DB or
 *   archive-assembly failures — never serves a partial or empty `.zip`.
 * - Packages a single deterministic snapshot (`01-tom-tat-nghi-dinh-93.json`,
 *   `02-bao-cao-minh-bach.md`, `03-sao-ke-cong-khai.csv`,
 *   `04-phan-bo-giai-ngan.csv`, conditional `05-bao-cao-tong-ket.md`,
 *   `README.txt`, and Web Crypto SHA-256 `MANIFEST.txt`) via PKZIP STORE.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (
    typeof slug !== "string" ||
    slug.length === 0 ||
    slug.length > DECREE_93_MAX_SLUG_LENGTH ||
    !SLUG_PATTERN.test(slug)
  ) {
    return emptyStatus(404)
  }

  try {
    const resolvedOrigin = sanitizeDecree93Origin(siteOrigin())
    const now = new Date()

    const report = await loadPublicDecree93ReportData(slug, { origin: resolvedOrigin, now })
    if (!report) return emptyStatus(404)

    const db = dbAs()
    const statementSnapshot = await loadPublicStatementCsvSnapshot(db, report.dossier.campaignId)

    const textFiles = buildDecree93DossierFiles({
      dossier: report.dossier,
      bigIntLedger: report.bigIntLedger,
      reportUrl: report.verificationQrs.report.url,
      statementUrl: report.verificationQrs.statement.url,
      verifyUrl: `${resolvedOrigin}/minh-bach#kiem-chung-ho-so`,
      statementExport: {
        exportedRowCount: statementSnapshot.exportedRowCount,
        maxRows: statementSnapshot.maxRows,
        truncated: statementSnapshot.truncated,
      },
    })

    const dossierFiles = [
      ...textFiles,
      {
        name: DECREE_93_DOSSIER_FILES.STATEMENT_CSV,
        content: statementSnapshot.csv,
      },
    ]

    const manifest = await buildDossierManifest(dossierFiles, {
      campaignSlug: report.dossier.slug,
      generatedAtIso: report.dossier.generatedAtIso,
      origin: resolvedOrigin,
      schemaVersion: DOSSIER_MANIFEST_SCHEMA_VERSION,
      privacyNotice: DECREE_93_PRIVACY_NOTICE,
    })

    const zipBytes = buildZipStore(
      [
        ...dossierFiles,
        {
          name: DOSSIER_MANIFEST_FILENAME,
          content: manifest.manifestText,
        },
      ],
      { modifiedAtIso: report.dossier.generatedAtIso }
    )

    const zipFilename = decree93DossierZipFilename(report.dossier.slug, report.dossier.generatedAtIso)
    const headers: Record<string, string> = {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${zipFilename}"`,
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Dossier-Manifest-Sha256": manifest.manifestSha256,
    }
    if (statementSnapshot.truncated) {
      headers["X-Statement-Truncated"] = "true"
    }

    return new NextResponse(zipBytes, { status: 200, headers })
  } catch (error) {
    const { code, message } = (error ?? {}) as { code?: string; message?: string }
    console.error("decree 93 dossier export failed", code, message)
    return emptyStatus(503)
  }
}
