import { landingPaperCard } from "@/components/landing/landing-card"
import type { ReactNode } from "react"
import { MiniCharts } from "@/components/landing/landing-art"
import { Reveal } from "@/components/landing/motion"

/** Rendered previews of a few blocks, shown above the full block list. */

function Specimen({ label, children, index }: { label: string; children: ReactNode; index: number }) {
  return (
    <Reveal as="figure" delay={(index % 3) * 110} tilt={index % 2 ? 0.6 : -0.6} className={`${landingPaperCard} flex flex-col transition-transform hover:-translate-y-0.5`}>
      <div className="flex flex-1 items-center justify-center px-5 py-6">{children}</div>
      <figcaption className="border-t border-dashed border-[rgb(15_15_25/0.12)] px-4 py-2.5 text-xs font-medium text-muted-foreground">{label}</figcaption>
    </Reveal>
  )
}

export function BlockSpecimens() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      <Specimen index={0} label="Theorems & proofs">
        <div className="w-full space-y-2 text-left text-[13px] leading-relaxed">
          <p>
            <span className="font-semibold">Lemma 3</span> <span className="text-muted-foreground">(Amplification).</span>{" "}
            <span className="italic text-foreground/80">Repeating each comparison k times lowers the error to e</span>
            <sup className="font-serif italic">−ck</sup>.
          </p>
          <p className="text-foreground/80">
            <span className="italic">Proof.</span> By a Chernoff bound on the majority vote. <span className="ml-1">∎</span>
          </p>
        </div>
      </Specimen>

      <Specimen index={1} label="Equations">
        <p className="font-serif text-xl text-foreground">
          <span className="italic">T</span>(<span className="italic">n</span>) = Σ
          <sub className="italic">i</sub> <span className="italic">p</span>
          <sub className="italic">i</sub> log<span className="text-base">₂</span>
          <span className="italic"> n</span>
          <span className="ml-4 font-sans text-sm text-muted-foreground">(4)</span>
        </p>
      </Specimen>

      <Specimen index={2} label="Citations & cross-references">
        <p className="text-left text-[13px] leading-[2] text-foreground/80">
          As{" "}
          <span className="rounded bg-muted px-1.5 py-0.5 text-[12px] font-medium text-foreground">Figure 2</span> shows, the bound in{" "}
          <span className="rounded bg-muted px-1.5 py-0.5 text-[12px] font-medium text-foreground">Equation (4)</span> is tight{" "}
          <span className="rounded bg-muted px-1.5 py-0.5 text-[12px] font-medium text-foreground">[2, p. 4]</span>.
        </p>
      </Specimen>

      <Specimen index={3} label="Charts & figures">
        <MiniCharts className="h-20 w-full" />
      </Specimen>

      <Specimen index={4} label="Resumes">
        <div className="w-full text-left text-[11px] leading-snug text-foreground/80">
          <p className="font-title text-[15px] text-foreground">Maya Okafor</p>
          <p className="text-[10px] text-muted-foreground">maya@example.com · Lagos</p>
          <p className="mt-2 border-b border-foreground/15 pb-0.5 text-[9.5px] font-semibold tracking-wider text-foreground uppercase">Experience</p>
          <p className="mt-1.5 flex justify-between"><span className="font-medium text-foreground">Data Analyst, Paystack</span><span className="text-muted-foreground">2023–now</span></p>
          <p className="text-muted-foreground">Cut report time from days to hours.</p>
        </div>
      </Specimen>

      <Specimen index={5} label="Invoices">
        <div className="w-full text-left text-[11px] text-foreground/80">
          <div className="flex items-baseline justify-between">
            <p className="font-title text-[15px] text-foreground">Invoice</p>
            <p className="text-[10px] text-muted-foreground">#0042 · due 15 Dec</p>
          </div>
          <div className="mt-2 space-y-1 border-y border-foreground/10 py-1.5">
            <p className="flex justify-between"><span>Logo design</span><span>$1,200</span></p>
            <p className="flex justify-between"><span>Brand guide</span><span>$800</span></p>
          </div>
          <p className="mt-1.5 flex justify-between font-semibold text-foreground"><span>Total</span><span>$2,000</span></p>
        </div>
      </Specimen>
    </div>
  )
}
