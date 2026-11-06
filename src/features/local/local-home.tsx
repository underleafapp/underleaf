import { Link } from "@tanstack/react-router"
import { CloudArrowUpIcon, TerminalWindowIcon } from "@phosphor-icons/react"

/**
 * The landing page of the local editor. Documents are opened from the CLI,
 * one file per session; this page only explains how.
 */
export function LocalHome() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground">
      <div className="w-full max-w-lg space-y-6">
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Underleaf · local editor</p>
          <h1 className="text-2xl font-semibold">Open a file to start editing</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            This editor runs on your computer. Files stay on disk, every change is saved to the
            file, and no account is needed.
          </p>
        </div>
        <section className="space-y-2 rounded-xl border bg-card p-4">
          <h2 className="flex items-center gap-2 text-sm font-medium"><TerminalWindowIcon className="size-4" />Open a document</h2>
          <pre className="overflow-x-auto rounded-lg bg-muted px-3 py-2 text-xs"><code>underleaf open --target file:report.underleaf</code></pre>
          <p className="text-xs text-muted-foreground">The command prints the editor link and keeps the file saved until you press Ctrl+C.</p>
        </section>
        <section className="space-y-2 rounded-xl border bg-card p-4">
          <h2 className="flex items-center gap-2 text-sm font-medium"><CloudArrowUpIcon className="size-4" />Sync and collaborate</h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Cloud documents on underleaf.xyz sync with your account and can be edited together with
            teammates. Copy a file there with <code className="rounded bg-muted px-1">underleaf push</code>.
          </p>
          <a className="text-xs font-medium text-primary hover:underline" href="https://underleaf.xyz" target="_blank" rel="noreferrer">Go to underleaf.xyz</a>
        </section>
        <Link to="/" className="sr-only">Local editor home</Link>
      </div>
    </main>
  )
}
