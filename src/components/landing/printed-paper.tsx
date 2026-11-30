import type { ReactNode } from "react"
import { Reveal } from "@/components/landing/motion"
import { cn } from "@/lib/utils"

/** A block on the page with a typeset note in the margin naming it. Notes
 * alternate sides on wide screens and sit above the block on narrow ones. */
function Annotated({ note, side, children }: { note: string; side: "left" | "right"; children: ReactNode }) {
  return (
    <div className="relative">
      <p
        className={cn(
          "mb-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#d96a2b]",
          "lg:absolute lg:top-1 lg:mb-0 lg:w-40 lg:normal-case lg:tracking-normal lg:text-[13px] lg:font-medium lg:text-foreground/70",
          side === "left" ? "lg:right-[calc(100%+4.5rem)] lg:text-right" : "lg:left-[calc(100%+4.5rem)]",
        )}
      >
        {note}
        <span
          className={cn("absolute top-[0.7em] hidden h-px w-12 bg-[#d96a2b]/60 lg:block", side === "left" ? "-right-14" : "-left-14")}
          aria-hidden
        />
      </p>
      {children}
    </div>
  )
}

function Lines({ widths }: { widths: number[] }) {
  return (
    <div className="space-y-[7px]" aria-hidden>
      {widths.map((width, index) => <div key={index} className="h-[5px] rounded-full bg-neutral-200" style={{ width: `${width}%` }} />)}
    </div>
  )
}

/** One printed paper showing the blocks a document is made of. */
export function PrintedPaper() {
  return (
    <Reveal className="relative mx-auto w-full max-w-[600px] rounded-[4px] bg-white px-7 py-10 text-neutral-900 shadow-page ring-1 ring-black/5 sm:px-14 sm:py-14 dark:bg-[oklch(0.96_0_0)]">
      <div className="space-y-9 text-[13.5px] leading-relaxed">
        <Annotated note="Title block" side="left">
          <div className="text-center">
            <p className="font-display text-[26px] leading-tight">Sorting under noise</p>
            <p className="mt-1.5 text-xs text-neutral-500">Maya Okafor¹ · Jonas Lindqvist²</p>
            <p className="text-[11px] text-neutral-400">¹ University of Lagos · ² KTH Stockholm</p>
          </div>
        </Annotated>

        <Annotated note="Theorems and proofs, numbered for you" side="right">
          <p>
            <span className="font-semibold">Lemma 3</span> <span className="text-neutral-500">(Amplification).</span>{" "}
            <span className="italic text-neutral-700">Repeating each comparison k times lowers the error to e</span>
            <sup className="font-serif italic">−ck</sup>.
          </p>
          <p className="mt-1 text-neutral-700"><span className="italic">Proof.</span> By a Chernoff bound on the majority vote. <span className="float-right">∎</span></p>
        </Annotated>

        <Annotated note="Equations" side="left">
          <p className="flex items-center justify-center font-serif text-[22px]">
            <span className="flex-1" />
            <span><span className="italic">T</span>(<span className="italic">n</span>) = Σ<sub className="italic">i</sub> <span className="italic">p</span><sub className="italic">i</sub> log<sub>2</sub><span className="italic"> n</span></span>
            <span className="flex-1 text-right font-sans text-sm text-neutral-500">(4)</span>
          </p>
        </Annotated>

        <Annotated note="Citations and cross-references that keep their numbers" side="right">
          <p className="text-neutral-700">
            As <span className="text-[#b4541c]">Figure 2</span> shows, the bound in <span className="text-[#b4541c]">Equation (4)</span> is tight <span className="text-[#b4541c]">[2, p. 4]</span>, and it holds for any noise below one half.
          </p>
          <div className="mt-3"><Lines widths={[100, 96, 72]} /></div>
        </Annotated>

        <Annotated note="Charts and captioned figures" side="left">
          <figure>
            <svg viewBox="0 0 300 110" className="w-full" fill="none" aria-hidden>
              {[20, 45, 70, 95].map((y) => <line key={y} x1="10" x2="290" y1={y} y2={y} stroke="#e5e5e5" />)}
              {[32, 48, 40, 66, 58, 80].map((height, index) => (
                <rect key={index} x={22 + index * 46} y={95 - height} width="26" height={height} rx="2" fill={index === 5 ? "#d96a2b" : "#d4d4d4"} />
              ))}
            </svg>
            <figcaption className="mt-2 text-center text-xs text-neutral-500"><span className="font-semibold text-neutral-700">Figure 2.</span> Comparisons per key as noise grows.</figcaption>
          </figure>
        </Annotated>

        <Annotated note="Bibliography, in ten citation styles" side="right">
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">References</p>
          <p className="mt-2 pl-6 -indent-6 text-xs text-neutral-700">[2] Feige, U., Raghavan, P., Peleg, D. and Upfal, E. <span className="italic">Computing with noisy information.</span> SIAM J. Comput., 1994.</p>
        </Annotated>
      </div>
    </Reveal>
  )
}

/** The pages that aren't papers: a resume and an invoice, side by side. */
export function OtherPages() {
  return (
    <div className="mx-auto mt-12 grid max-w-[600px] grid-cols-2 gap-5 sm:gap-8">
      <Reveal><div className="-rotate-[1.5deg] aspect-[1/1.12] rounded-[4px] bg-white p-5 text-[10px] leading-snug text-neutral-700 shadow-page ring-1 ring-black/5 sm:p-7 sm:text-[11px] dark:bg-[oklch(0.96_0_0)]">
        <p className="font-title text-[15px] text-neutral-900 sm:text-lg">Maya Okafor</p>
        <p className="text-neutral-500">maya@example.com · Lagos</p>
        <p className="mt-3 border-b border-neutral-200 pb-0.5 text-[9px] font-semibold uppercase tracking-wider text-neutral-900">Experience</p>
        <p className="mt-1.5 flex justify-between gap-2"><span className="font-medium text-neutral-900">Data Analyst, Paystack</span><span className="shrink-0 text-neutral-500">2023–now</span></p>
        <p className="text-neutral-500">Cut report time from days to hours.</p>
        <p className="mt-3 border-b border-neutral-200 pb-0.5 text-[9px] font-semibold uppercase tracking-wider text-neutral-900">Education</p>
        <p className="mt-1.5 font-medium text-neutral-900">BSc Statistics, University of Lagos</p>
        <div className="mt-3"><Lines widths={[100, 80]} /></div>
      </div></Reveal>
      <Reveal delay={120}><div className="rotate-[1.5deg] aspect-[1/1.12] rounded-[4px] bg-white p-5 text-[10px] text-neutral-700 shadow-page ring-1 ring-black/5 sm:p-7 sm:text-[11px] dark:bg-[oklch(0.96_0_0)]">
        <div className="flex items-baseline justify-between">
          <p className="font-title text-[15px] text-neutral-900 sm:text-lg">Invoice</p>
          <p className="text-neutral-500">#0042</p>
        </div>
        <p className="text-neutral-500">Due 15 Dec</p>
        <div className="mt-4 space-y-1.5 border-y border-neutral-200 py-2">
          <p className="flex justify-between"><span>Logo design</span><span>$1,200</span></p>
          <p className="flex justify-between"><span>Brand guide</span><span>$800</span></p>
          <p className="flex justify-between text-neutral-500"><span>Tax</span><span>$0</span></p>
        </div>
        <p className="mt-2 flex justify-between font-semibold text-neutral-900"><span>Total</span><span>$2,000</span></p>
      </div></Reveal>
    </div>
  )
}
