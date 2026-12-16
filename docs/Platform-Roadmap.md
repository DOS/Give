# Give — Lộ trình Sản phẩm & Kỹ thuật (Product & Engineering Roadmap)

> Tài liệu lộ trình đang được duy trì cho nền tảng Give (Next.js 16 + Supabase schema `give` trong `DOS/DOS.Me`).
> Kế hoạch prototype 8 tuần dùng Strapi/Stripe/Docker/Giveth từ năm 2025 đã được lưu trữ trong lịch sử git.

---

## 1. Ảnh chụp trạng thái (2026-12-16)

**Give v40.2 (`#776`–`#779`, `PR #780`–`#783`, `PR #784`, commit `91d99c3b`, Vercel `dpl_paP74wAVLTrD6bSVe6dADpREgom9`)** — cùng chuỗi phát hành liên tục từ **Give v1 → Give v40.1 (`PR #775`, commit `1166552c`)** — đang phục vụ trực tiếp trên cả Production (`https://give.vn`, `91d99c3b`, `2026-12-16`) và nhánh `dev` Beta (`https://beta.give.vn`, `6205439b`):

| Môi trường                       | Nhánh  | URL                    | Phiên bản đang phục vụ                                                                                                                                          | Ghi chú                                                                                                                                                                                                                                     |
| -------------------------------- | ------ | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Production**                   | `main` | `https://give.vn`      | Give v1–v40.1 + **Give v40.2 (`#776`–`#779`, `PR #780`–`#783`, `PR #784`, `91d99c3b`)**                                                                         | Trực tiếp trên Vercel vùng Singapore `sin1` (`metados/give`, `dpl_paP74wAVLTrD6bSVe6dADpREgom9`), Supabase Production (`ap-southeast-1`, `$0` Vercel AI Gateway) & AWS SES Production (`50,000/ngày`); xem [CHANGELOG.md](../CHANGELOG.md). |
| **Beta**                         | `dev`  | `https://beta.give.vn` | Đồng bộ **Give v40.2 (`6205439b`)** với Production                                                                                                              | Sau Vercel Deployment Protection SSO (vùng `sin1`); kết nối nhánh Supabase Beta (`oyajkbadsykigtfrpdpg`) và DOS Claw `Give AI Beta` (`https://beta-api.dos.ai`).                                                                            |
| **Đang triển khai / Cổng ngoài** | —      | —                      | Cutover DOS Claw Production (`DOS/DOS.AI#7053`, mục 4), allowlist runner GCP `dos-ci` (`#747` / `DOS/DOS.AI#10659`), và cổng ngoài (`#17`, `#46`, `#23`, mục 5) | Theo dõi trực tiếp trên GitHub Project Board.                                                                                                                                                                                               |

Nguyên tắc bất biến (chi tiết ở [docs/Give-Technical-Design.md](Give-Technical-Design.md) và [AGENTS.md](../AGENTS.md)):

- **Nền tảng không giữ tiền (`Zero-Custody` & `0%` phí nền tảng):** mọi khoản ủng hộ đi thẳng vào tài khoản nhận của từng chiến dịch qua VietQR; Give ghi nhận, đối soát và công khai từ `give.ledger_entries`.
- **Không dùng Docker / Supabase cục bộ:** toàn bộ DDL của schema `give` nằm trong `DOS/DOS.Me` (`supabase/migrations/*give*`) và chạy `Supabase migration replay` + `Give pgTAP tests` trên GitHub CI của `DOS/DOS.Me`.
- **Chi phí Vercel AI Gateway = `$0` (`zeroAiGatewaySpend: true`):** toàn bộ 7 mô-đun AI của Give chỉ đi qua **DOS Claw** (`https://*.dos.ai`) hoặc bộ xử lý tất định cục bộ (`deterministic_fallback`), tuyệt đối không gọi tự động qua `VERCEL_OIDC_TOKEN` / `AI_GATEWAY_API_KEY` (`#718` / `PR #720`).

---

## 2. Nền móng & Chuỗi phát hành Give v1 → Give v19 trên Production (`main` / `https://give.vn`)

