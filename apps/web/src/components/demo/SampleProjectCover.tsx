import type { DemoProjectSlug } from "@/lib/demo-campaign"
import { cn } from "@/lib/utils"

/**
 * Built-in local 16:9 editorial SVG cover artwork for the 6 sample projects
 * (DOS/Give#536).
 *
 * Invariants:
 * - Zero external image hosts, zero network fetches, zero raw hex colors, and
 *   zero raw Tailwind palette classes.
 * - Uses exclusively Give semantic CSS variables (`var(--primary)`,
 *   `var(--primary-soft)`, `var(--accent)`, `var(--accent-soft)`,
 *   `var(--warning)`, `var(--warning-soft)`, `var(--surface)`, `var(--border)`,
 *   `var(--surface-raised)`, `var(--text-muted)`) so light & dark modes render
 *   crisply without forced-dark hacks.
 */
export function SampleProjectCover({ slug, className }: { slug: DemoProjectSlug; className?: string }) {
  return (
    <div data-sample-cover={slug} className={cn("relative aspect-video w-full overflow-hidden bg-surface", className)}>
      <svg
        viewBox="0 0 640 360"
        width={640}
        height={360}
        aria-hidden="true"
        focusable="false"
        className="block h-full w-full"
      >
        {slug === "nuoc-sach-ban-may" && <NuocSachArtwork />}
        {slug === "bua-com-vung-cao" && <BuaComArtwork />}
        {slug === "nhip-cau-dan-sinh" && <NhipCauArtwork />}
        {slug === "anh-sang-hoc-duong" && <AnhSangArtwork />}
        {slug === "ky-su-dai-viet" && <KySuArtwork />}
        {slug === "lang-gom-cham" && <LangGomArtwork />}
      </svg>
    </div>
  )
}

/** 1. Nước sạch Vùng cao Bản Mây: misty peaks, clean spring pipeline, water droplet emblem. */
function NuocSachArtwork() {
  return (
    <>
      <rect width="640" height="360" fill="var(--primary-soft)" />
      {/* Subtle architectural ledger grid */}
      <g stroke="var(--border)" strokeWidth="1" opacity="0.55">
        <line x1="0" y1="90" x2="640" y2="90" />
        <line x1="0" y1="180" x2="640" y2="180" />
        <line x1="0" y1="270" x2="640" y2="270" />
        <line x1="160" y1="0" x2="160" y2="360" />
        <line x1="320" y1="0" x2="320" y2="360" />
        <line x1="480" y1="0" x2="480" y2="360" />
      </g>
      {/* Distant mountain ridge */}
      <path d="M0 250 L135 135 L250 225 L390 110 L545 220 L640 165 L640 360 L0 360 Z" fill="var(--surface)" />
      {/* Foreground ridge */}
      <path d="M0 285 L180 190 L330 265 L495 178 L640 255 L640 360 L0 360 Z" fill="var(--primary)" opacity="0.16" />
      {/* Flowing clean water arcs */}
      <path
        d="M40 302 Q140 278 240 302 T440 302 T600 302"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M80 326 Q180 306 280 326 T480 326 T610 326"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="2.5"
        strokeLinecap="round"
        opacity="0.55"
      />
      {/* Central clean droplet medallion */}
      <circle cx="320" cy="148" r="64" fill="var(--surface-raised)" stroke="var(--border)" strokeWidth="2" />
      <path
        d="M320 102 C320 102 288 142 288 164 A32 32 0 0 0 352 164 C352 142 320 102 320 102 Z"
        fill="var(--primary)"
      />
      <path
        d="M308 164 A12 12 0 0 0 320 176"
        fill="none"
        stroke="var(--primary-fg)"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    </>
  )
}

/** 2. Bữa cơm dinh dưỡng Mường Tè: warm meal bowl, rising steam arcs, terraced hills. */
function BuaComArtwork() {
  return (
    <>
      <rect width="640" height="360" fill="var(--surface)" />
      <circle cx="515" cy="86" r="56" fill="var(--warning-soft)" />
      <circle cx="515" cy="86" r="28" fill="var(--warning)" opacity="0.28" />
      {/* Terraced hillside */}
      <path d="M0 264 Q180 218 360 256 T640 238 L640 360 L0 360 Z" fill="var(--primary-soft)" />
      <path d="M0 302 Q220 266 420 298 T640 286 L640 360 L0 360 Z" fill="var(--primary)" opacity="0.18" />
      {/* Central warm bowl card */}
      <rect
        x="200"
        y="96"
        width="240"
        height="176"
        rx="12"
        fill="var(--surface-raised)"
        stroke="var(--border)"
        strokeWidth="2"
      />
      {/* Rising steam lines */}
      <path
        d="M286 154 C280 140 292 132 286 118 M320 148 C314 134 326 126 320 112 M354 154 C348 140 360 132 354 118"
        fill="none"
        stroke="var(--warning)"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      {/* Warm rice bowl */}
      <path d="M254 176 H386 A66 60 0 0 1 254 176 Z" fill="var(--primary)" />
      <rect x="292" y="236" width="56" height="10" rx="4" fill="var(--primary)" opacity="0.7" />
      {/* Chopsticks */}
      <line x1="340" y1="168" x2="404" y2="146" stroke="var(--text-muted)" strokeWidth="3.5" strokeLinecap="round" />
      <line x1="346" y1="172" x2="408" y2="156" stroke="var(--text-muted)" strokeWidth="3.5" strokeLinecap="round" />
    </>
  )
}

