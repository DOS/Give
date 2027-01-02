import type { CampaignTemplateId } from "./campaign-templates"
import type { CampaignType } from "./campaigns"
import type { DemoProjectSlug } from "./demo-campaign-cards"

export type CampaignStarterTemplateId =
  | "vn_boardgame_book"
  | "vn_hardware_craft"
  | "vn_film_music_event"
  | "vn_indie_game_saas"
  | "vn_ocop_sustainable"
  | "creative_community_project"
  | "highland_meals_scholarship"
  | "medical_hardship_support"
  | "disaster_emergency_relief"

export interface CampaignStarterTemplate {
  id: CampaignStarterTemplateId
  /** Concise scannable label for the Step 1 starter strip button. */
  label: string
  /** Single-line plain-Vietnamese description of the scenario. */
  shortDescription: string
  /** Matching Give campaign type (`give` = charity, `back` = creative/community project). */
  type: CampaignType
  /** Matching curated server template ID for Step 2 draft creation and starter FAQs. */
  campaignTemplateId: Exclude<CampaignTemplateId, "blank">
  /** Matching category slug for live DraftCampaignCardPreview badge, or null when no exact badge label exists. */
  categorySlug: string | null
  /** Plain-Vietnamese starter title (5–120 chars, bracketed placeholders, zero PII). */
  title: string
  /** Plain-Vietnamese short summary (<= 200 chars, bracketed placeholders, zero PII). */
  summary: string
  /** Structured Markdown story outline with budget/milestone placeholders and zero PII. */
  story: string
  /** Suggested whole-VND goal amount (>= MIN_GOAL). */
  goalAmount: number
  /** Suggested campaign duration in days. */
  durationDays: number
}

export interface UserDraftContentInput {
  title?: string | null
  summary?: string | null
  story?: string | null
  goalVnd?: number | null
}

/**
 * Real-world Vietnamese starter templates for 1-click 5-minute campaign drafting
 * on Step 1 of `/tao-chien-dich` (Give v103C, DOS/Give#1413; expanded crowdfunding-first
 * in Give v139A, DOS/Give#1808).
 *
 * Crowdfunding (`back`) templates appear first, followed by charity (`give`) templates
 * so existing `?template=` deep links remain backward-compatible.
 * Pure client-safe data module (zero `zod`, zero server imports, zero PII).
 */
