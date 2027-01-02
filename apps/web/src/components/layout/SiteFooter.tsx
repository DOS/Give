import Link from "next/link"

import { discoveryHref } from "@/lib/campaigns"
import { GIVE_CONTACT_EMAIL, GIVE_CONTACT_HREF } from "@/lib/contact"

const LINK_ROW = "relative flex min-h-11 w-fit items-center sm:min-h-9"
const LINK =
  "inline-flex min-h-11 items-center text-muted transition-colors duration-150 before:absolute before:inset-0 before:content-[''] hover:text-fg hover:underline sm:min-h-7"

const LEGAL_LINKS: readonly { href: string; label: string }[] = [
  { href: "/gioi-thieu", label: "Giới thiệu" },
  { href: "/dieu-khoan", label: "Điều khoản" },
  { href: "/bao-mat", label: "Bảo mật" },
  { href: "/lien-he", label: "Liên hệ" },
]

const SECTIONS: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: "Gây quỹ",
    links: [
      { href: "/chien-dich", label: "Khám phá chiến dịch" },
      { href: "/danh-muc", label: "Danh mục gây quỹ" },
      { href: discoveryHref({ type: "give" }), label: "Từ thiện" },
      { href: discoveryHref({ type: "back" }), label: "Dự án sáng tạo" },
      { href: "/tao-chien-dich", label: "Tạo chiến dịch" },
      { href: "/nha-sang-tao", label: "Nhà sáng tạo tiên phong" },
      { href: "/don-vi-to-chuc", label: "Dành cho tổ chức gây quỹ" },
      { href: "/du-toan", label: "Lập dự toán chiến dịch" },
      { href: "/de-xuat-csr", label: "Tạo đề xuất tài trợ CSR" },
      { href: "/tao-poster-qr", label: "Tạo Poster VietQR" },
    ],
  },
  {
    title: "Minh bạch",
    links: [
      { href: "/minh-bach", label: "Cam kết minh bạch & sổ cái" },
      { href: "/kiem-tra", label: "Kiểm tra chiến dịch & cảnh báo lừa đảo" },
      { href: "/kiem-tra-sao-ke", label: "Kiểm tra sao kê" },
      { href: "/to-chuc", label: "Người tổ chức minh bạch" },
      { href: "/doanh-nghiep", label: "Tài trợ đối ứng CSR" },
      { href: "/trai-nghiem", label: "Trải nghiệm thử (Demo 60s)" },
      { href: "/nghi-dinh-93", label: "Kiểm tra Nghị định 93" },
      { href: "/huong-dan", label: "Hướng dẫn" },
      { href: "/tro-ly", label: "Trợ lý AI Give" },
      { href: "/#minh-bach", label: "Tiền đi thẳng vào tài khoản" },
      { href: "/#hai-hinh-thuc", label: "Hai cách gây quỹ" },
    ],
  },
  {
    title: "Tài khoản",
    links: [
      { href: "/quan-ly/chien-dich", label: "Chiến dịch của tôi" },
      { href: "/quan-ly/dong-gop", label: "Ủng hộ của tôi" },
      { href: "/quan-ly/tai-khoan", label: "Tài khoản nhận" },
    ],
  },
]

/**
 * Site footer (DESIGN.md 7): the sitemap of pages that exist today, 4
 * columns from 1024px and 2 below, then the bottom line in Small. About,
 * help and legal pages join it when they are written. Under the brand line,
 * "Liên hệ" is the one way to reach Give staff (DOS/Give#205).
 *
 * On phones (< 640px) each link and row keeps a >= 44px touch target
 * (`min-h-11`); from 640px each link returns to a 28px box (`sm:min-h-7`)
 * centred in its 36px row (`sm:min-h-9`) with the whole row as its hit area
 * (`before`, on the list item), so desktop height stays compact and the focus
 * ring, 4px outside the box, stays 4px clear of the next link (DESIGN.md 6,
 * Focus ring).
 */
export function SiteFooter() {
  return (
    <footer data-site-footer className="border-t border-border bg-bg text-sm">
      <div className="container-page grid grid-cols-2 gap-x-4 gap-y-6 pt-12 pb-8 sm:pt-16 lg:grid-cols-4 lg:gap-x-6">
        <div className="col-span-2 min-w-0 lg:col-span-1">
          <p className="text-lg font-bold text-fg">Give</p>
          <p className="mt-2 max-w-[32ch] text-muted">
            Give không giữ tiền. Mọi khoản đóng góp đi thẳng vào tài khoản của chiến dịch.
          </p>
          <p className={`mt-1 ${LINK_ROW}`}>
            <a href={GIVE_CONTACT_HREF} className={LINK}>
              Liên hệ: {GIVE_CONTACT_EMAIL}
            </a>
          </p>
        </div>
        {SECTIONS.map((section) => (
          <nav key={section.title} aria-label={section.title} className="min-w-0">
            <h2 className="text-sm font-semibold text-fg">{section.title}</h2>
            <ul className="mt-1">
              {section.links.map((link) => (
                <li key={link.href} className={LINK_ROW}>
                  <Link href={link.href} className={LINK}>
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="container-page">
        <div className="flex flex-col gap-3 border-t border-border pt-6 pb-12 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <p className="text-muted">© {new Date().getFullYear()} Give · Một sản phẩm của DOS</p>
          <ul role="list" className="flex flex-wrap items-center gap-x-6 gap-y-1">
            {LEGAL_LINKS.map((link) => (
              <li key={link.href} className="relative flex min-h-11 w-fit items-center">
                <Link href={link.href} className={LINK}>
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  )
}
