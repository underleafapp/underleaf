import { Doodle, Scrawl } from "@/components/landing/doodles"
import { DoodleAvatar } from "@/components/landing/doodle-avatar"

/** Margin doodles placed between landing sections. Each variant is a fixed
 * arrangement so the page looks hand-decorated rather than random. */

const LAYOUTS = {
  a: (
    <>
      <Doodle kind="spiral" className="absolute left-[2%] -top-10 h-16 w-16 rotate-12" />
      <Doodle kind="star" className="absolute right-[6%] -top-24 h-10 w-10 text-foreground/55" />
      <Doodle kind="dots" className="absolute right-[12%] top-6 h-6 w-12" />
    </>
  ),
  b: (
    <>
      <Doodle kind="loop" className="absolute left-[4%] -top-16 h-10 w-36 -rotate-6" />
      <div className="absolute right-[3%] -top-24 flex flex-col items-center gap-1">
        <DoodleAvatar name="Lena" className="size-14 rotate-6 rounded-full bg-background" ring={false} />
        <Scrawl className="text-2xl">cited it, done</Scrawl>
      </div>
    </>
  ),
  c: (
    <>
      <Doodle kind="zigzag" className="absolute right-[4%] -top-12 h-6 w-28 -rotate-3" />
      <Doodle kind="burst" className="absolute left-[7%] -top-20 h-12 w-12" />
      <Doodle kind="heart" className="absolute left-[14%] top-2 h-7 w-7 -rotate-12" />
    </>
  ),
  d: (
    <>
      <div className="absolute left-[2%] -top-24 flex flex-col items-center gap-1">
        <DoodleAvatar name="Kenji" className="size-14 -rotate-6 rounded-full bg-background" ring={false} />
        <Scrawl className="text-2xl">wait, it compiles?</Scrawl>
      </div>
      <Doodle kind="squiggle" className="absolute right-[5%] -top-14 h-8 w-32 rotate-6" />
      <Doodle kind="star" className="absolute right-[16%] top-0 h-8 w-8 text-foreground/55" />
    </>
  ),
  e: (
    <>
      <Doodle kind="scribble" className="absolute left-[5%] -top-16 h-12 w-24 -rotate-12" />
      <Doodle kind="spiral" className="absolute right-[4%] -top-20 h-14 w-14" />
    </>
  ),
}

export function DoodleScatter({ variant }: { variant: keyof typeof LAYOUTS }) {
  return (
    <div className="pointer-events-none relative mb-0 hidden h-0 w-full max-w-6xl text-foreground/40 lg:block" aria-hidden>
      {LAYOUTS[variant]}
    </div>
  )
}