export const CAMPAIGN_STARTER_TEMPLATES: readonly CampaignStarterTemplate[] = [
  {
    id: "vn_boardgame_book",
    label: "Boardgame / Truyện tranh / Sách in",
    shortDescription: "Xuất bản boardgame, truyện tranh, sách in hoặc artbook Việt.",
    type: "back",
    campaignTemplateId: "creative_product",
    categorySlug: null,
    title: "[Tên tác phẩm]: In ấn và ra mắt cùng cộng đồng tại [Tên địa phương]",
    summary:
      "Gọi vốn xuất bản [Tên tác phẩm] (boardgame / truyện tranh / sách in) tại [Tên địa phương], chỉ thu tiền khi đạt 100% mục tiêu.",
    story: [
      "## Ý tưởng tác phẩm và điểm nổi bật",
      "",
      "[Giới thiệu cốt truyện, cơ chế chơi hoặc nội dung sách, cùng đối tượng độc giả/người chơi mà [Tên tác phẩm] hướng tới.]",
      "",
      "## Lộ trình in ấn, giao quà và dự toán ngân sách",
      "",
      "- Mốc 1: Hoàn thiện bản thảo, minh họa và bản in thử ([Tháng/Năm]): [Điền số tiền] ₫",
      "- Mốc 2: Đặt in hàng loạt, kiểm định giấy/thành phần và đóng gói tại [Tên địa phương]: [Điền số tiền] ₫",
      "- Mốc 3: Gửi quà tri ân, bản đặc biệt và báo cáo tổng kết ([Tháng/Năm]): [Điền số tiền] ₫",
      "",
      "## Rủi ro và cam kết minh bạch với người ủng hộ",
      "",
      "Dự án áp dụng mô hình đạt 100% mục tiêu mới thu tiền; nếu chưa đạt mục tiêu khi hết hạn, mọi cam kết sẽ tự động hủy. Nhóm sẽ công khai tiến độ làm việc với nhà in, sao kê đối soát và phương án dự phòng khi [trễ tiến độ in ấn hoặc vận chuyển].",
    ].join("\n"),
    goalAmount: 60_000_000,
    durationDays: 45,
  },
  {
    id: "vn_hardware_craft",
    label: "Phần cứng / Phụ kiện công nghệ / Thủ công",
    shortDescription: "Thiết bị công nghệ, phụ kiện sáng tạo hoặc sản phẩm thủ công.",
    type: "back",
    campaignTemplateId: "creative_product",
    categorySlug: "technology",
    title: "[Tên sản phẩm]: Sản xuất lô đầu tiên tại [Tên địa phương]",
    summary:
      "Gọi vốn sản xuất lô đầu tiên cho [Tên sản phẩm] thiết kế tại [Tên địa phương], chỉ thu tiền khi đạt 100% mục tiêu.",
    story: [
      "## Vấn đề sản phẩm giải quyết và nguyên mẫu hiện tại",
      "",
      "[Mô tả công năng cốt lõi của [Tên sản phẩm], chất liệu/linh kiện nổi bật và trạng thái nguyên mẫu (prototype) đã thử nghiệm.]",
      "",
      "## Lộ trình chế tác và dự toán ngân sách",
      "",
      "- Mốc 1: Hoàn thiện khuôn mẫu, chọn xưởng và đặt linh kiện/vật liệu ([Tháng/Năm]): [Điền số tiền] ₫",
      "- Mốc 2: Sản xuất lô đầu tiên và kiểm tra chất lượng tại [Tên địa phương]: [Điền số tiền] ₫",
      "- Mốc 3: Đóng gói, bàn giao quà đặt sớm và hỗ trợ bảo hành ([Tháng/Năm]): [Điền số tiền] ₫",
      "",
      "## Rủi ro và cam kết minh bạch với người ủng hộ",
      "",
      "Dự án áp dụng mô hình đạt 100% mục tiêu mới thu tiền; nếu chưa đạt mục tiêu khi hết hạn, mọi cam kết sẽ tự động hủy. Đội ngũ cập nhật ảnh thực tế từ xưởng, sao kê đối soát và kế hoạch dự phòng cho [biến động nguồn cung linh kiện hoặc vật liệu].",
    ].join("\n"),
    goalAmount: 120_000_000,
    durationDays: 45,
  },
  {
    id: "vn_film_music_event",
    label: "Phim độc lập / Âm nhạc / Sự kiện cộng đồng",
    shortDescription: "Phim ngắn, album độc lập, đêm nhạc hoặc sự kiện cộng đồng.",
    type: "back",
    campaignTemplateId: "creative_product",
    categorySlug: null,
    title: "[Tên dự án]: Sản xuất và tổ chức tại [Tên địa phương]",
    summary:
      "Đồng hành sản xuất [phim ngắn / album / sự kiện cộng đồng] tại [Tên địa phương], chỉ thu tiền khi đạt 100% mục tiêu.",
    story: [
      "## Câu chuyện nghệ thuật và giá trị kết nối cộng đồng",
      "",
      "[Chia sẻ chủ đề chính của [Tên dự án], đội ngũ thực hiện và trải nghiệm mà khán giả sẽ nhận được khi tham dự hoặc sở hữu ấn phẩm.]",
      "",
      "## Lộ trình sản xuất, tổ chức và dự toán",
      "",
      "- Mốc 1: Tiền kỳ, kịch bản, thu âm hoặc chuẩn bị địa điểm tại [Tên địa phương]: [Điền số tiền] ₫",
      "- Mốc 2: Ghi hình, hậu kỳ, thiết bị âm thanh ánh sáng và vận hành sự kiện: [Điền số tiền] ₫",
      "- Mốc 3: Tổ chức suất chiếu / đêm nhạc và gửi quà tri ân cho người đồng hành: [Điền số tiền] ₫",
      "",
      "## Rủi ro và cam kết minh bạch với người ủng hộ",
      "",
      "Dự án áp dụng mô hình đạt 100% mục tiêu mới thu tiền; nếu chưa đạt mục tiêu khi hết hạn, mọi cam kết sẽ tự động hủy. Chúng tôi công khai sao kê chi tiêu, lịch trình thực hiện và phương án dời lịch hoặc hoàn trả nếu [thay đổi thời tiết hoặc địa điểm].",
    ].join("\n"),
    goalAmount: 80_000_000,
    durationDays: 30,
  },
  {
    id: "vn_indie_game_saas",
    label: "Indie Game / Phần mềm / SaaS Việt",
    shortDescription: "Trò chơi độc lập, ứng dụng hữu ích hoặc phần mềm do đội Việt làm.",
    type: "back",
    campaignTemplateId: "creative_product",
    categorySlug: "technology",
    title: "[Tên sản phẩm]: Phát triển bản cộng đồng từ [Tên địa phương]",
    summary:
      "Gọi vốn hoàn thiện [Indie Game / ứng dụng / SaaS] do nhóm tại [Tên địa phương] phát triển, chỉ thu tiền khi đạt 100% mục tiêu.",
    story: [
      "## Sản phẩm đang xây dựng và điểm khác biệt",
      "",
      "[Giới thiệu trải nghiệm chơi thử (demo) hoặc tính năng cốt lõi của [Tên sản phẩm], nhóm người dùng đầu tiên và lý do bạn cần cộng đồng đồng hành.]",
      "",
      "## Lộ trình phát hành và dự toán ngân sách",
      "",
      "- Mốc 1: Hoàn thiện bản thử nghiệm sớm (Early Access / Beta) cho người ủng hộ: [Điền số tiền] ₫",
      "- Mốc 2: Thiết kế đồ họa, âm thanh, máy chủ và kiểm thử bảo mật ([Tháng/Năm]): [Điền số tiền] ₫",
      "- Mốc 3: Phát hành chính thức phiên bản 1.0 và gửi mã kích hoạt quà tri ân: [Điền số tiền] ₫",
      "",
      "## Rủi ro và cam kết minh bạch với người ủng hộ",
      "",
      "Dự án áp dụng mô hình đạt 100% mục tiêu mới thu tiền; nếu chưa đạt mục tiêu khi hết hạn, mọi cam kết sẽ tự động hủy. Đội ngũ đăng nhật ký phát triển định kỳ, sao kê đối soát và thông báo sớm nếu [phạm vi tính năng hoặc ngày ra mắt cần điều chỉnh].",
    ].join("\n"),
    goalAmount: 100_000_000,
    durationDays: 45,
  },
  {
    id: "vn_ocop_sustainable",
    label: "Đặc sản địa phương / Nông sản OCOP / Thời trang bền vững",
    shortDescription: "Đặc sản vùng miền, nông sản sạch OCOP hoặc thời trang bền vững.",
    type: "back",
    campaignTemplateId: "creative_product",
    categorySlug: null,
    title: "[Tên sản phẩm]: Ra mắt mùa vụ bền vững tại [Tên địa phương]",
    summary:
      "Đặt trước [đặc sản / nông sản OCOP / sản phẩm bền vững] từ [Tên địa phương], chỉ thu tiền khi đạt 100% mục tiêu.",
    story: [
      "## Nguồn gốc nguyên liệu và câu chuyện người làm",
      "",
      "[Giới thiệu vùng nguyên liệu, quy trình canh tác hoặc may mặc bền vững tại [Tên địa phương], cùng chứng nhận chất lượng (nếu có).]",
      "",
      "## Kế hoạch thu hoạch, sản xuất và dự toán",
      "",
      "- Mốc 1: Thu mua nguyên liệu trực tiếp từ hộ dân / xưởng tại [Tên địa phương]: [Điền số tiền] ₫",
      "- Mốc 2: Chế biến, kiểm tra chất lượng và bao bì thân thiện môi trường: [Điền số tiền] ₫",
      "- Mốc 3: Đóng gói, giao lô hàng đầu tiên tới người ủng hộ ([Tháng/Năm]): [Điền số tiền] ₫",
      "",
      "## Rủi ro và cam kết minh bạch với người ủng hộ",
      "",
      "Dự án áp dụng mô hình đạt 100% mục tiêu mới thu tiền; nếu chưa đạt mục tiêu khi hết hạn, mọi cam kết sẽ tự động hủy. Chúng tôi công khai sao kê chi tiêu, nhật ký mùa vụ/sản xuất và phương án xử lý khi [thời tiết ảnh hưởng sản lượng hoặc lịch giao hàng].",
    ].join("\n"),
    goalAmount: 70_000_000,
    durationDays: 30,
  },
  {
    id: "creative_community_project",
    label: "Dự án sáng tạo / Cộng đồng",
    shortDescription: "Sản phẩm sáng tạo, ấn phẩm hoặc sáng kiến cộng đồng.",
    type: "back",
    campaignTemplateId: "creative_product",
    categorySlug: "technology",
    title: "[Tên dự án]: Dự án sáng tạo cộng đồng minh bạch tại [Tên địa phương]",
    summary:
      "Phát triển [Tên sản phẩm / ấn phẩm] dành cho cộng đồng, chỉ thu tiền khi đạt 100% mục tiêu và công khai tiến độ từng mốc sản xuất.",
    story: [
      "## Ý tưởng và giá trị mang lại cho cộng đồng",
      "",
      "[Giới thiệu ngắn gọn về [Tên dự án], vấn đề mà sản phẩm hoặc sáng kiến cộng đồng giải quyết và điểm khác biệt cốt lõi.]",
      "",
      "## Lộ trình thực hiện và dự toán ngân sách",
      "",
      "- Mốc 1: Hoàn thiện thiết kế, nguyên mẫu và kiểm thử cộng đồng ([Tháng/Năm]): [Điền số tiền] ₫",
      "- Mốc 2: Sản xuất đợt đầu và kiểm định chất lượng tại [Tên địa phương]: [Điền số tiền] ₫",
      "- Mốc 3: Đóng gói, bàn giao phần quà tri ân và công bố báo cáo tổng kết ([Tháng/Năm]): [Điền số tiền] ₫",
      "",
      "## Rủi ro và cam kết minh bạch với người đồng hành",
      "",
      "Dự án áp dụng mô hình đạt 100% mục tiêu mới thu tiền; nếu chưa đạt mục tiêu khi hết hạn, mọi cam kết sẽ tự động hủy. Đội ngũ công khai sao kê đối soát, tiến độ từng mốc và phương án dự phòng cho [1–2 rủi ro chính về sản xuất hoặc tiến độ].",
    ].join("\n"),
    goalAmount: 80_000_000,
    durationDays: 45,
  },
  {
    id: "highland_meals_scholarship",
    label: "Học bổng / Bữa cơm vùng cao",
    shortDescription: "Học bổng, bữa cơm bán trú cho trẻ em vùng cao.",
    type: "give",
    campaignTemplateId: "education_community",
    categorySlug: "education-charity",
    title: "Bữa cơm bán trú và học bổng cho [Số em nhỏ] em nhỏ tại [Tên địa phương]",
    summary:
      "Gây quỹ tài trợ bữa cơm bán trú và học bổng cho [Số em nhỏ] học sinh tại [Tên địa phương], đối soát sao kê công khai từng khoản chi.",
    story: [
      "## Hoàn cảnh điểm trường và các em nhỏ",
      "",
      "Tại [Tên địa phương], hiện có [Số em nhỏ] em học sinh mầm non và tiểu học đi học xa nhà, thiếu bữa trưa đủ dinh dưỡng và đồ dùng học tập cơ bản cho năm học [Năm học].",
      "",
      "## Dự toán minh bạch và mốc triển khai",
      "",
      "- Mốc 1: Thực phẩm cho bữa cơm bán trú ([Số tháng] tháng học): [Điền số tiền] ₫",
      "- Mốc 2: Trao [Số suất] suất học bổng, sách vở và áo ấm đầu năm học: [Điền số tiền] ₫",
      "- Vận chuyển và bàn giao trực tiếp tại điểm trường: [Điền số tiền] ₫",
      "",
      "## Cam kết minh bạch theo Nghị định 93/2021",
      "",
      "Toàn bộ tiền ủng hộ chuyển trực tiếp về tài khoản chuyên biệt của chiến dịch và đối soát công khai theo sao kê ngân hàng. Sau mỗi đợt trao tặng, chúng tôi đăng hóa đơn mua hàng, biên bản bàn giao có xác nhận của nhà trường hoặc địa phương (đã che thông tin cá nhân nhạy cảm) tại mục Cập nhật.",
    ].join("\n"),
    goalAmount: 50_000_000,
    durationDays: 30,
  },
  {
    id: "medical_hardship_support",
    label: "Hỗ trợ viện phí / Khó khăn",
    shortDescription: "Viện phí, phẫu thuật cho hoàn cảnh khó khăn.",
    type: "give",
    campaignTemplateId: "medical_emergency",
    categorySlug: "healthcare",
    title: "Chung tay hỗ trợ viện phí điều trị cho [Hoàn cảnh / Bệnh nhi] tại [Tên địa phương]",
    summary:
      "Kêu gọi chung tay hỗ trợ chi phí phẫu thuật, thuốc men và hồi phục cho [Hoàn cảnh / Bệnh nhi] tại [Tên địa phương], công khai đầy đủ hóa đơn viện phí.",
    story: [
      "## Hoàn cảnh hiện tại",
      "",
      "[Mô tả ngắn gọn về hoàn cảnh gia đình tại [Tên địa phương], tình trạng điều trị theo chẩn đoán của bác sĩ và lý do gia đình cần sự chung tay từ cộng đồng (không ghi số điện thoại, số căn cước hay thông tin cá nhân nhạy cảm).]",
      "",
      "## Dự toán viện phí và các mốc chi trả",
      "",
      "- Mốc 1: Tạm ứng viện phí và chi phí phẫu thuật / điều trị chính tại [Tên bệnh viện]: [Điền số tiền] ₫",
      "- Mốc 2: Thuốc men và vật tư y tế ngoài danh mục bảo hiểm y tế: [Điền số tiền] ₫",
      "- Mốc 3: Chi phí tái khám, phục hồi chức năng và chăm sóc thiết yếu: [Điền số tiền] ₫",
      "",
      "## Cam kết minh bạch theo Nghị định 93/2021",
      "",
      "Mọi khoản ủng hộ đi thẳng vào tài khoản nhận tiền đã xác minh và hiển thị trên sao kê công khai. Chúng tôi cam kết cập nhật biên lai viện phí, giấy xác nhận điều trị (đã che thông tin cá nhân) và tiến triển sức khỏe định kỳ; khoản kinh phí dư (nếu có) sẽ công bố phương án xử lý minh bạch.",
    ].join("\n"),
    goalAmount: 100_000_000,
    durationDays: 30,
  },
  {
    id: "disaster_emergency_relief",
    label: "Cứu trợ thiên tai / Khẩn cấp",
    shortDescription: "Nhu yếu phẩm, khắc phục khẩn cấp cho cộng đồng.",
    type: "give",
    campaignTemplateId: "relief_environment",
    categorySlug: "disaster-relief",
    title: "Cứu trợ khẩn cấp nhu yếu phẩm cho [Số hộ dân] hộ dân vùng thiên tai tại [Tên địa phương]",
    summary:
      "Huy động nhu yếu phẩm, nước sạch và vật tư khắc phục khẩn cấp cho [Số hộ dân] hộ dân bị ảnh hưởng thiên tai tại [Tên địa phương].",
    story: [
      "## Tình hình khẩn cấp tại địa phương",
      "",
      "Đợt [bão / lũ lụt / sạt lở] vừa qua tại [Tên địa phương] đã ảnh hưởng trực tiếp tới [Số hộ dân] hộ dân. Bà con hiện cần hỗ trợ khẩn cấp lương thực, nước sạch, thuốc thiết yếu và vật tư ổn định cuộc sống.",
      "",
      "## Kế hoạch cứu trợ và dự toán phân bổ",
      "",
      "- Mốc 1 (trong 48 giờ): Gạo, nước uống, nhu yếu phẩm và đèn pin cho [Số hộ dân] hộ dân: [Điền số tiền] ₫",
      "- Mốc 2 (tuần tiếp theo): Thuốc y tế cơ bản, khử khuẩn nguồn nước và đồ dùng học tập cho trẻ em: [Điền số tiền] ₫",
      "- Chi phí vận chuyển, hậu cần bàn giao tận nơi cùng [Đơn vị phối hợp địa phương]: [Điền số tiền] ₫",
      "",
      "## Cam kết minh bạch theo Nghị định 93/2021",
      "",
      "Tiền ủng hộ được tiếp nhận qua tài khoản chuyên biệt và đối soát công khai theo sao kê ngân hàng. Nhóm thực hiện sẽ đăng hóa đơn mua hàng, biên bản tiếp nhận của địa phương và hình ảnh phân phối thực tế sau mỗi chuyến hàng.",
    ].join("\n"),
    goalAmount: 150_000_000,
    durationDays: 14,
  },
] as const

