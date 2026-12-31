import Link from "next/link"

import { Disclosure } from "@/components/layout/Disclosure"
import { Logo } from "@/components/layout/Logo"
import { NavLink } from "@/components/layout/NavLink"
import { ReadingProgress } from "@/components/layout/ReadingProgress"
import { ThemeSwitcher } from "@/components/layout/ThemeSwitcher"
import { buttonClass } from "@/components/ui/Button"
import { BellIcon, ChevronDownIcon, CloseIcon, MenuIcon, SearchIcon } from "@/components/ui/icons"
import type { Session } from "@/lib/auth/session"
import { cn } from "@/lib/utils"

/*
 * Icon buttons sit side by side and menu links stack 4px apart or closer, so
 * the site-wide ring (4px outside) would touch the neighbour: both draw their
 * focus ring inside, 2px in from their edge, so it stays 2px clear of the
 * next control's box too (DESIGN.md 6, Focus ring).
 */
const iconButton =
  "relative inline-flex size-11 shrink-0 items-center justify-center rounded text-fg outline-none transition-colors duration-150 hover:bg-surface focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-primary"
/*
 * The bell's unread badge sits in the corner the inside ring runs through, and
 * a positioned badge paints over an outline: draw the ring on ::after, above
 * the badge, at the same place (2px wide, 2px in from the edge).
 */
const bellButton = cn(
  iconButton,
  "focus-visible:outline-none focus-visible:after:absolute focus-visible:after:inset-1 focus-visible:after:z-10 focus-visible:after:outline-solid focus-visible:after:outline-2 focus-visible:after:outline-primary focus-visible:after:content-['']"
)
const menuLink =
  "flex min-h-11 items-center rounded px-3 text-base text-fg outline-none hover:bg-surface focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-primary"

/** The search box: a plain GET to discovery, so it works before hydration. */
function SearchForm({ id, className }: { id: string; className?: string }) {
  return (
    <form action="/chien-dich" method="get" role="search" className={className}>
      <label htmlFor={id} className="sr-only">
        Tìm chiến dịch
      </label>
      <div className="relative min-w-0">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
        <input
          id={id}
          name="q"
          type="search"
          maxLength={80}
          placeholder="Tìm chiến dịch, dự án"
          className="field min-w-0 pl-10"
        />
      </div>
    </form>
  )
}

/**
 * Site header (DESIGN.md 7): 64px, sticky, on the page container. The logo
 * on the left, search in the middle (a sheet on phones), then "Khám phá",
 * "Kiểm tra tin cậy", "Tạo chiến dịch" and the account menu or "Đăng nhập".
 * Below 1024px the links move into the menu panel.
 */
