import { cn } from "@/lib/utils"

export type TemplateVariant = "article" | "conference" | "thesis"

/** Grey bars standing in for a paragraph; widths are percentages. */
function Para({ widths }: { widths: number[] }) {
  return (
    <div className="space-y-[5px]" aria-hidden>
      {widths.map((width, index) => (
        <div key={index} className="h-[3px] rounded-full bg-neutral-300" style={{ width: `${width}%` }} />
      ))}
    </div>
  )
}

function Figure() {
  return (
    <div className="my-3 break-inside-avoid" aria-hidden>
      <svg viewBox="0 0 200 70" className="h-auto w-full rounded-[3px] bg-neutral-100" fill="none">
        <path d="M10 60 L45 54 L80 46 L115 40 L150 26 L190 10" stroke="#d96a2b" strokeWidth="2" strokeLinecap="round" />
        <path d="M10 60 L45 58 L80 55 L115 52 L150 47 L190 42" stroke="#a3a3a3" strokeWidth="1.5" strokeDasharray="4 3" strokeLinecap="round" />
      </svg>
      <p className="mt-1 text-center text-[7px] text-neutral-500"><span className="font-semibold text-neutral-700">Figure 1.</span> Cost as noise grows.</p>
    </div>
  )
}

/**
 * The same short paper laid out as an article, a conference paper or a
 * thesis chapter. The words never change; only the layout does.
 */
export function TemplatePage({ variant }: { variant: TemplateVariant }) {
  const thesis = variant === "thesis"
  const conference = variant === "conference"
  return (
    <div
      className={cn(
        "aspect-[1/1.32] w-full overflow-hidden rounded-[4px] bg-white text-neutral-900 shadow-page ring-1 ring-black/5 transition-[padding] duration-500 ease-out",
        thesis ? "px-[14%] py-[11%]" : conference ? "px-[7%] py-[7%]" : "px-[11%] py-[9%]",
      )}
      aria-hidden
    >
      <div key={variant} className="landing-swap">
        {thesis ? (
          <>
            <p className="text-[8px] uppercase tracking-[0.25em] text-neutral-500">Chapter 2</p>
            <p className="mt-1.5 font-display text-[22px] leading-tight">Sorting under noise</p>
            <div className="mt-2 h-px w-12 bg-[#d96a2b]" />
          </>
        ) : (
          <div className="text-center">
            <p className={cn("font-display leading-tight", conference ? "text-[17px]" : "text-[19px]")}>Sorting under noise</p>
            <p className="mt-1 text-[8px] text-neutral-500">M. Okafor · J. Lindqvist</p>
            <div className={cn("mx-auto mt-3 text-left", conference ? "w-full" : "w-[86%]")}>
              <p className="mb-1 text-[7px] font-semibold uppercase tracking-wider text-neutral-600">Abstract</p>
              <Para widths={[100, 96, 98, 72]} />
            </div>
          </div>
        )}

        <div className={cn("mt-4 gap-4", conference && "columns-2")}>
          <p className="mb-1.5 text-[9px] font-semibold">{thesis ? "2.1  Background" : "1  Introduction"}</p>
          <Para widths={[100, 94, 98, 100, 88, 96, 64]} />
          <Figure />
          <p className="mb-1.5 mt-3 text-[9px] font-semibold">{thesis ? "2.2  The cost of a comparison" : "2  Method"}</p>
          <Para widths={[100, 92, 97, 100, 90, 70]} />
          {conference && (
            <>
              <p className="mb-1.5 mt-3 text-[9px] font-semibold">3  Results</p>
              <Para widths={[100, 95, 88, 100, 76]} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}
