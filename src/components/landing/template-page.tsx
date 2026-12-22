import { cn } from "@/lib/utils"

export type TemplateVariant = "paper" | "report" | "letter"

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
    <div className="my-3" aria-hidden>
      <svg viewBox="0 0 200 70" className="h-auto w-full rounded-[3px] bg-neutral-100" fill="none">
        <path d="M10 60 L45 54 L80 46 L115 40 L150 26 L190 10" stroke="#d96a2b" strokeWidth="2" strokeLinecap="round" />
        <path d="M10 60 L45 58 L80 55 L115 52 L150 47 L190 42" stroke="#a3a3a3" strokeWidth="1.5" strokeDasharray="4 3" strokeLinecap="round" />
      </svg>
      <p className="mt-1 text-center text-[7px] text-neutral-500"><span className="font-semibold text-neutral-700">Figure 1.</span> Cost as noise grows.</p>
    </div>
  )
}

/** A page of one of the app's templates, small. */
export function TemplatePage({ variant }: { variant: TemplateVariant }) {
  return (
    <div
      className={cn(
        "aspect-[1/1.32] w-full overflow-hidden rounded-[4px] bg-white text-neutral-900 shadow-page ring-1 ring-black/5 transition-[padding] duration-500 ease-out",
        variant === "paper" ? "px-[11%] py-[9%]" : "px-[14%] py-[11%]",
      )}
      aria-hidden
    >
      <div key={variant} className="landing-swap">
        {variant === "paper" ? <Paper /> : variant === "report" ? <Report /> : <Letter />}
      </div>
    </div>
  )
}

function Heading({ children }: { children: string }) {
  return <p className="mb-1.5 mt-4 text-[9px] font-semibold">{children}</p>
}

function Paper() {
  return (
    <>
      <div className="text-center">
        <p className="font-display text-[19px] leading-tight">Sorting under noise</p>
        <p className="mt-1 text-[8px] text-neutral-500">M. Okafor · J. Lindqvist</p>
        <div className="mx-auto mt-3 w-[86%] text-left">
          <p className="mb-1 text-[7px] font-semibold text-neutral-600">Abstract</p>
          <Para widths={[100, 96, 98, 72]} />
        </div>
      </div>
      <Heading>1  Introduction</Heading>
      <Para widths={[100, 94, 98, 100, 88, 96, 64]} />
      <Figure />
      <Heading>2  Method</Heading>
      <Para widths={[100, 92, 97, 100, 90, 70]} />
    </>
  )
}

function Report() {
  return (
    <>
      <p className="font-display text-[22px] leading-tight">Third quarter review</p>
      <p className="mt-1.5 text-[8px] text-neutral-500">Operations · October</p>
      <div className="mt-2 h-px w-12 bg-[#d96a2b]" />
      <Heading>1  Summary</Heading>
      <Para widths={[100, 94, 98, 64]} />
      <Heading>2  Findings</Heading>
      <Para widths={[100, 92, 97, 100, 70]} />
      <Figure />
      <Heading>3  Next steps</Heading>
      <Para widths={[96, 88, 72]} />
    </>
  )
}

function Letter() {
  return (
    <>
      <div className="space-y-[3px] text-[8px] text-neutral-600">
        <p className="font-semibold text-neutral-900">Ines Aldana</p>
        <p>14 Harbour Street, Bristol</p>
      </div>
      <p className="mt-6 text-[8px] text-neutral-600">12 October</p>
      <p className="mt-6 text-[9px]">Dear Mr Lindqvist,</p>
      <div className="mt-3 space-y-3.5">
        <Para widths={[100, 96, 98, 100, 58]} />
        <Para widths={[100, 92, 97, 100, 94, 70]} />
        <Para widths={[100, 88, 44]} />
      </div>
      <p className="mt-6 text-[9px]">Yours sincerely,</p>
      <p className="mt-5 text-[9px]">Ines Aldana</p>
    </>
  )
}
