import type { ReactNode } from "react"
import { BookOpenTextIcon, FileTextIcon, FolderSimpleIcon, GithubLogoIcon, ClockCounterClockwiseIcon } from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { GITHUB_URL } from "@/components/landing/github-link"
import { Reveal } from "@/components/landing/motion"
import { TerminalPicture } from "@/components/landing/story/story-sections"

function DarkCard({ title, children, art, delay }: { title: string; children: ReactNode; art: ReactNode; delay?: number }) {
  return (
    <Reveal delay={delay} className="flex min-w-0 flex-col overflow-hidden rounded-[20px] bg-white/[0.04] ring-1 ring-white/10">
      <div className="px-6 pt-6 md:px-7 md:pt-7">
        <h3 className="font-display text-2xl font-normal text-white">{title}</h3>
        <p className="mt-2 max-w-md text-[15px] leading-relaxed text-white/60 text-pretty">{children}</p>
      </div>
      <div className="mx-2.5 mt-6 mb-2.5 flex-1 rounded-[14px] bg-black/30 p-5 ring-1 ring-white/5 md:p-6">{art}</div>
    </Reveal>
  )
}

const COMMANDS: ReadonlyArray<{ text: string; quiet?: boolean }> = [
  { text: "$ underleaf mcp serve" },
  { text: "# gives your agent the Underleaf tools", quiet: true },
  { text: "$ underleaf read paper.underleaf" },
  { text: "# the document, as Markdown", quiet: true },
  { text: "$ underleaf check paper.underleaf" },
  { text: "# broken references and citations", quiet: true },
]

function CommandsArt() {
  return (
    <div className="space-y-2 font-mono text-[13px] leading-relaxed">
      {COMMANDS.map((line) => (
        <p key={line.text} className={line.quiet ? "text-white/40" : "text-white/85"}>{line.text}</p>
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

/** The dark band: open source and private, with the terminal and the files that prove it. */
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
        <Reveal delay={160} className="[&_.story-terminal]:bg-[#141312] [&_.story-terminal]:shadow-[0_0_0_1px_rgb(255_255_255/0.08),0_20px_50px_rgb(0_0_0/0.35)]">
          <TerminalPicture />
        </Reveal>
      </div>

      <div className="mt-10 grid gap-4 md:mt-14 md:grid-cols-2 md:gap-5">
        <DarkCard title="Ask from your terminal" art={<CommandsArt />}>
          Claude, Codex, OpenCode or any agent that speaks MCP can write Underleaf documents through the command line and its MCP server, without the app open.
        </DarkCard>
        <DarkCard title="Your files, in your folders" art={<FilesArt />} delay={120}>
          Each document is a file with its history beside it. Back it up, sync it or keep it in git, like anything else you own.
        </DarkCard>
      </div>
    </section>
  )
}
