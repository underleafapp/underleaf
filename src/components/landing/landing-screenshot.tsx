export function LandingScreenshot() {
  return (
    <div className="relative w-full max-w-6xl -mt-16 md:-mt-12 z-10 max-sm:-mx-3 max-sm:px-2 sm:mx-auto sm:px-6 pb-10 md:pb-16">
      <img
        src="/screenshot.jpeg"
        alt="Underleaf Editor Preview"
        className="mx-auto rounded-xl object-contain w-full max-h-[700px] object-top shadow-2xl ring-1 ring-foreground/10"
        draggable={false}
      />
    </div>
  )
}