- **M0 — Nền móng:** Next.js 16 App Router (`src/proxy.ts`), đăng nhập DOS.Me OAuth 2.1 (PKCE + `__Host-` cookies), hồ sơ & xác minh người tổ chức, 16 danh mục Give/Back (`/danh-muc`, `/danh-muc/[slug]`), khởi tạo chiến dịch `/tao-chien-dich` (chuyển hướng HTTP 301 từ `/start`), trình soạn thảo `/me/campaigns/[id]`, hàng chờ kiểm duyệt `/admin` với khóa chống tự duyệt, trang khám phá `/chien-dich` và trang chi tiết `/chien-dich/[slug]` (chuyển hướng HTTP 301 từ `/campaigns`), thiết kế theo [DESIGN.md](../DESIGN.md).
- **M1 core — Give & đối soát sao kê:** ủng hộ `give` qua VietQR, mã đối chiếu & liên kết theo dõi đa thiết bị cho khách vãng lai (`/donations/[code]`, `/donations/[code]/track`), quản lý tài khoản nhận (`/me/accounts`, `/admin/accounts`), import sao kê CSV/XLSX (`/me/statements`, hàng chờ duyệt/khôi phục tin cậy `/admin/statements`), khớp tự động/thủ công (`/me/campaigns/[id]/unmatched`, `/admin/unmatched`), sao kê công khai `/chien-dich/[slug]/sao-ke` (xuất CSV keyset `/chien-dich/[slug]/sao-ke/export`), giải trình khoản chi & chứng từ ảnh (`/me/campaigns/[id]/disbursements`, `/admin/evidence`), đổi tài khoản nhận giữa chiến dịch (`/admin/account-swaps`, `/admin/own-transfers`), hoàn tiền & giao dịch bị ngân hàng trả lại (`/admin/refunds`), chốt chiến dịch tự động.
- **M3 — Back (All-or-Nothing):** cam kết `/chien-dich/[slug]/cam-ket`, bậc quà tặng (`reward_tiers`, bao gồm Early Bird giới hạn thời gian/số suất), hạn thanh toán/nhắc nhở/tự hủy quá hạn (`lapse-pledges`, `remind-pledges`), quản lý giao quà & khảo sát hậu gây quỹ (`/me/campaigns/[id]/fulfillment`, `/me/campaigns/[id]/fulfillment/survey`, `/me/pledges/[code]#khao-sat`), dừng/mở lại yêu cầu thanh toán (`/admin/payment-requests`).
- **M4 core — Kiểm duyệt & vận hành:** báo cáo chiến dịch (`/admin/reports`), phân quyền nhân viên `/admin/roles` (`moderator`, `finance`, `admin`), nhật ký kiểm toán hợp nhất `/admin/audit`, radar tuân thủ Nghị định 93 `/admin/compliance`, và hàng chờ email giao dịch `give.outbox` (`/admin/emails`, `/email/unsubscribe`, crons `send-outbox` / `purge-outbox`).
- **Wave 1 & Wave 2 (`#250`–`#312`):** hồ sơ công khai người tổ chức `/u/[handle]`, đồng tổ chức chỉnh sửa nội dung qua liên kết mời một lần (`/invites/[token]`, giữ ranh giới tiền `#264` riêng cho chủ chiến dịch), thống kê ẩn danh `/me/campaigns/[id]?tab=analytics`, bình luận 1 cấp & kiểm duyệt (`/admin/reports/comments`), gói ủng hộ hằng tháng Bước 1 — Phương án A (`/plans/stop`, `/me/plans`, crons `issue-plan-donations` / `plan-notices`), đổi tài khoản nhận cho chiến dịch `back` (`#92`), và khóa chống xung đột trạng thái (`#77`).
- **Give v2 → Give v4 (`#313`–`#369`):** thẻ OpenGraph động, hộp tóm tắt minh bạch 3 giây & báo cáo tổng kết cuối chiến dịch (`#314`), chế độ `"Sắp ra mắt"` (`prelaunch_public`) & trung tâm theo dõi `/me/following` (`#315`, `#337`), FAQ có cấu trúc & nhân bản nháp (`#316`), bộ lọc Discovery 2.0 & độ tươi sao kê (`#318`), đại sứ chiến dịch `?ref=` & chứng chỉ `/me/ambassadors` (`#319`, `#443`), tường lời chúc `#tuong-loi-chuc` (`#320`), widget nhúng chỉ đọc `/embed/[slug]` & `/embed/u/[handle]` (`#335`, `#418`), bộ 5 mẫu khởi tạo chiến dịch trên `/tao-chien-dich` (`#338`), thư viện 8 ảnh (`#356`), chọn nhanh mệnh giá VND (`#357`), bảng điểm minh bạch người tổ chức (`#359`), và trigger xử lý xóa tài khoản tombstone `#94` bước 1 (`DOS/DOS.Me#2255`).
- **Give v5 → Give v19 (`#376`–`#542`):** cổng dữ liệu minh bạch mở `/minh-bach` (`/minh-bach/export`, `/minh-bach/ledger.json`), danh bạ người tổ chức đã xác minh `/to-chuc`, hồ sơ quyết toán Nghị định 93 `/chien-dich/[slug]/bao-cao`, trung tâm cập nhật tiến độ `/chien-dich/[slug]/cap-nhat`, đối ứng doanh nghiệp **CSR 1:1 MVP** (`#489`–`#491`, `DOS/DOS.Me#2415`), nền tảng `shadcn/ui` & `modern-web-guidance` (Give v15), chuyên trang đối tác `/don-vi-to-chuc` & `/doanh-nghiep` (Give v16), trang trải nghiệm tương tác 6 dự án mẫu `/trai-nghiem` (Give v17/v19), công cụ tự kiểm tra sao kê cục bộ `/kiem-tra-sao-ke` (Give v18), và chuẩn hóa toàn bộ đường dẫn tiếng Việt kèm hệ thống chuyển hướng HTTP 301 trong `next.config.ts` & `proxy.ts` (Give v19).