/** 3. Cầu treo dân sinh Bản Nậm Păm: twin bridge towers, parabolic cables, mountain river. */
function NhipCauArtwork() {
  return (
    <>
      <rect width="640" height="360" fill="var(--primary-soft)" />
      {/* Hills */}
      <path d="M0 240 L145 148 L270 236 L470 156 L640 236 L640 360 L0 360 Z" fill="var(--surface)" />
      {/* River band */}
      <rect x="0" y="274" width="640" height="86" fill="var(--primary)" opacity="0.14" />
      <path
        d="M60 314 Q160 298 260 314 T460 314 T600 314"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.6"
      />
      {/* Bridge towers */}
      <rect x="164" y="102" width="14" height="168" rx="3" fill="var(--primary)" />
      <rect x="462" y="102" width="14" height="168" rx="3" fill="var(--primary)" />
      <line x1="154" y1="124" x2="188" y2="124" stroke="var(--primary)" strokeWidth="4" strokeLinecap="round" />
      <line x1="452" y1="124" x2="486" y2="124" stroke="var(--primary)" strokeWidth="4" strokeLinecap="round" />
      {/* Bridge deck */}
      <rect
        x="52"
        y="232"
        width="536"
        height="12"
        rx="4"
        fill="var(--surface-raised)"
        stroke="var(--primary)"
        strokeWidth="2.5"
      />
      {/* Main suspension cables */}
      <path d="M52 216 Q114 150 171 108" fill="none" stroke="var(--primary)" strokeWidth="3.5" />
      <path d="M171 108 Q320 226 469 108" fill="none" stroke="var(--primary)" strokeWidth="4" />
      <path d="M469 108 Q526 150 588 216" fill="none" stroke="var(--primary)" strokeWidth="3.5" />
      {/* Vertical suspender lines */}
      <g stroke="var(--text-muted)" strokeWidth="2" opacity="0.65">
        <line x1="220" y1="142" x2="220" y2="232" />
        <line x1="270" y1="164" x2="270" y2="232" />
        <line x1="320" y1="170" x2="320" y2="232" />
        <line x1="370" y1="164" x2="370" y2="232" />
        <line x1="420" y1="142" x2="420" y2="232" />
      </g>
    </>
  )
}

/** 4. Ánh sáng học đường: radiating sight aperture & open classroom notebook. */
function AnhSangArtwork() {
  return (
    <>
      <rect width="640" height="360" fill="var(--surface)" />
      {/* Warm radiating halo */}
      <circle cx="320" cy="154" r="118" fill="var(--primary-soft)" />
      <circle cx="320" cy="154" r="78" fill="var(--warning-soft)" />
      {/* Rays */}
      <g stroke="var(--warning)" strokeWidth="3" strokeLinecap="round" opacity="0.75">
        <line x1="320" y1="48" x2="320" y2="66" />
        <line x1="222" y1="90" x2="236" y2="102" />
        <line x1="418" y1="90" x2="404" y2="102" />
        <line x1="196" y1="154" x2="216" y2="154" />
        <line x1="444" y1="154" x2="424" y2="154" />
      </g>
      {/* Clear eye / sight emblem */}
      <path
        d="M226 154 C258 112 382 112 414 154 C382 196 258 196 226 154 Z"
        fill="var(--surface-raised)"
        stroke="var(--primary)"
        strokeWidth="3.5"
      />
      <circle cx="320" cy="154" r="26" fill="var(--primary)" />
      <circle cx="328" cy="146" r="7" fill="var(--primary-fg)" />
      {/* Open schoolbook base */}
      <path
        d="M196 244 Q258 228 320 250 Q382 228 444 244 V296 Q382 280 320 300 Q258 280 196 296 Z"
        fill="var(--surface-raised)"
        stroke="var(--border)"
        strokeWidth="2.5"
      />
      <line x1="320" y1="250" x2="320" y2="300" stroke="var(--border)" strokeWidth="2" />
      <g stroke="var(--primary)" strokeWidth="2.5" strokeLinecap="round" opacity="0.65">
        <line x1="224" y1="264" x2="294" y2="268" />
        <line x1="224" y1="278" x2="286" y2="281" />
        <line x1="346" y1="268" x2="416" y2="264" />
        <line x1="354" y1="281" x2="416" y2="278" />
      </g>
    </>
  )
}

