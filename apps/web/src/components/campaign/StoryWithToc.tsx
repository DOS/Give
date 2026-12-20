import { StoryTocNav } from "@/components/campaign/StoryTocNav"
import { Markdown } from "@/components/Markdown"
import { extractStoryToc } from "@/lib/story-toc"

export interface StoryWithTocProps {
  summary?: string | null
  story?: string | null
}

/**
 * Renders the campaign story with a Kickstarter-style desktop sticky left Table
 * of Contents whenever the story has at least 2 `h2`/`h3` headings.
 * Collapses cleanly to a single column on mobile or short stories (< 2 headings),
 * and keeps `react-markdown` strictly server-rendered.
 */
export function StoryWithToc({ summary, story }: StoryWithTocProps) {
  const tocItems = story ? extractStoryToc(story) : []
  const showToc = tocItems.length >= 2

  if (!showToc) {
    return (
      <div className="max-w-[68ch] space-y-4">
        {summary && <p className="text-lg font-medium">{summary}</p>}
        {story && <Markdown>{story}</Markdown>}
      </div>
    )
  }

  return (
    <div data-slot="story-with-toc" className="lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:items-start lg:gap-8">
      <StoryTocNav items={tocItems} />
      <div className="max-w-[68ch] min-w-0 space-y-4">
        {summary && <p className="text-lg font-medium">{summary}</p>}
        {story && <Markdown enableHeadingIds>{story}</Markdown>}
      </div>
    </div>
  )
}