---

## 3. Chuỗi phát hành Give v20 → Give v40.2 trên Production (`2026-12-11` → `2026-12-16`)

- **Give v20 → Give v25 (`#543`–`#600`, `2026-12-11` → `2026-12-12`):**
  - Công cụ tự đánh giá tuân thủ Nghị định 93/2021 cục bộ trên trình duyệt (`/nghi-dinh-93`) kèm mẫu thông báo mở/đóng tài khoản Điều 17 & Điều 19, cùng bộ trang pháp lý chuẩn tiếng Việt (`/gioi-thieu`, `/dieu-khoan`, `/bao-mat`, `/lien-he`).
  - Động cơ thẩm định tin cậy & chống lừa đảo 4 lớp kết hợp **DOSafe API** (`https://api.dos.ai/v1/dosafe/check`), công cụ kiểm tra cộng đồng `/kiem-tra-ai`, bàn làm việc `/admin/ai-screening`, và thẻ tự kiểm tra trước khi gửi duyệt trong `/me/campaigns/[id]`.
  - Tích hợp RFC 7523 ES256 **DOS Claw** (`/v1/apps`) làm động cơ AI chính (`dosclaw-client.ts`), trợ lý AI đa lượt streaming tại `/tro-ly` (`DosClawChatPanel`) cũng như trong trình soạn thảo chiến dịch và trang kiểm duyệt admin.
  - Bộ công cụ tiền gây quỹ xử lý 100% cục bộ trên trình duyệt: lập dự toán & mốc giải ngân `/du-toan`, tạo đề xuất tài trợ đối ứng 1:1 `/de-xuat-csr`, studio thiết kế poster VietQR `/tao-poster-qr`, và mở rộng bộ đọc sao kê chuẩn sản xuất lên 9 ngân hàng lớn (Techcombank, MB Bank, Vietcombank, BIDV, ACB, VPBank, TPBank, VietinBank, Sacombank).
- **Give v26 → Give v30 (`#601`–`#638`, `2026-12-12` → `2026-12-13`):**
  - Chuẩn hóa bố cục thẻ chiến dịch bằng CSS Subgrid 5-track (`0px` lệch hàng ngang) trên toàn bộ 7 lưới hiển thị.
  - Nâng cấp `/kiem-tra-sao-ke` ưu tiên vùng kéo-thả, tự động nhận diện toàn bộ **47 ngân hàng NAPAS**, suy luận cột toán học bằng `BigInt`, parser vạn năng `universal-vn` cho `/me/statements`, và trích xuất bảng sao kê **PDF cục bộ** bằng Web Worker (`pdfjs-dist@6.5.438`).
  - Quét ảnh chụp màn hình bài đăng / chứng từ chuyển khoản trên `/kiem-tra-ai` (`POST /api/ai-checker/scan-image`, chỉ xử lý trên RAM) và xuất thẻ xác minh Nghị định 13 che mờ PII (`1080×1080` & `1080×1920`).
  - Trợ lý AI tiền kiểm duyệt chiến dịch (`POST /api/campaigns/ai-preflight` & `CampaignPreflightAssistant`) trên `/tao-chien-dich` và `/me/campaigns/[id]`.
