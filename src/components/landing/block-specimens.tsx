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

      <Specimen index={4} label="Mermaid diagrams">
        <svg viewBox="0 0 200 70" className="h-20 w-full text-foreground" fill="none" aria-hidden>
          {[
            { x: 4, label: "Notes" },
            { x: 72, label: "Agent" },
            { x: 140, label: "PDF" },
          ].map((node) => (
            <g key={node.label}>
              <rect x={node.x} y="22" width="56" height="26" rx="6" stroke="currentColor" strokeOpacity="0.5" className="fill-current" fillOpacity="0.05" />
              <text x={node.x + 28} y="39" textAnchor="middle" fontSize="10" className="fill-current" fontFamily="system-ui">{node.label}</text>
            </g>
          ))}
          <path d="M60 35h10M128 35h10" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.5" />
          <path d="M67 31l4 4-4 4M135 31l4 4-4 4" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </Specimen>

      <Specimen index={5} label="Bibliography">
        <ol className="w-full space-y-1.5 text-left text-[11.5px] leading-snug text-foreground/80">
          <li><span className="text-muted-foreground">[1]</span> J. Doe and R. Roe, “Sorting with noisy comparisons,” <span className="italic">J. Algorithms</span>, 2021.</li>
          <li><span className="text-muted-foreground">[2]</span> A. Smith, <span className="italic">Probabilistic Methods</span>. 3rd ed., 2019.</li>
        </ol>
      </Specimen>
    </div>
  )
}
