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
          "mb-1.5 text-[10px] font-semibold text-[#d96a2b]",
          "lg:absolute lg:top-1 lg:mb-0 lg:w-40 lg:text-[13px] lg:font-medium lg:text-foreground/70",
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
    <Reveal className="relative mx-auto w-full max-w-[600px] rounded-[4px] bg-white px-7 py-10 text-neutral-900 shadow-page ring-1 ring-black/5 sm:px-14 sm:py-14">
      <div className="space-y-9 text-[13.5px] leading-relaxed">
        <Annotated note="Title block" side="left">
          <div className="text-center">
            <p className="font-display text-[26px] leading-tight">Sorting under noise</p>
            <p className="mt-1.5 text-xs text-neutral-500">Maya Okafor¹ · Jonas Lindqvist²</p>
            <p className="text-[11px] text-neutral-400">¹ University of Lagos · ² KTH Stockholm</p>
          </div>
        </Annotated>

        <Annotated note="Callouts for notes and warnings" side="right">
          <div className="rounded-r-md border-l-[3px] border-[#d96a2b] bg-[#f7f3ee] px-3 py-2 text-[12.5px] text-neutral-700">
            <span className="font-semibold text-neutral-900">Tip.</span> Repeating each comparison three times already halves the expected cost.
          </div>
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
          <p className="text-xs font-semibold text-neutral-500">References</p>
          <p className="mt-2 pl-6 -indent-6 text-xs text-neutral-700">[2] Feige, U., Raghavan, P., Peleg, D. and Upfal, E. <span className="italic">Computing with noisy information.</span> SIAM J. Comput., 1994.</p>
        </Annotated>
      </div>
    </Reveal>
  )
}

/** The pages that aren't papers: a cover and a one-page brief, side by side. */
export function OtherPages() {
  return (
    <div className="mx-auto mt-12 grid max-w-[600px] grid-cols-2 gap-5 sm:gap-8">
      <Reveal><div className="-rotate-[1.5deg] aspect-[1/1.12] rounded-[4px] bg-white p-5 text-[10px] leading-snug text-neutral-700 shadow-page ring-1 ring-black/5 sm:p-7 sm:text-[11px]">
        <div className="flex h-full flex-col items-center justify-center text-center">
          <p className="text-[8px] font-semibold tracking-[0.18em] text-neutral-400">Operations</p>
          <p className="mt-3 font-display text-[19px] leading-tight text-neutral-900 sm:text-[23px]">Quarterly review</p>
          <span className="mt-3 h-px w-10 bg-[#d96a2b]" aria-hidden />
          <p className="mt-3 text-neutral-500">Maya Okafor · October 2026</p>
        </div>
      </div></Reveal>
      <Reveal><div className="rotate-[1.5deg] aspect-[1/1.12] rounded-[4px] bg-white p-5 text-[10px] leading-snug text-neutral-700 shadow-page ring-1 ring-black/5 sm:p-7 sm:text-[11px]">
        <p className="font-title text-[15px] text-neutral-900 sm:text-lg">Agency at a glance</p>
        <table className="mt-2 w-full border-collapse border-y border-neutral-200 text-[9px] sm:text-[10px]">
          <thead>
            <tr className="text-neutral-500">
              <th className="py-1 text-left font-medium">Measure</th>
              <th className="py-1 text-right font-medium">April</th>
              <th className="py-1 text-right font-medium">May</th>
            </tr>
          </thead>
          <tbody>
            <tr><td className="py-0.5">Requests</td><td className="py-0.5 text-right tabular-nums">800</td><td className="py-0.5 text-right tabular-nums">1,000</td></tr>
            <tr><td className="py-0.5">Escalations</td><td className="py-0.5 text-right tabular-nums">200</td><td className="py-0.5 text-right tabular-nums">180</td></tr>
            <tr><td className="py-0.5">Time per request</td><td className="py-0.5 text-right tabular-nums">12 min</td><td className="py-0.5 text-right tabular-nums">9 min</td></tr>
          </tbody>
        </table>
        <p className="mt-2.5 text-[8px] font-semibold tracking-wide text-neutral-500">Timeline</p>
        <div className="mt-1.5 space-y-1.5 border-l border-neutral-200 pl-2.5">
          {[["Week 1", "Pilot starts"], ["Week 2", "First review"], ["Week 4", "Expand or pause"]].map(([date, event]) => (
            <p key={date} className="relative">
              <span className="absolute -left-[14px] top-[0.38em] size-1.5 rounded-full bg-[#d96a2b]" aria-hidden />
              <span className="font-medium text-neutral-900">{date}</span> <span className="text-neutral-500">{event}</span>
            </p>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 border-t border-neutral-200 pt-2">
          <div>
            <div className="h-5 border-b border-neutral-300" />
            <p className="mt-1 text-[8px] text-neutral-500">Signed</p>
          </div>
          <div>
            <div className="h-5 border-b border-neutral-300" />
            <p className="mt-1 text-[8px] text-neutral-500">Date</p>
          </div>
        </div>
      </div></Reveal>
    </div>
  )
}