- **Give v31A → Give v36 (`#639`–`#715`, `2026-12-13` → `2026-12-14`):**
  - Công cụ che mờ PII chứng từ giải ngân trên Canvas 2D (tự xóa EXIF) kết hợp AI đọc hóa đơn chỉ dành cho chủ chiến dịch (`/me/campaigns/[id]/disbursements`).
  - Báo cáo quyết toán Nghị định 93 chuẩn in A4/PDF kèm 2 mã QR vector xác minh trực tiếp trên `/chien-dich/[slug]/bao-cao`.
  - Trợ lý kiểm tra PII Nghị định 13 cục bộ & gợi ý AI cho cập nhật tiến độ (`#updates`, Give v31C) và báo cáo tổng kết tác động (`#impact-report`, Give v32A).
  - Bộ ảnh dự án mẫu biên tập thực tế (Give v32B), chuẩn hóa bảng dữ liệu cuộn ngang di động 390px & vùng chạm `44px` (Give v33), trợ lý đối soát thông minh giao dịch chưa khớp với xác nhận hàng loạt tối đa 20 giao dịch trên `/me/campaigns/[id]/unmatched` (Give v34), và chuẩn hóa popover `<InfoTip>` (`popover="auto"`) giảm tải chữ toàn trang (Give v35).
  - Xuất trọn bộ hồ sơ kiểm toán Nghị định 93 `.zip` không phụ thuộc ngoài (`GET /chien-dich/[slug]/bao-cao/export`) kèm bảng băm SHA-256 `MANIFEST.txt` và trình kiểm chứng toàn vẹn 100% cục bộ trên `/minh-bach#kiem-chung-ho-so` (Give v36).
- **Give v37A → Give v38.1 (`#685`, `#716`–`#727`, `PR #721`, `#726`, `#729`, `2026-12-15`):**
  - Bộ giới hạn tần suất AI bền vững liên phiên (`give.consume_ai_rate_limit`, `DOS/DOS.Me#2739` / `PR #2740`, promote qua `DOS/DOS.Me#2754`) kết hợp hạn mức ngày toàn cục và 4 quy tắc WAF `429` trên Vercel Edge.
  - Gỡ bỏ hoàn toàn nhánh dự phòng Vercel AI Gateway (`VERCEL_OIDC_TOKEN` / `AI_GATEWAY_API_KEY`) trên cả 7 mô-đun AI để bảo đảm chi phí Vercel AI Gateway luôn bằng **`$0`** (`#718` / `PR #720`).
  - Làm mới trực quan `README.md`, tinh chỉnh timeout DOS Claw 60s / `maxDuration = 90` / `GIVE_KNOWLEDGE_PRIMER_VI` (`#722`–`#723` / `PR #726`), hiển thị tên ngân hàng tiếng Việt cạnh mã BIN trong `TransferDetails.tsx`, đồng bộ `CHANGELOG.md` và đóng 2 PR khởi tạo cũ `#1` & `#2` (`#727` / `PR #728`, promote qua `PR #729`, merge commit `23b15f80`, Vercel `give-eq2besl2x-metados.vercel.app`).
- **Give v39A (`#730`–`#732`, promote qua `PR #737`, merge commit `c8acd655`, Vercel `give-rb6snoe62-metados.vercel.app`, `2026-12-15`):**
  - **`#730` (`PR #733`, `d7a546f3`) — 47-Bank NAPAS Auto-Detection, Dropzone & Preflight Preview on `/me/statements`:** tự động nhận diện 47 ngân hàng NAPAS khi chọn hoặc kéo-thả file sao kê, xem trước số dòng & kiểm tra số dư chạy trước khi tải lên, tự đặt lại ghi đè khi đổi tài khoản nhận, và chặn lệch ngân hàng ở tầng pipeline.
  - **`#731` (`PR #735`, `e4aef20d`) — 1-Click Zalo/Copy Share Bar & 100% Public Route OpenGraph Coverage:** thanh chia sẻ 1 chạm (Zalo, Facebook, Web Share, sao chép liên kết) trên các trang công khai và `/kiem-tra-sao-ke`, cùng route ảnh OpenGraph `1200×630` PNG động cho `/chien-dich`, `/danh-muc`, `/danh-muc/[slug]`, `/to-chuc` và metadata `openGraph` đầy đủ trên toàn bộ các trang báo cáo/pháp lý.
  - **`#732` (`PR #734`, `cfa7682c`) — 3-Step Launch Stepper, 4-Stage Readiness & Live VietQR Donor Card Preview:** thanh tiến trình khởi tạo 3 bước trên `/tao-chien-dich`, thẻ đánh giá sẵn sàng 4 giai đoạn (`CampaignReadinessCard`, phân biệt rõ nhãn bước 4 cho đồng tổ chức `#264`), và thẻ xem trước mã VietQR trực tiếp trong `/me/campaigns/[id]`.
