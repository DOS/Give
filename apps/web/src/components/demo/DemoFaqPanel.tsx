"use client"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/Accordion"
import { InfoTip } from "@/components/ui/InfoTip"
import { DEMO_SAMPLE_BADGE, type DemoFaqItem } from "@/lib/demo-campaign-shared"

export interface DemoFaqPanelProps {
  projectTitle: string
  faqs: readonly DemoFaqItem[]
}

/**
 * Project-specific Vietnamese FAQ disclosure built on Give's accessible Radix
 * Accordion primitive (DOS/Give#984). Uses `headingLevel="h4"` to stay
 * strictly sequential under the panel's `h3` heading.
 */
export function DemoFaqPanel({ projectTitle, faqs }: DemoFaqPanelProps) {
  const defaultOpen = faqs[0] ? [faqs[0].id] : []

  return (
    <div data-demo-faq-panel className="min-w-0 space-y-4">
      <div className="flex items-center gap-2">
        <h3 className="text-h3 text-fg">Câu hỏi thường gặp ({faqs.length})</h3>
        <InfoTip label={`Giải thích mục hỏi đáp của ${projectTitle}`}>
          Bộ câu hỏi được biên soạn riêng cho từng dự án mẫu nhằm minh họa cách đơn vị tổ chức giải đáp minh bạch về kỹ
          thuật, chứng từ và tiến độ ({DEMO_SAMPLE_BADGE.toLowerCase()}).
        </InfoTip>
      </div>

      <div className="card p-4 sm:p-6">
        <Accordion type="multiple" defaultValue={defaultOpen}>
          {faqs.map((item) => (
            <AccordionItem key={item.id} value={item.id} data-demo-faq-item={item.id}>
              <AccordionTrigger headingLevel="h4">{item.question}</AccordionTrigger>
              <AccordionContent forceMount>
                <p className="max-w-[68ch] text-base leading-relaxed text-muted">{item.answer}</p>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </div>
  )
}