const DEMO_SLUG_TO_STARTER_TEMPLATE: Readonly<Record<DemoProjectSlug, CampaignStarterTemplateId>> = {
  "nuoc-sach-ban-may": "disaster_emergency_relief",
  "bua-com-vung-cao": "highland_meals_scholarship",
  "nhip-cau-dan-sinh": "disaster_emergency_relief",
  "anh-sang-hoc-duong": "medical_hardship_support",
  "ky-su-dai-viet": "creative_community_project",
  "lang-gom-cham": "creative_community_project",
}

/** Returns starter templates filtered by campaign type (`back` or `give`) in display order. */
export function getStarterTemplatesByType(type: CampaignType): readonly CampaignStarterTemplate[] {
  return CAMPAIGN_STARTER_TEMPLATES.filter((template) => template.type === type)
}

/** Safe allowlist lookup for a starter template ID; rejects unknown, non-string, or prototype keys. */
export function getCampaignStarterTemplate(id: unknown): CampaignStarterTemplate | null {
  if (typeof id !== "string") return null
  return CAMPAIGN_STARTER_TEMPLATES.find((template) => template.id === id) ?? null
}

/**
 * Parses an allowlisted `?template=` query parameter into a valid
 * `CampaignStarterTemplateId`, returning `null` for unknown, empty, or invalid inputs.
 */