- **Give v39B (`#736`, `#738`–`#740`, `#744`, `PR #741`–`#743`, `#745`–`#746`, promote qua `PR #748`, merge commit `d907fd5c`, `2026-12-15`):**
  - **`#738` (`PR #743`, `361463ba`) — 1-Click Zero-PII AI Statement Summary:** thẻ tóm tắt sao kê AI 1 chạm không chứa PII (`POST /api/statement-checker/ai-summary` & `StatementAiSummaryCard`) trên `/chien-dich/[slug]/sao-ke` và `/kiem-tra-sao-ke` (DOS Claw chính → dự phòng tất định tiếng Việt `$0`).
  - **`#739` (`PR #742`, `ddc28766`) & `#740` (`PR #741`, `559ca601`) — AI Campaign Coach & DOS Claw Cutover Diagnostics:** gợi ý nháp FAQ 1 chạm, chèn đoạn công bố Nghị định 93 kèm hoàn tác (`Undo`) và cầu nối trực tiếp từ `AiPrecheckCard` trên `/me/campaigns/[id]`, cùng hàm chẩn đoán không lộ bí mật `diagnoseDosClawReadiness`.
  - **`#744` (`PR #745`, `ecb13570`) & `#736` (`PR #746`, `c802d58b`) — Decree 13 Privacy-Hardened GA4 & Sample Card Polish:** tích hợp Google Analytics 4 chỉ chạy trên Production (ẩn danh IP, tắt Google Signals, lược bỏ query string, tắt hoàn toàn trên `/embed/*`, `/donations/*`, `/invites/*`, `/me/*`, `/admin/*`, `/auth/*`, công bố rõ trên `/bao-mat`) và khử trùng lặp dòng meta trên thẻ dự án mẫu.
- **Give v40 (`#747`, `#750`–`#751`, `#754`–`#755`, `#758`–`#761`, `#768`–`#769`, `PR #749`, `#752`–`#753`, `#756`–`#757`, `#762`–`#765`, `#770`–`#771`, promote qua `PR #772`, merge commit `a4e27651`, `2026-12-16`):**
  - **`#747` (`PR #749`, `de25c30a`) — GCP `dos-ci` Prebuilt Vercel Pipeline & Branch Whitelist:** quy trình CI 2 giai đoạn `.github/workflows/deploy-vercel-prebuilt.yml` offload `vercel build --standalone` sang runner GCP `dos-ci` không giữ bí mật rồi `vercel deploy --prebuilt` từ môi trường bảo vệ, kèm danh sách trắng nhánh triển khai (`main`, `dev`) trong `apps/web/vercel.json`.
  - **Waves 1–4 (`#750`–`#751`, `#754`–`#755`, `#758`–`#761` / `PR #752`–`#753`, `#756`–`#757`, `#762`–`#765`) — `DESIGN.md` v2 & Modern UI/UX Overhaul:** nền tảng chuyển động CSS hiện đại, ngăn kéo Bottom Sheet di động & sửa ngăn kéo menu/tìm kiếm (Waves 1A–1B); streaming `<Suspense>` 11 phân vùng dưới màn hình đầu trên `/chien-dich/[slug]`, `SpeculationRules` công khai thận trọng, 7 `loading.tsx` shimmer skeleton & phản hồi `<16ms` React 19 `useOptimistic` cho Lời chúc/Theo dõi (Waves 2A–2B); chuyển cảnh `<ViewTransition>` gốc Next.js 16.5, header cuộn CSS & thẻ `@container/card` bảo toàn `subgrid` (Wave 3); đưa vùng kéo-thả & 9 chip ngân hàng `/kiem-tra-sao-ke` lên màn hình đầu, làm mới Hero ảnh thực 16:9 + sơ đồ dòng tiền `/` & thanh lọc hợp nhất `/chien-dich` (`ExploreFilterSheet`), bố cục gây quỹ bám dính `/trai-nghiem` & mở xem trước công khai Bước 1 `/tao-chien-dich` trước khi đăng nhập OAuth (Waves 4A–4C).
  - **Waves 5A–5B (`#768` / `PR #770`, `2610b5cb`; `#769` / `PR #771`, `8da3b2fe`) — Decree 93 A4 Print/PDF QR Letterhead & Decree 13 Allowlisted GA4 Events:** đầu trang xác minh in A4/PDF Nghị định 93/2021 kèm mã QR vector thuần SSR (`PrintVerificationHeader`) & lọc PII `maskDecree13Text` trên `/sao-ke` và `/bao-cao`, cùng bộ sự kiện tương tác công khai GA4 danh sách trắng không chứa PII (`recordGaPublicEvent`).
