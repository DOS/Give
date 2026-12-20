import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
import { sortFaqs, type CampaignFaq } from "@/lib/campaign-faqs"

/**
 * Accessible public FAQ accordion for /chien-dich/[slug] (DOS/Give#316, #504).
 *
 * Built on Give's Radix `Accordion` primitive (`type="multiple"` so visitors
 * can expand and compare multiple answers at once), with `forceMount` on
 * `AccordionContent` so FAQ answer text remains present in SSR HTML for SEO
 * crawlability and print output while closed panels stay hidden (`display: none`)
 * from layout, keyboard tab order, and screen readers. Plain text rendering
 * prevents any raw HTML/Markdown injection.
 */
export function CampaignFaqAccordion({
  faqs,
  srOnlyHeading = false,
}: {
  faqs: readonly CampaignFaq[]
  srOnlyHeading?: boolean
}) {
  const ordered = sortFaqs(faqs)
  if (ordered.length === 0) return null

  return (
    <section id="hoi-dap" aria-labelledby="faq-heading" className="scroll-mt-24">
      <h2 id="faq-heading" className={srOnlyHeading ? "sr-only" : "text-h2"}>
        Câu hỏi thường gặp
      </h2>
      <Accordion type="multiple" className={srOnlyHeading ? "card" : "mt-6 card"}>
        {ordered.map((faq) => (
          <AccordionItem key={faq.id} value={faq.id} className="px-4 py-1 sm:px-6">
            <AccordionTrigger>
              <span className="min-w-0 break-words">{faq.question}</span>
            </AccordionTrigger>
            <AccordionContent forceMount>
              <p className="max-w-[68ch] text-base break-words whitespace-pre-line text-fg">{faq.answer}</p>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  )
}
