"use client"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { ImageIcon } from "@phosphor-icons/react"

interface DownloadDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  compressionEnabled: boolean
  compressionLevel: number
  onCompressionChange: (enabled: boolean, level: number) => void
  onDownload: () => void
  disabled: boolean
}

export function DownloadDialog({
  open,
  onOpenChange,
  compressionEnabled,
  compressionLevel,
  onCompressionChange,
  onDownload,
  disabled,
}: DownloadDialogProps) {
  const handleDownload = () => {
    onDownload()
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Download PDF</DialogTitle>
          <DialogDescription>
            Adjust image compression before downloading.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4 py-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ImageIcon className="size-4" />
              <Label htmlFor="dd-compression">Image Compression</Label>
            </div>
            <Switch
              id="dd-compression"
              checked={compressionEnabled}
              onCheckedChange={(c) => onCompressionChange(c, compressionLevel)}
            />
          </div>
          {compressionEnabled && (
            <div className="flex flex-col gap-2 pl-6">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Quality</span>
                <span className="text-xs font-medium">{compressionLevel}</span>
              </div>
              <input
                type="range"
                min={1}
                max={100}
                value={compressionLevel}
                onChange={(e) => onCompressionChange(true, parseInt(e.target.value, 10) || 70)}
                className="w-full h-1.5 accent-foreground cursor-pointer rounded-full appearance-none bg-neutral-200 dark:bg-neutral-700 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-foreground [&::-webkit-slider-thumb]:shadow-sm"
              />
              <div className="flex justify-between text-[11px] text-muted-foreground">
                <span>Smaller file</span>
                <span>Better quality</span>
              </div>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {compressionEnabled
              ? "Lower quality reduces file size. The slider controls how aggressively images are compressed."
              : "Compression reduces image quality to produce smaller PDF files."}
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleDownload} disabled={disabled}>
            Download
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