- **Give v40.1 (`#766`–`#767`, `PR #773`–`#774`, promote qua `PR #775`, merge commit `1166552c`, `2026-12-16`):**
  - **`#766` (`PR #774`, `e1066481`) — Vercel Singapore `sin1` Pinning & Homepage Waterfall Removal:** ghim Vercel Functions về vùng Singapore (`"regions": ["sin1"]` trong `apps/web/vercel.json`, đồng vị trí với Supabase Production tại `ap-southeast-1`), loại bỏ truy vấn tuần tự `listCategories` trên trang chủ `/` và dọn các khai báo `revalidate = 300` không hiệu lực trên 4 trang động trong khi bảo toàn `unstable_cache` tầng dữ liệu và đủ 11 cron jobs.
  - **`#767` (`PR #773`, `0f381a65`) — Free Deterministic Statement Summary Degradation:** hạ cấp mượt `POST /api/statement-checker/ai-summary` sang bộ tóm tắt tất định tiếng Việt miễn phí (`HTTP 200`, `provider: "deterministic"`, `$0` chi phí AI) khi chưa cấu hình DOS Claw, khi chạm hạn mức ngày toàn cục hoặc khi kho giới hạn tần suất tạm thời gián đoạn, đồng thời giữ nguyên chặn lạm dụng `429` theo từng client.
- **Give v40.2 (`#776`–`#779`, `PR #780`–`#783`, promote qua `PR #784`, merge commit `91d99c3b`, Vercel `dpl_paP74wAVLTrD6bSVe6dADpREgom9`, `2026-12-16`):**
  - **`#776` (`PR #781`, `7e727e3c`) — CWV Font Preload, 80 KB Homepage Bundle Trim & 5K-Row Search INP:** tắt 8 thẻ preload `.woff2` cạnh tranh băng thông của `Be_Vietnam_Pro` (`preload: false`, giữ nguyên `display: "swap"` và fallback căn chỉnh metric), tách gói thẻ mẫu gọn nhẹ `demo-campaign-cards.ts` cắt ~80 KB dữ liệu `demo-campaign.ts` khỏi client bundle trang chủ `/`, tính sẵn chuỗi tìm kiếm NFD & mô tả che PII Nghị định 13 kết hợp `useDeferredValue` cho bảng 5.000 dòng trên `/kiem-tra-sao-ke`, bổ sung `<ViewTransition>` ảnh bìa `/trai-nghiem`, thu gọn ưu tiên LCP về thẻ đầu (`index === 0`) trên `/u/[handle]`, và tải lười `next/dynamic` cho tab xem trước `Markdown`.
  - **`#777` (`PR #782`, `6205439b`) — Parallel Discovery DB Queries (`5 → 2` Hops), 300s Cached Categories & Public OG CDN Cache:** chạy song song truy vấn thẻ chiến dịch và thông tin người tổ chức trong `listPublicCampaigns()`, bổ sung bộ đệm không dùng cookie `loadCachedPublicCategories()` (`unstable_cache` 300 giây, không lưu kết quả lỗi) cho `/chien-dich`, `/danh-muc`, `/danh-muc/[slug]` giúp giảm thác truy vấn mặc định trên `/chien-dich` từ 5 xuống 2 bước với `priority={index === 0}`, và miễn trừ 4 route ảnh OpenGraph công khai (`/chien-dich/opengraph-image`, `/danh-muc/opengraph-image`, `/danh-muc/[slug]/opengraph-image`, `/to-chuc/opengraph-image`) trong `proxy.ts` để không phát sinh `Set-Cookie` trên CDN.
  - **`#778` (`PR #783`, `9065e58a`) & `#779` (`PR #780`, `ca4b508a`) — Legacy `/kham-pha` 301s, Complete Dossier Sitemap, `Organization`/`Project` JSON-LD, Hero LCP/ViewTransition & v40.1 Docs Sync:** bổ sung chuyển hướng HTTP `301` từ `/kham-pha` và `/explore` về `/chien-dich`, mở rộng `sitemap.ts` cho `/chien-dich/<slug>/cap-nhat`, `/chien-dich/<slug>/bao-cao` và `/u/<handle>/report` (người tổ chức đã xác minh), bổ sung metadata OpenGraph cho `/tao-chien-dich` (`robots: { index: false }`), phát hành `Organization` JSON-LD trên `/` và `WebPage`/`Project` JSON-LD không chứa PII trên `/chien-dich/[slug]`, tối ưu LCP/ViewTransition & khung chờ `<ImpactReportSkeleton />` chống dịch chuyển bố cục (CLS) trên `/chien-dich/[slug]`, và đồng bộ tài liệu kiến trúc/lộ trình tới Give v40.1.

---

## 4. Checklist Chuyển đổi DOS Claw lên Production (DOS Claw Production Cutover Checklist)

Trên môi trường Beta (`https://beta.give.vn`), Give đã kết nối trực tiếp với **DOS Claw (`Give AI Beta`)** tại `https://beta-api.dos.ai`. Trên Production (`https://give.vn`), Give đang chạy ở chế độ **`deterministic_fallback`** (`$0` Vercel AI Gateway spend) cho tới khi cổng Production `https://api.dos.ai` hoàn tất triển khai **`DOS/DOS.AI#7053`**. Quy trình bật DOS Claw trên Production gồm 4 bước kiểm tra:

