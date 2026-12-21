import { useRef } from "react"
import { CheckIcon, FileTextIcon, LinkIcon } from "@underleaf/document-export/product-icons"
import { TextLines } from "@/components/landing/landing-art"
import { useLoop } from "@/components/landing/motion"
import { cn } from "@/lib/utils"

/** The pictures for sharing, the two views, the editor in a browser and the app's library. */

/** A window's top edge: three quiet dots and an optional address. */
function WindowBar({ address }: { address?: string }) {
  return (
    <div className="flex items-center gap-3 border-b border-[rgb(15_15_25/0.06)] px-3 py-2">
      <span className="flex gap-1.5" aria-hidden>
        {[0, 1, 2].map((dot) => <span key={dot} className="size-2 rounded-full bg-foreground/12" />)}
      </span>
      {address && (
        <span className="mx-auto truncate rounded-md bg-[#f4f4f5] px-3 py-0.5 font-mono text-[10.5px] text-muted-foreground">{address}</span>
      )}
    </div>
  )
}

/** The Share popover: the link is made, then copied, then held a moment. */
export function ShareArt() {
  const ref = useRef<HTMLDivElement>(null)
  const frame = useLoop(ref, 8, 700)
  const copied = frame >= 3
  return (
    <div ref={ref} className="w-full max-w-[380px] space-y-3">
      <div className="rounded-xl bg-white p-4 text-[12px] shadow-[0_0_0_1px_rgb(15_15_25/0.08),0_8px_24px_rgb(15_15_25/0.08)]">
        <p className="font-medium text-foreground">Share</p>
        <p className="mt-1 leading-relaxed text-muted-foreground">Anyone with the link can read it.</p>
        <div className="mt-3 flex items-center gap-2 rounded-lg bg-[#f4f4f5] py-1.5 pr-1.5 pl-2.5">
          <LinkIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground/80">underleaf.xyz/s/q3-results</span>
          <span className={cn("flex h-6 items-center gap-1 rounded-md px-2.5 text-[11px] font-medium transition-colors duration-300", copied ? "bg-[#e1f4e8] text-[#23784a]" : "bg-foreground text-background")}>
            {copied ? <><CheckIcon className="size-3" strokeWidth={2.4} /> Copied</> : "Copy"}
          </span>
        </div>
      </div>
      <div className={cn("overflow-hidden rounded-xl bg-white shadow-[0_0_0_1px_rgb(15_15_25/0.06)] transition-[opacity,transform] duration-500", copied ? "translate-y-0 opacity-100" : "translate-y-1 opacity-40")}>
        <WindowBar address="underleaf.xyz/s/q3-results" />
        <div className="px-6 py-4">
          <p className="font-display text-[15px] text-foreground">Q3 results</p>
          <TextLines className="mt-2.5" widths={[100, 94, 72]} />
        </div>
      </div>
    </div>
  )
}

/** A short page drawn in lines, with a heading and a small figure. */
function MiniPage({ figure }: { figure?: boolean }) {
  return (
    <div className="space-y-2">
      <div className="h-1.5 w-2/5 rounded-full bg-foreground/35" />
      <TextLines widths={[100, 92, 97, 64]} />
      {figure && <div className="h-7 rounded-md bg-[#e0f0fb]" />}
      <TextLines widths={[100, 86]} />
    </div>
  )
}

