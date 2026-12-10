import { Progress, type ProgressSize, type ProgressTone } from "@/components/ui/Progress"

/**
 * Funding progress: a primary bar on a border-colored track, 4px radius. `label`
 * names it for screen readers (the visible figures sit next to it).
 */
export function ProgressBar({
  percent,
  className,
  label = "Tiến độ gây quỹ",
  size = "md",
  tone = "primary",
}: {
  percent: number
  className?: string
  label?: string
  /** sm is 6px (cards), md is 8px (funding box, receipt). */
  size?: Extract<ProgressSize, "sm" | "md">
  tone?: ProgressTone
}) {
  const value = Math.max(0, Math.min(100, percent))
  return <Progress value={value} max={100} size={size} tone={tone} aria-label={label} className={className} />
}