export function parseStarterTemplateParam(raw: string | string[] | undefined): CampaignStarterTemplateId | null {
  const candidate = Array.isArray(raw) ? raw[0] : raw
  if (typeof candidate !== "string") return null
  const trimmed = candidate.trim()
  if (!trimmed) return null
  return getCampaignStarterTemplate(trimmed)?.id ?? null
}

/**
 * Maps each canonical `/trai-nghiem/[slug]` sample project to its closest v103C
 * starter template ID, falling back to `"highland_meals_scholarship"` for unknown slugs.
 */
export function demoSlugToStarterTemplateId(slug: string): CampaignStarterTemplateId {
  const normalized = slug.trim().toLowerCase()
  if (Object.hasOwn(DEMO_SLUG_TO_STARTER_TEMPLATE, normalized)) {
    return DEMO_SLUG_TO_STARTER_TEMPLATE[normalized as DemoProjectSlug]
  }
  return "highland_meals_scholarship"
}

/**
 * Builds the 1-click `/tao-chien-dich?template=<id>` bridge URL for a sample project slug.
 */
export function buildCreateFromDemoHref(slug: string): string {
  const templateId = demoSlugToStarterTemplateId(slug)
  return `/tao-chien-dich?template=${encodeURIComponent(templateId)}`
}

