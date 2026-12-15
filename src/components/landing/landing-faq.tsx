import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion"
import { SectionTitle } from "@/components/landing/landing-card"
import { Reveal } from "@/components/landing/motion"
import { FAQ_ITEMS } from "@/components/landing/landing-copy"


export function LandingFaq() {
  return (
    <section id="questions" className="grid w-full scroll-mt-28 gap-8 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:gap-16">
      <SectionTitle title="Questions.">
        Anything else? Write to <a href="mailto:support@underleaf.xyz" className="text-foreground underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground">support@underleaf.xyz</a>.
      </SectionTitle>

      <Reveal className="rounded-[24px] bg-white px-6 py-2 shadow-[0_0_0_1px_rgb(15_15_25/0.06),0_1px_2px_rgb(15_15_25/0.04)] md:px-8">
        <Accordion className="w-full">
          {FAQ_ITEMS.map((item) => (
            <AccordionItem key={item.value} value={item.value} className="last:border-b-0">
              <AccordionTrigger className="py-4 text-[15px]">{item.question}</AccordionTrigger>
              <AccordionContent className="text-[15px] leading-relaxed text-muted-foreground">{item.answer}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </Reveal>
    </section>
  )
}
