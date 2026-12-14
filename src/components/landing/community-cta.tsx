import { StartCta } from "@/components/landing/start-cta"
import { Reveal } from "@/components/landing/motion"

/** The close: the app icon, one large line and the install button. */
export function CommunityCta() {
  return (
    <section className="relative w-full overflow-hidden rounded-[28px] bg-white px-6 py-20 text-center shadow-[0_0_0_1px_rgb(15_15_25/0.06),0_1px_2px_rgb(15_15_25/0.04)] md:py-28">
      <Reveal className="relative flex flex-col items-center">
        <div>
          <img src="/underleaf-app-icon.svg?v=2" alt="" className="size-16" />
        </div>
        <h2 className="mt-8 font-display text-[clamp(2.5rem,6vw,4.75rem)] leading-[1.04] font-normal tracking-[-0.02em] text-foreground text-balance">
          Free. Private. Yours.
        </h2>
        <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted-foreground text-balance">
          Your documents are files on your computer. No account, and nothing is uploaded.
        </p>
        <div className="mt-8">
          <StartCta />
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          Mac, Windows and Linux <span aria-hidden className="mx-1 text-foreground/25">·</span> Free and open source
        </p>
      </Reveal>
    </section>
  )
}
