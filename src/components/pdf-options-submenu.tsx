import type { PdfOptions } from "@/lib/api"
import {
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import { FileTextIcon } from "@phosphor-icons/react"

interface PdfOptionsSubmenuProps {
  pdfOptions: PdfOptions
  setPdfOptions: (updater: (prev: PdfOptions) => PdfOptions) => void
}

export function PdfOptionsSubmenu({ pdfOptions, setPdfOptions }: PdfOptionsSubmenuProps) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <FileTextIcon className="size-4" />
        <span>PDF Options</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-48">
        <DropdownMenuCheckboxItem
          checked={pdfOptions.lineNumbers ?? false}
          onCheckedChange={(show) => setPdfOptions((p) => ({ ...p, lineNumbers: show }))}
        >
          Code Line Numbers
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={pdfOptions.syntaxHighlighting ?? true}
          onCheckedChange={(show) => setPdfOptions((p) => ({ ...p, syntaxHighlighting: show }))}
        >
          Syntax Highlighting
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          checked={pdfOptions.pageNumbers ?? true}
          onCheckedChange={(show) => setPdfOptions((p) => ({ ...p, pageNumbers: show }))}
        >
          Page Numbers
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={pdfOptions.header ?? false}
          onCheckedChange={(show) => setPdfOptions((p) => ({ ...p, header: show }))}
        >
          Header
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          checked={pdfOptions.footer ?? true}
          onCheckedChange={(show) => setPdfOptions((p) => ({ ...p, footer: show }))}
        >
          Footer
        </DropdownMenuCheckboxItem>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