/** 5. Kỳ Sử Đại Việt (back): tabletop hex map, illustrated historical cards, Tran shield crest. */
function KySuArtwork() {
  return (
    <>
      <rect width="640" height="360" fill="var(--accent-soft)" />
      {/* Tabletop hex map motif */}
      <g fill="var(--surface-raised)" stroke="var(--border)" strokeWidth="2">
        <polygon points="150,98 194,74 238,98 238,148 194,172 150,148" />
        <polygon points="244,98 288,74 332,98 332,148 288,172 244,148" fill="var(--surface)" />
        <polygon points="197,178 241,154 285,178 285,228 241,252 197,228" />
        <polygon points="291,178 335,154 379,178 379,228 335,252 291,228" fill="var(--surface)" />
        <polygon points="103,178 147,154 191,178 191,228 147,252 103,228" fill="var(--surface)" />
      </g>
      {/* Fanned strategy cards on right */}
      <rect
        x="398"
        y="96"
        width="120"
        height="168"
        rx="8"
        fill="var(--surface)"
        stroke="var(--border)"
        strokeWidth="2"
        transform="rotate(-8 458 180)"
      />
      <rect
        x="426"
        y="88"
        width="120"
        height="168"
        rx="8"
        fill="var(--surface-raised)"
        stroke="var(--accent)"
        strokeWidth="3"
        transform="rotate(4 486 172)"
      />
      {/* Shield crest on front card */}
      <path
        d="M486 126 L516 140 V172 C516 196 486 212 486 212 C486 212 456 196 456 172 V140 Z"
        fill="var(--accent)"
        opacity="0.9"
      />
      <path d="M486 142 V194 M468 164 H504" stroke="var(--surface-raised)" strokeWidth="3.5" strokeLinecap="round" />
      {/* Game token pieces */}
      <circle cx="241" cy="203" r="16" fill="var(--accent)" />
      <circle cx="241" cy="203" r="6" fill="var(--surface-raised)" />
      <circle cx="335" cy="203" r="12" fill="var(--warning)" opacity="0.85" />
    </>
  )
}

/** 6. Lửa Lò Gốm Chăm Bàu Trúc (back): 4K documentary viewfinder, hand-shaped Cham vessel, kiln flame arcs. */
function LangGomArtwork() {
  return (
    <>
      <rect width="640" height="360" fill="var(--surface)" />
      {/* Warm terracotta glow */}
      <ellipse cx="320" cy="212" rx="170" ry="110" fill="var(--accent-soft)" />
      <ellipse cx="320" cy="236" rx="112" ry="64" fill="var(--warning-soft)" />
      {/* 4K Documentary viewfinder corner brackets */}
      <g fill="none" stroke="var(--text-muted)" strokeWidth="3" strokeLinecap="round" opacity="0.75">
        <path d="M72 92 V60 H108" />
        <path d="M568 92 V60 H532" />
        <path d="M72 268 V300 H108" />
        <path d="M568 268 V300 H532" />
      </g>
      {/* Subtle recording dot & 4K bar */}
      <circle cx="104" cy="92" r="6" fill="var(--accent)" />
      <rect x="120" y="88" width="44" height="8" rx="2" fill="var(--border)" />
      {/* Hand-shaped Cham ceramic vase */}
      <path
        d="M294 114 H346 L338 142 C372 162 384 202 368 246 C358 272 342 284 320 284 C298 284 282 272 272 246 C256 202 268 162 302 142 Z"
        fill="var(--accent)"
      />
      {/* Traditional geometric ceramic bands */}
      <path
        d="M276 196 Q320 212 364 196 M274 222 Q320 238 366 222"
        fill="none"
        stroke="var(--accent-soft)"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
      {/* Warm kiln flame arcs */}
      <path
        d="M230 278 C218 242 232 214 252 198 M410 278 C422 242 408 214 388 198"
        fill="none"
        stroke="var(--warning)"
        strokeWidth="3.5"
        strokeLinecap="round"
      />
    </>
  )
}
