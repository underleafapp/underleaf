export function LandingScreenshot() {
  return (
    <div className="relative w-full max-w-6xl -mt-16 md:-mt-12 z-10 max-sm:-mx-3 max-sm:px-2 sm:mx-auto sm:px-6 pb-10 md:pb-16">
      <div className="relative overflow-hidden rounded-2xl border border-border/70 bg-muted/30 p-1.5 shadow-2xl shadow-foreground/10 sm:p-3">
        <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-primary/10 to-transparent pointer-events-none" />
        <img
          src="/screenshot.jpeg"
          alt="Underleaf workspace showing a block-based editor, AI writing controls, and a live academic document preview"
          className="relative mx-auto rounded-xl object-contain w-full max-h-[700px] object-top shadow-xl ring-1 ring-foreground/10"
          draggable={false}
        />
      </div>
      <div className="relative -mt-5 flex flex-wrap items-center justify-center gap-2 px-4">
        {[
          "Visual document canvas",
          "AI-assisted editing",
          "Live typeset preview",
        ].map((label) => (
          <span key={label} className="rounded-full border border-border/70 bg-background/90 px-3 py-1.5 text-[11px] font-medium text-muted-foreground shadow-sm backdrop-blur">
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}