/** The view switch flips between one long column and pages laid side by side. */
export function ViewsArt() {
  const ref = useRef<HTMLDivElement>(null)
  const frame = useLoop(ref, 6, 1100)
  const pages = frame >= 3
  return (
    <div ref={ref} className="w-full max-w-[400px]">
      <div className="mx-auto mb-4 flex w-fit rounded-lg bg-[#ececee] p-0.5 text-[11px] font-medium" aria-hidden>
        <span className={cn("rounded-md px-3 py-1 transition-colors duration-300", pages ? "text-muted-foreground" : "bg-white text-foreground shadow-xs")}>Continuous</span>
        <span className={cn("rounded-md px-3 py-1 transition-colors duration-300", pages ? "bg-white text-foreground shadow-xs" : "text-muted-foreground")}>Pages</span>
      </div>
      <div className="relative h-[176px]">
        <div style={{ maskImage: "linear-gradient(to bottom, black 75%, transparent)" }} className={cn("absolute inset-x-6 top-0 bottom-0 overflow-hidden rounded-t-lg bg-white px-5 py-4 shadow-[0_0_0_1px_rgb(15_15_25/0.06)] transition-[opacity,transform] duration-500", pages ? "scale-95 opacity-0" : "scale-100 opacity-100")}>
          <div className="space-y-3"><MiniPage figure /><MiniPage /></div>
        </div>
        <div className={cn("absolute inset-0 flex justify-center gap-3 transition-[opacity,transform] duration-500", pages ? "scale-100 opacity-100" : "scale-105 opacity-0")}>
          {[true, false].map((figure, index) => (
            <div key={index} className="flex aspect-[1/1.3] h-full flex-col rounded-md bg-white px-3.5 py-3.5 shadow-[0_0_0_1px_rgb(15_15_25/0.06),0_2px_6px_rgb(15_15_25/0.06)]">
              <MiniPage figure={figure} />
              <span className="mt-auto self-center text-[8px] text-muted-foreground">{index + 1}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/** A chat hands over a link, and the document opens in a browser with the agent still writing. */
export function BrowserArt() {
  const ref = useRef<HTMLDivElement>(null)
  const frame = useLoop(ref, 8, 650)
  const lines = Math.min(frame, 4)
  return (
    <div ref={ref} className="w-full max-w-[400px] space-y-3 text-[12px]">
      <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-[#ececee] px-3.5 py-2 text-foreground/85">Open the report so I can read along.</div>
      <div className="w-fit max-w-[90%] rounded-2xl rounded-bl-md bg-white px-3.5 py-2 text-foreground/85 shadow-[0_0_0_1px_rgb(15_15_25/0.06)]">
        Here it is: <span className="text-[#2f86c4] underline underline-offset-2">Open in your browser</span>
      </div>
      <div className="overflow-hidden rounded-xl bg-white shadow-[0_0_0_1px_rgb(15_15_25/0.08),0_8px_24px_rgb(15_15_25/0.06)]">
        <WindowBar address="127.0.0.1/live/report" />
        <div className="space-y-2 px-6 py-4">
          <p className="font-display text-[15px] text-foreground">Field report</p>
          <TextLines widths={[100, 90, 96, 70].slice(0, lines)} />
          <span className="inline-block h-3 w-[2px] animate-pulse bg-violet-500 align-middle" aria-hidden />
        </div>
      </div>
    </div>
  )
}

const LIBRARY: ReadonlyArray<{ title: string; when: string }> = [
  { title: "Q3 results", when: "Just now" },
  { title: "Thesis, chapter 2", when: "Today" },
  { title: "Field report", when: "Yesterday" },
  { title: "Grant proposal", when: "Monday" },
]

/** The app's library: the documents your agents wrote, newest first. */
export function LibraryArt() {
  return (
    <div className="w-full max-w-[420px] overflow-hidden rounded-xl bg-white text-[12px] shadow-[0_0_0_1px_rgb(15_15_25/0.08),0_8px_24px_rgb(15_15_25/0.06)]">
      <WindowBar />
      <div className="flex items-center justify-between px-4 pt-3 pb-1">
        <p className="font-display text-[15px] text-foreground">Documents</p>
        <span className="rounded-md bg-[#f4f4f5] px-2 py-0.5 text-[11px] text-muted-foreground">Search</span>
      </div>
      <ul className="divide-y divide-[rgb(15_15_25/0.06)] px-2 pb-2">
        {LIBRARY.map((doc, index) => (
          <li key={doc.title} className={cn("flex items-center gap-2.5 rounded-lg px-2 py-2.5", index === 0 && "bg-[#f4f4f5]")}>
            <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-foreground/90">{doc.title}</span>
            <span className="shrink-0 text-[11px] text-muted-foreground">{doc.when}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
