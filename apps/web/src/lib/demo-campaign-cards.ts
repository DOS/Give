/**
 * Lightweight card-summary dataset (~2 KB) for `SampleShowcaseStrip` and
 * `SampleCampaignCard` on `/` and `/chien-dich` (DOS/Give#776).
 *
 * Keeps the 82.6 KB full `demo-campaign.ts` ledger/milestone/dossier dataset out
 * of the homepage client JS bundle while staying field-for-field identical to
 * `SAMPLE_CAMPAIGNS` (enforced by `demo-campaign-cards.test.ts`).
 */

export type DemoCampaignType = "give" | "back"

export type DemoProjectSlug =
  | "nuoc-sach-ban-may"
  | "bua-com-vung-cao"
  | "nhip-cau-dan-sinh"
  | "anh-sang-hoc-duong"
  | "ky-su-dai-viet"
  | "lang-gom-cham"

export interface DemoCampaignCardOverview {
  slug: DemoProjectSlug
  type: DemoCampaignType
  shortTitle: string
  organizerName: string
  badgeHighlight: string
  daysRemainingLabel: string
  hasSponsorMatch: boolean
  goalVnd: number
  totalResourcesVnd: number
  supportersCount: number
}

export interface DemoCampaignCardDataset {
  overview: DemoCampaignCardOverview
}

export const SAMPLE_CAMPAIGN_CARDS: readonly DemoCampaignCardDataset[] = [
  {
    overview: {
      slug: "nuoc-sach-ban-may",
      type: "give",
      shortTitle: "Nước sạch Vùng cao Bản Mây (Dự án mẫu)",
      organizerName: "Quỹ Bản Mây",
      badgeHighlight: "CSR 1:1 đối ứng · Hồ sơ NĐ93",
      daysRemainingLabel: "Đến 30/11/2026",
      hasSponsorMatch: true,
      goalVnd: 300_000_000,
      totalResourcesVnd: 300_000_000,
      supportersCount: 8,
    },
  },
  {
    overview: {
      slug: "bua-com-vung-cao",
      type: "give",
      shortTitle: "Bữa cơm dinh dưỡng cho 120 em nhỏ Mường Tè (Dự án mẫu)",
      organizerName: "Quỹ Trò Nghèo Vùng Cao",
      badgeHighlight: "Sao kê tự động",
      daysRemainingLabel: "Đến 20/12/2026",
      hasSponsorMatch: false,
      goalVnd: 150_000_000,
      totalResourcesVnd: 125_000_000,
      supportersCount: 46,
    },
  },
  {
    overview: {
      slug: "nhip-cau-dan-sinh",
      type: "give",
      shortTitle: "Cầu treo dân sinh vượt suối Bản Nậm Păm (Dự án mẫu)",
      organizerName: "Hội Cựu Sinh Viên Xây Cầu",
      badgeHighlight: "CSR 1:1 · 3 mốc giải ngân",
      daysRemainingLabel: "Đến 15/12/2026",
      hasSponsorMatch: true,
      goalVnd: 350_000_000,
      totalResourcesVnd: 315_000_000,
      supportersCount: 94,
    },
  },
  {
    overview: {
      slug: "anh-sang-hoc-duong",
      type: "give",
      shortTitle: "Ánh sáng học đường: Phẫu thuật mắt cho trẻ em vùng sâu (Dự án mẫu)",
      organizerName: "Quỹ Y Tế Cộng Đồng",
      badgeHighlight: "Đã tổng kết NĐ93",
      daysRemainingLabel: "Đã kết thúc",
      hasSponsorMatch: false,
      goalVnd: 180_000_000,
      totalResourcesVnd: 180_000_000,
      supportersCount: 112,
    },
  },
  {
    overview: {
      slug: "ky-su-dai-viet",
      type: "back",
      shortTitle: "Kỳ Sử Đại Việt — Boardgame lịch sử tương tác thời Trần (Dự án mẫu)",
      organizerName: "Nhóm Tác Giả Sử Ký Trẻ",
      badgeHighlight: "3 gói quà tri ân",
      daysRemainingLabel: "Đến 10/12/2026",
      hasSponsorMatch: false,
      goalVnd: 120_000_000,
      totalResourcesVnd: 138_000_000,
      supportersCount: 165,
    },
  },
  {
    overview: {
      slug: "lang-gom-cham",
      type: "back",
      shortTitle: "Phim tài liệu 4K: Lửa Lò Gốm Chăm Bàu Trúc (Dự án mẫu)",
      organizerName: "Xưởng Phim Tài Liệu Độc Lập",
      badgeHighlight: "2 gói đồng hành",
      daysRemainingLabel: "Đến 25/12/2026",
      hasSponsorMatch: false,
      goalVnd: 80_000_000,
      totalResourcesVnd: 64_000_000,
      supportersCount: 78,
    },
  },
] as const

export function demoCampaignHref(slug: DemoProjectSlug): string {
  return `/trai-nghiem/${encodeURIComponent(slug)}`
}

export interface SampleCampaignCardFilter {
  type?: DemoCampaignType | "all" | null
}

export function filterSampleCampaignCards(options: SampleCampaignCardFilter = {}): DemoCampaignCardDataset[] {
  const { type = null } = options
  return SAMPLE_CAMPAIGN_CARDS.filter((item) => {
    if (type && type !== "all" && item.overview.type !== type) return false
    return true
  })
}
