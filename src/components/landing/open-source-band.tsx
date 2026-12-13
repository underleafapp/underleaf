import type { ReactNode } from "react"
import { BookOpenTextIcon, FileTextIcon, FolderSimpleIcon, GithubLogoIcon, ClockCounterClockwiseIcon } from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { GITHUB_URL } from "@/components/landing/github-link"
import { Reveal } from "@/components/landing/motion"

function DarkCard({ title, children, art, delay }: { title: string; children: ReactNode; art: ReactNode; delay?: number }) {
  return (
    <Reveal delay={delay} className="grid min-w-0 gap-5 rounded-[20px] bg-white/[0.04] p-2.5 ring-1 ring-white/10 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="px-3.5 pt-3.5 sm:pb-3.5">
        <h3 className="font-display text-xl font-normal text-white">{title}</h3>
        <p className="mt-2 text-[14px] leading-relaxed text-white/60 text-pretty">{children}</p>
      </div>
      <div className="flex items-center rounded-[14px] bg-black/25 px-5 py-4 ring-1 ring-white/5">{art}</div>
    </Reveal>
  )
}

const COMMANDS: ReadonlyArray<{ text: string }> = [
  { text: "underleaf mcp serve" },
  { text: "underleaf read paper.underleaf" },
  { text: "underleaf check paper.underleaf" },
]

function CommandsArt() {
  return (
    <div className="space-y-2 font-mono text-[12.5px] leading-relaxed text-white/80">
      {COMMANDS.map((line) => (
        <p key={line.text}><span className="text-white/30">$ </span>{line.text}</p>
      ))}
    </div>
  )
}

const FILES: ReadonlyArray<{ name: string; icon: typeof FileTextIcon; depth: number; quiet?: boolean }> = [
  { name: "Thesis", icon: FolderSimpleIcon, depth: 0 },
  { name: "thesis.underleaf", icon: FileTextIcon, depth: 1 },
  { name: ".thesis.history", icon: ClockCounterClockwiseIcon, depth: 1, quiet: true },
  { name: "lab notes.underleaf", icon: FileTextIcon, depth: 1 },
  { name: ".lab notes.history", icon: ClockCounterClockwiseIcon, depth: 1, quiet: true },
]

function FilesArt() {
  return (
    <ul className="space-y-2 text-[13px]">
      {FILES.map((file) => (
        <li key={file.name} className={file.quiet ? "flex items-center gap-2 text-white/40" : "flex items-center gap-2 text-white/85"} style={{ paddingLeft: `${file.depth * 1.25}rem` }}>
          <file.icon className="size-4 shrink-0" />
          {file.name}
        </li>
      ))}
    </ul>
  )
}

/** The dark band: open source and private, with the command line and the files that prove it. */
export function OpenSourceBand() {
  return (
    <section id="open-source" className="w-full scroll-mt-28 overflow-hidden rounded-[28px] bg-[#1f1e1c] px-5 py-12 text-white md:px-12 md:py-16">
      <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14">
        <div>
          <Reveal as="h2" className="font-display text-[clamp(2.25rem,4.4vw,3.6rem)] leading-[1.06] font-normal tracking-[-0.02em] text-balance">
            Open source, and <span className="text-[#f3b35a]">private by design.</span>
          </Reveal>
          <Reveal as="p" delay={120} className="mt-5 max-w-lg text-lg leading-relaxed text-white/65 text-balance">
            Underleaf is free under the GPL. Your documents stay on your computer, and anyone can read the code that handles them.
          </Reveal>
          <Reveal delay={220} className="mt-8 flex flex-wrap gap-2">
            <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-sm font-medium text-[#1f1e1c] transition-opacity hover:opacity-90">
              <GithubLogoIcon className="size-4" /> View on GitHub
            </a>
            <Link to="/help" className="inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium text-white/85 ring-1 ring-white/15 transition-colors hover:bg-white/10">
              <BookOpenTextIcon className="size-4" /> Read the help
            </Link>
          </Reveal>
        </div>
        <div className="grid gap-4">
          <DarkCard title="Works from your terminal" art={<CommandsArt />} delay={160}>
            Any agent that speaks MCP can write Underleaf documents, with or without the app open.
          </DarkCard>
          <DarkCard title="Your files, in your folders" art={<FilesArt />} delay={260}>
            Each document is a file with its history beside it. Back it up, sync it or keep it in git.
          </DarkCard>
        </div>
      </div>
    </section>
  )
}