/**
 * Returns `true` when the organizer has typed custom content in `title`, `summary`,
 * or `story` that would be overwritten by applying another starter template.
 *
 * When `appliedTemplateId` is provided and all non-empty fields still match that
 * untouched starter template verbatim, returns `false` so browsing between starter
 * templates remains 1-click smooth without false warnings.
 */
export function hasUserTypedDraftContent(
  draft: UserDraftContentInput,
  appliedTemplateId?: CampaignStarterTemplateId | null
): boolean {
  const title = (draft.title ?? "").trim()
  const summary = (draft.summary ?? "").trim()
  const story = (draft.story ?? "").trim()
  const hasGoal = typeof draft.goalVnd === "number" && Number.isFinite(draft.goalVnd) && draft.goalVnd > 0

  if (!title && !summary && !story && !hasGoal) {
    return false
  }

  const appliedTemplate = appliedTemplateId ? getCampaignStarterTemplate(appliedTemplateId) : null
  if (!appliedTemplate) {
    return true
  }

  const titleUntouched = title === "" || title === appliedTemplate.title.trim()
  const summaryUntouched = summary === "" || summary === appliedTemplate.summary.trim()
  const storyUntouched = story === "" || story === appliedTemplate.story.trim()
  const goalUntouched = !hasGoal || draft.goalVnd === appliedTemplate.goalAmount

  return !(titleUntouched && summaryUntouched && storyUntouched && goalUntouched)
}