export function SiteHeader({ session, unread }: { session: Session | null; unread: string | null }) {
  const name = session ? (session.user.name ?? session.user.email ?? "Tài khoản") : null

  const notices = session && (
    <Link
      href="/quan-ly/thong-bao"
      className={bellButton}
      aria-label={unread ? `Thông báo, ${unread} chưa đọc` : "Thông báo"}
    >
      <BellIcon width={24} height={24} />
      {unread && (
        <span className="absolute top-1 right-0.5 min-w-5 rounded bg-accent px-1 text-center text-xs leading-5 font-semibold text-bg">
          {unread}
        </span>
      )}
    </Link>
  )

  const logout = (
    <form action="/auth/logout" method="post">
      <button type="submit" className={`${menuLink} w-full text-left`}>
        Đăng xuất
      </button>
    </form>
  )

  return (
    <header
      data-site-header
      className={cn(
        "site-header-scroll",
        "sticky top-0 z-40 w-full border-b border-border bg-bg",
        "supports-[backdrop-filter]:bg-transparent"
      )}
    >
      {/* Inner glass layer avoids a backdrop-filter containing block on <header> for fixed drawers. */}
      <div
        aria-hidden="true"
        data-site-header-glass
        className={cn(
          "pointer-events-none absolute inset-0 -z-10",
          "bg-bg/88 backdrop-blur-md",
          "supports-[backdrop-filter]:bg-bg/85",
          "print:hidden"
        )}
      />
      {/* `not-sr-only` resets padding to 0, so the padding is set on focus, after it. */}
      <a
        href="#main"
        className="sr-only z-50 rounded bg-bg font-medium text-fg focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:px-4 focus:py-2"
      >
        Chuyển tới nội dung chính
      </a>
      <nav aria-label="Chính" className="container-page flex h-16 items-center gap-4 lg:gap-6 xl:gap-8">
        <Logo />

        <SearchForm id="site-search" className="hidden max-w-[480px] min-w-0 flex-1 md:block" />

        <div className="ml-auto hidden shrink-0 items-center gap-2 lg:flex">
          <NavLink href="/chien-dich" className="whitespace-nowrap">
            Khám phá
          </NavLink>
          <NavLink href="/kiem-tra" className="whitespace-nowrap">
            Kiểm tra tin cậy
          </NavLink>
          <Link
            href="/tao-chien-dich"
            className={buttonClass({ variant: "secondary", size: "sm", className: "whitespace-nowrap" })}
          >
            Tạo chiến dịch
          </Link>
          <ThemeSwitcher />
          {notices}
          {session ? (
            <Disclosure
              label={`Tài khoản: ${name}`}
              buttonClassName="inline-flex h-9 max-w-40 items-center gap-1 rounded px-3 text-sm font-semibold text-fg outline-none hover:bg-surface focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary xl:max-w-48"
              button={
                <>
                  <span className="truncate">{name}</span>
                  <ChevronDownIcon width={16} height={16} className="shrink-0" />
                </>
              }
              panelClassName="absolute right-0 z-50 mt-2 w-60 card p-2 shadow-float"
            >
              <Link href="/quan-ly/dong-gop" className={menuLink}>
                Ủng hộ của tôi
              </Link>
              <Link href="/quan-ly/theo-doi" className={menuLink}>
                Đang theo dõi
              </Link>
              <hr className="my-1 border-0 border-t border-border" />
              <Link href="/quan-ly/chien-dich" className={menuLink}>
                Chiến dịch của tôi
              </Link>
              <Link href="/quan-ly/tai-khoan" className={menuLink}>
                Tài khoản nhận tiền
              </Link>
              <Link href="/quan-ly" className={menuLink}>
                Hồ sơ người tổ chức
              </Link>
              <hr className="my-1 border-0 border-t border-border" />
              {logout}
            </Disclosure>
          ) : (
            <a
              href="/auth/login"
              className={buttonClass({ variant: "ghost", size: "sm", className: "whitespace-nowrap" })}
            >
              Đăng nhập
            </a>
          )}
        </div>

        <div className="ml-auto flex shrink-0 items-center lg:hidden">
          <Disclosure
            label="Tìm kiếm"
            openLabel="Đóng tìm kiếm"
            className="md:hidden"
            buttonClassName={iconButton}
            button={<SearchIcon width={24} height={24} />}
            openButton={<CloseIcon width={24} height={24} />}
            lockScroll
            autoFocusSelector="#sheet-search"
            backdropClassName="fixed inset-x-0 top-16 bottom-0 z-40 bg-scrim md:hidden"
            panelClassName="fixed inset-x-0 top-16 z-50 border-b border-border bg-bg shadow-float backdrop-blur-xl md:hidden starting:opacity-100"
          >
            <div className="container-page py-4">
              <SearchForm id="sheet-search" />
            </div>
          </Disclosure>
          {notices}
          <Disclosure
            label="Mở menu"
            openLabel="Đóng menu"
            buttonClassName={iconButton}
            button={<MenuIcon width={24} height={24} />}
            openButton={<CloseIcon width={24} height={24} />}
            lockScroll
            backdropClassName="fixed inset-x-0 top-16 bottom-0 z-40 bg-scrim lg:hidden"
            panelClassName="fixed inset-x-0 top-16 z-50 max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-border bg-bg shadow-float backdrop-blur-xl lg:hidden starting:opacity-100"
          >
            <div className="container-page space-y-6 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
              <ul className="space-y-1">
                <li>
                  <Link href="/chien-dich" className={menuLink}>
                    Khám phá chiến dịch
                  </Link>
                </li>
                <li>
                  <Link href="/kiem-tra" className={menuLink}>
                    Kiểm tra tin cậy
                  </Link>
                </li>
                <li>
                  <Link href="/tao-chien-dich" className={menuLink}>
                    Tạo chiến dịch
                  </Link>
                </li>
                {session && (
                  <>
                    <li>
                      <Link href="/quan-ly/dong-gop" className={menuLink}>
                        Ủng hộ của tôi
                      </Link>
                    </li>
                    <li>
                      <Link href="/quan-ly/theo-doi" className={menuLink}>
                        Đang theo dõi
                      </Link>
                    </li>
                    <li aria-hidden="true" className="my-1 border-t border-border" />
                    <li>
                      <Link href="/quan-ly/chien-dich" className={menuLink}>
                        Chiến dịch của tôi
                      </Link>
                    </li>
                    <li>
                      <Link href="/quan-ly/tai-khoan" className={menuLink}>
                        Tài khoản nhận tiền
                      </Link>
                    </li>
                    <li>
                      <Link href="/quan-ly" className={menuLink}>
                        Hồ sơ người tổ chức
                      </Link>
                    </li>
                    <li>
                      <Link href="/quan-ly/thong-bao" className={menuLink}>
                        Thông báo{unread ? ` (${unread} chưa đọc)` : ""}
                      </Link>
                    </li>
                  </>
                )}
              </ul>
              <div className="border-t border-border pt-6">
                <ThemeSwitcher variant="segmented" />
              </div>
              <div className="border-t border-border pt-6">
                {session ? (
                  <>
                    <p className="px-3 pb-2 text-muted">Đang đăng nhập: {name}</p>
                    {logout}
                  </>
                ) : (
                  <a href="/auth/login" className={buttonClass({ full: true })}>
                    Đăng nhập
                  </a>
                )}
              </div>
            </div>
          </Disclosure>
        </div>
      </nav>
      <ReadingProgress />
    </header>
  )
}
