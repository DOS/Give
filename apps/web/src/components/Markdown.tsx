import ReactMarkdown from "react-markdown"

import { createHeadingIdGenerator } from "@/lib/story-toc"

interface HastNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

function extractHastText(node: HastNode): string {
  if (node.type === "text" && typeof node.value === "string") return node.value
  if (!Array.isArray(node.children)) return ""
  return node.children.map(extractHastText).join("")
}

/**
 * Rehype plugin assigning deterministic, collision-safe anchor IDs and
 * `scroll-mt-28` to top-level `h2` and `h3` elements, matching `extractStoryToc`.
 */
function rehypeStoryHeadingIds() {
  return (tree: HastNode) => {
    if (!Array.isArray(tree.children)) return
    const nextHeadingId = createHeadingIdGenerator()
    for (const child of tree.children) {
      if (child.type !== "element" || (child.tagName !== "h2" && child.tagName !== "h3")) continue
      const text = extractHastText(child).replace(/\s+/g, " ").trim()
      if (!text) continue

      const id = nextHeadingId(text)
      const props = (child.properties ??= {})
      props.id = id

      const existing = props.className
      if (Array.isArray(existing)) {
        if (!existing.includes("scroll-mt-28")) existing.push("scroll-mt-28")
      } else if (typeof existing === "string" && existing.length > 0) {
        if (!existing.split(/\s+/).includes("scroll-mt-28")) {
          props.className = `${existing} scroll-mt-28`
        }
      } else {
        props.className = ["scroll-mt-28"]
      }
    }
  }
}

const HEADING_ID_PLUGINS = [rehypeStoryHeadingIds]

/**
 * Renders organizer-written markdown. Raw HTML is never rendered (the
 * react-markdown default), unsafe link protocols are dropped by its default
 * urlTransform, and images are left out so a story cannot load third-party
 * trackers; links open as user content.
 */
export function Markdown({ children, enableHeadingIds = false }: { children: string; enableHeadingIds?: boolean }) {
  return (
    <div className="space-y-4 text-fg [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-4 [&_blockquote]:border-border [&_blockquote]:pl-4 [&_h1]:text-h2 [&_h2]:text-h2 [&_h3]:text-h3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6">
      <ReactMarkdown
        disallowedElements={["img"]}
        unwrapDisallowed
        rehypePlugins={enableHeadingIds ? HEADING_ID_PLUGINS : undefined}
        components={{
          a: ({ href, children: label }) => (
            <a href={href} rel="nofollow ugc noopener noreferrer" target="_blank">
              {label}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}
