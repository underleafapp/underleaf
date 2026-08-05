import { useState } from "react"
import { CopyIcon, CheckIcon, DownloadSimpleIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import { useCopyToClipboard } from "usehooks-ts"

interface SourceViewProps {
  source: string
  title: string
}

const MAX_SOURCE_LINES = 5000

export function SourceView({ source, title }: SourceViewProps) {
  const [copied, setCopied] = useState(false)
  const [, copy] = useCopyToClipboard()

  const handleCopy = async () => {
    const ok = await copy(source)
    if (!ok) {
      toast.error("Failed to copy code")
      return
    }
    setCopied(true)
    toast.success("Copied Typst source code to clipboard")
    setTimeout(() => setCopied(false), 2000)
  }

  const handleDownload = () => {
    try {
      const blob = new Blob([source], { type: "text/plain;charset=utf-8" })
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `${title.toLowerCase().replace(/\s+/g, "_") || "document"}.typ`
      a.click()
      URL.revokeObjectURL(url)
      toast.success("Downloaded .typ file")
    } catch {
      toast.error("Failed to download file")
    }
  }

  const lines = source.split("\n")
  const renderedLines = lines.slice(0, MAX_SOURCE_LINES)
  const truncated = lines.length > MAX_SOURCE_LINES

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-muted/20 border rounded-lg md:m-4 mx-2 my-3 overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2 border-b bg-muted/40 shrink-0">
        <span className="text-xs font-semibold text-muted-foreground font-mono">
          {title || "Untitled"}.typ
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="icon-xs"
            onClick={handleCopy}
            title="Copy Typst source code"
          >
            {copied ? <CheckIcon className="size-3 text-emerald-500" /> : <CopyIcon className="size-3" />}
          </Button>
          <Button
            variant="outline"
            size="icon-xs"
            onClick={handleDownload}
            title="Download .typ file"
          >
            <DownloadSimpleIcon weight="regular" className="size-3" />
          </Button>
        </div>
      </div>
      <div className="flex-1 overflow-auto p-2 md:p-4 font-mono text-xs text-foreground/85 select-text selection:bg-primary/20 bg-background leading-relaxed">
        <table className="border-collapse w-full">
          <tbody>
            {renderedLines.map((line, idx) => (
              <tr key={idx} className="hover:bg-muted/30">
                <td className="w-8 select-none pr-3 text-right text-muted-foreground/45 border-r border-border/30 text-[10px]">
                  {idx + 1}
                </td>
                <td className="pl-4 whitespace-pre-wrap breakdown-words font-mono">
                  {line || " "}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {truncated && (
          <div className="px-4 py-3 text-xs text-muted-foreground border-t border-border/50">
            Showing the first {MAX_SOURCE_LINES.toLocaleString()} lines. Use the download button to get the full source.
          </div>
        )}
      </div>
    </div>
  )
}