- **Bước 1 — Xác nhận cổng `DOS/DOS.AI#7053` trên `https://api.dos.ai`:**
  - Đảm bảo `DOS/DOS.AI#7053` đã được phát hành lên Production `https://api.dos.ai` (`/v1/apps/oauth/token` và `/v1/apps/agents/{agentId}/sessions`) và bộ định danh ứng dụng ES256 (P-256) của Give Production đã được cấp quyền.
- **Bước 2 — Cấu hình biến môi trường Production trên Vercel (`metados/give`):**
  - `DOSCLAW_API_BASE_URL=https://api.dos.ai` (bắt buộc giao thức `https:` và tên miền khớp danh sách trắng `*.dos.ai`).
  - `DOSCLAW_APP_ID`, `DOSCLAW_KEY_ID`, `DOSCLAW_GRANT_ID`, `DOSCLAW_AGENT_ID` (chuỗi định danh hợp lệ, không chứa ký tự điều khiển ASCII hoặc ký tự điều hướng đường dẫn).
  - `DOSCLAW_PRIVATE_KEY_PEM` (khóa riêng EC P-256 định dạng PKCS#8 / SEC1 PEM, hỗ trợ chuỗi một dòng có `\n` được escape).
  - `GIVE_ASSISTANT_SESSION_SECRET` (đã cấu hình trên Production ở `#723`; bắt buộc độ dài `>= 32` ký tự để xác thực token phiên HMAC-SHA256 đồng nhất giữa các phân vùng Serverless Lambda).
- **Bước 3 — Chạy chẩn đoán không lộ bí mật (`diagnoseDosClawReadiness`):**
  - Gọi hàm thuần `diagnoseDosClawReadiness(env)` trong `apps/web/src/server/ai-screening/dosclaw-client.ts` (`#740`). Hàm kiểm tra cấu trúc cả 6 biến `DOSCLAW_*` và `GIVE_ASSISTANT_SESSION_SECRET` mà **tuyệt đối không bao giờ trả về, ghi log hay phản hồi bất kỳ giá trị biến môi trường, khóa PEM hay chuỗi bí mật nào**.
  - Xác nhận báo cáo trả về khớp hoàn toàn: `{ mode: "dosclaw", ready: true, sessionSecretReady: true, missing: [], invalid: [], zeroAiGatewaySpend: true }`.
- **Bước 4 — Bảo toàn bất biến `$0` Vercel AI Gateway (`zeroAiGatewaySpend: true`):**
  - Kiểm tra cả trước, trong và sau khi cutover: không cấu hình hay kích hoạt lại nhánh dự phòng Vercel AI Gateway (`VERCEL_OIDC_TOKEN` / `AI_GATEWAY_API_KEY`). Nếu một lượt gọi DOS Claw gặp `503 agent_starting`, `agent_unavailable` hoặc hết thời gian chờ, hệ thống tự động chuyển về bộ xử lý tất định tiếng Việt (`deterministic_fallback`) với chi phí AI Gateway bằng **`$0`**.

---

## 5. Hạng mục mở: Xác minh thực tế, Bàn giao liên repo & Bị chặn bên ngoài

Danh sách dưới đây phản ánh trạng thái thực tế của các issue cổng ngoài trên `DOS/Give` tính đến `2026-12-16`:

### 5.1 Đã đóng hoặc đã bàn giao liên repo

- **`#254` — M4 transactional email outbox & AWS SES Production:** **đã xác minh thực tế và đóng** (`2026-12-16`) sau khi AWS Support phê duyệt quyền **SES Production access** cho Case `179510877400994` (`50,000 messages/day`, `14 messages/sec` tại vùng `ap-southeast-1` Singapore, thoát hoàn toàn khỏi chế độ sandbox) và kiểm thử khói toàn trình trên Production `https://give.vn` từ `give.outbox` → `/api/cron/send-outbox` → AWS SES SMTP (`provider_message_id: 010e01a27e55a857-0bea3587-e2ea-42c4-8578-aae14b6ff1e9-000000`) xác nhận thư thực tế từ `Give <no-reply@give.vn>` gửi thành công vào hộp thư `joy@dos.ai` (`1a27e55ac0c3fe8c`).
- **`#275`, `#276` — Monthly donations A (DB & app):** **đã đóng** sau khi hoàn tất phát hành và xác minh trên Production (`2026-12-15`).
- **`#94` — Account deletion tombstone & pre-check:** Bước 1 (`DOS/DOS.Me#2255` — trigger xử lý soft-delete `auth.users.deleted_at` theo Luật 91/2025) đã chạy trên Production; Bước 2 (gọi hàm kiểm tra điều kiện xóa tài khoản của Give từ luồng xóa tài khoản của `DOS.Me`) **đã bàn giao sang `DOS/DOS.Me#2769`**.
- **`#747` — GCP `dos-ci` prebuilt Vercel runner hook allowlist:** workflow `.github/workflows/deploy-vercel-prebuilt.yml` (`PR #749`) và secret `VERCEL_TOKEN` trên 2 môi trường bảo vệ (`vercel-beta`, `vercel-production`) đã sẵn sàng; chờ **`DOS/DOS.AI#10659`** mở allowlist cho `DOS/Give` trong hook `/opt/dos-ci/job-started.sh`.

### 5.2 Chờ thao tác từ chủ sở hữu (`owner-action`)

- **`#23` — M1 Beta end-to-end acceptance walkthrough:** **đã vượt qua toàn bộ kiểm thử E2E tự động trên Beta** (`2026-12-16`, `https://beta.give.vn` commit `6205439b` / Supabase Beta `oyajkbadsykigtfrpdpg` — khách vãng lai ủng hộ ẩn danh `GVX7SRUTY` `50.000 ₫` → mã VietQR nội bộ → import sao kê `imported: 1` → khớp tự động `auto_reference` & bút toán sổ cái `#82` → `/donations/GVX7SRUTY` chuyển sang `Đã nhận` → `/sao-ke` cập nhật `351.000.000 ₫ → 351.050.000 ₫` → chứng từ ảnh WebP chiến dịch đã đóng `HTTP 200` → kiểm chứng trực tiếp bộ lọc nhúng `listUnmatched` trên PostgREST `0` lỗi); chỉ còn giữ mở chờ file sao kê CSV/XLSX Techcombank Business thực tế và giao dịch chuyển thử xác minh từ **JOY** (`#17` / `#46`).
- **`#17` (`owner-action`) — M1 statement parsers real-sample confirmation:** bộ 9 parser chuyên biệt cùng parser vạn năng 47 ngân hàng NAPAS (`universal-vn`) đã phục vụ trên Production; giữ mở chờ file sao kê CSV/XLSX ẩn danh thực tế từ **JOY** để xác nhận cuối cùng các cờ định dạng.
- **`#46` — Receiving-account verification test transfer:** đã chốt đích chuyển khoản thử là tài khoản Techcombank Business của **JOY**; chờ hoàn tất thu thập chứng từ chạy thật.

### 5.3 Bị chặn bởi đối tác M2 Tingee (`#24`, `#25`, `#29`, `#57`)

- **`#24`, `#25`, `#29` & `#57`:** viết lại scope kênh tự động M2 sau khi chuyển từ PayOS sang **Tingee** (`#24` DB, `#25` kênh app, `#29` realtime + reconcile hằng ngày; xem [docs/research/tingee.md](research/tingee.md)) và đối soát chéo nguồn giữa sao kê ngân hàng với kênh tự động (`#57`) đang tạm hoãn chờ xác nhận Master Merchant & thông số kỹ thuật từ đối tác Tingee.

### 5.4 Cổng pháp lý, ngân hàng & bảo trì phụ trợ (`#277`, `#278`, `#167`)

- **`#277`, `#278` — Monthly donations Step 2 (A+ & C gate checks):** chờ kiểm thử lệnh chuyển định kỳ ngân hàng, thư trả lời từ các cổng thanh toán (MoMo, ZaloPay, Bảo Kim) và tham vấn pháp lý (P4).
- **`#167` — Nâng cấp TypeScript 7:** giữ quy tắc bỏ qua major bump trong `.github/dependabot.yml` (`PR #355`) cho tới khi hệ sinh thái `typescript-eslint` chính thức hỗ trợ TypeScript 7.0.

---

## 6. Tầm nhìn Sau MVP (Post-MVP Horizon)

Các mở rộng nằm sau MVP và chỉ triển khai khi đủ điều kiện kỹ thuật hoặc pháp lý:

- Kênh **`bank_api`** kết nối trực tiếp khi ngân hàng đối tác mở API.
- Kênh **`crypto`** (đã dự phòng cột `asset`, `vnd_equivalent`, `chain`, `address`; chỉ bật sau khi **JOY** chốt pháp lý G2).
- **Phí nền tảng** (câu hỏi mở P2: tip riêng cho DOS hoặc xuất hóa đơn cho người tổ chức, giữ nguyên nguyên tắc D3 không giữ tiền).
- **Tổ chức (`public.organizations`)**, **vận chuyển có tính phí** (`requires_shipping` hiện chỉ thu địa chỉ), và **đa tiền tệ**.
