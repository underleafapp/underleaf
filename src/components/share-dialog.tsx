import { useState, useEffect, useCallback } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { Separator } from "@/components/ui/separator"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { toast } from "sonner"
import { CopySimpleIcon, CheckIcon, LinkIcon, LinkBreakIcon, TrashIcon, UserPlusIcon, UsersIcon, GlobeIcon } from "@phosphor-icons/react"
import { listShares, addShare, updateShare, removeShare, createLinkShare, removeLinkShare } from "@/lib/sharing"
import type { DraftShare } from "@/types/share"

const PERMISSION_OPTIONS = [
  { value: "view", label: "Can view" },
  { value: "comment", label: "Can comment" },
  { value: "edit", label: "Can edit" },
]

interface ShareDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  draftId: string
  frontendUrl?: string
}

export function ShareDialog({ open, onOpenChange, draftId, frontendUrl }: ShareDialogProps) {
  const [shares, setShares] = useState<DraftShare[]>([])
  const [_loading, setLoading] = useState(false)
  const [email, setEmail] = useState("")
  const [newPermission, setNewPermission] = useState("edit")
  const [adding, setAdding] = useState(false)
  const [linkToken, setLinkToken] = useState<string | null>(null)
  const [linkPermission, setLinkPermission] = useState("view")
  const [linkCopied, setLinkCopied] = useState(false)
  const [creatingLink, setCreatingLink] = useState(false)

  const loadShares = useCallback(async () => {
    try {
      const result = await listShares(draftId)
      setShares(result)
      const linkShare = result.find(s => s.token)
      if (linkShare) {
        setLinkToken(linkShare.token)
        setLinkPermission(linkShare.permission)
      } else {
        setLinkToken(null)
      }
    } catch {
      toast.error("Failed to load shares")
    } finally {
      setLoading(false)
    }
  }, [draftId])

  useEffect(() => {
    if (open) loadShares()
  }, [open, loadShares])

  const handleAddShare = async () => {
    if (!email.trim()) return
    setAdding(true)
    try {
      const result = await addShare(draftId, email.trim(), newPermission)
      if (result.success) {
        toast.success(`Shared with ${email.trim()}`)
        setEmail("")
        await loadShares()
      } else {
        toast.error(result.error ?? "Failed to share")
      }
    } catch {
      toast.error("Failed to share")
    }
    setAdding(false)
  }

  const handleUpdatePermission = async (shareId: string, permission: string) => {
    try {
      await updateShare(draftId, shareId, permission)
      await loadShares()
    } catch {
      toast.error("Failed to update permission")
    }
  }

  const handleRemoveShare = async (shareId: string) => {
    try {
      await removeShare(draftId, shareId)
      await loadShares()
    } catch {
      toast.error("Failed to remove share")
    }
  }

  const handleCreateLink = async (permission?: string) => {
    setCreatingLink(true)
    const perm = permission ?? linkPermission
    const result = await createLinkShare(draftId, perm)
    if (result.success && result.token) {
      setLinkToken(result.token)
      toast.success("Share link created")
    } else {
      toast.error(result.error ?? "Failed to create link")
    }
    setCreatingLink(false)
  }

  const handleRemoveLink = async () => {
    try {
      await removeLinkShare(draftId)
      setLinkToken(null)
      toast.success("Share link removed")
    } catch {
      toast.error("Failed to remove share link")
    }
  }

  const handleCopyLink = async () => {
    if (!linkToken) return
    const baseUrl = frontendUrl ?? window.location.origin
    const url = `${baseUrl}/new?share=${linkToken}`
    try {
      await navigator.clipboard.writeText(url)
      setLinkCopied(true)
      setTimeout(() => setLinkCopied(false), 2000)
    } catch {
      toast.error("Failed to copy link")
    }
  }

  const userShares = shares.filter(s => s.user)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            <div className="flex items-center gap-2">
              <UsersIcon className="size-4" />
              Share document
            </div>
          </DialogTitle>
          <DialogDescription>
            Invite people to view, comment, or edit this document
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="flex items-end gap-2">
            <div className="flex-1 space-y-1.5">
              <label className="text-xs font-medium text-muted-foreground">Add people by email</label>
              <Input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="colleague@example.com"
                className="h-9 text-sm"
                onKeyDown={(e) => { if (e.key === "Enter") handleAddShare() }}
              />
            </div>
            <Select value={newPermission} onValueChange={(v) => { if (v) setNewPermission(v) }}>
              <SelectTrigger className="h-9 w-32 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERMISSION_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="default"
              size="sm"
              className="h-9 gap-1.5"
              onClick={handleAddShare}
              disabled={!email.trim() || adding}
            >
              <UserPlusIcon className="size-3.5" />
              Invite
            </Button>
          </div>

          {userShares.length > 0 && (
            <>
              <Separator />
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">People with access</p>
                {userShares.map((share) => (
                  <div key={share.id} className="flex items-center justify-between py-1.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar className="size-7 shrink-0">
                        {share.user?.avatarUrl ? (
                          <AvatarImage src={share.user.avatarUrl} alt={share.user.name ?? share.user.email} />
                        ) : (
                          <AvatarFallback className="text-[10px]">
                            {(share.user?.email ?? "?").charAt(0).toUpperCase()}
                          </AvatarFallback>
                        )}
                      </Avatar>
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{share.user?.name ?? share.user?.email}</p>
                        {share.user?.name && (
                          <p className="text-xs text-muted-foreground truncate">{share.user.email}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Select
                        value={share.permission}
                        onValueChange={(v) => { if (v) handleUpdatePermission(share.id, v) }}
                      >
                        <SelectTrigger className="h-7 w-28 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PERMISSION_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Tooltip>
                        <TooltipTrigger render={
                          <Button variant="ghost" size="icon-xs" onClick={() => handleRemoveShare(share.id)}>
                            <TrashIcon className="size-3.5" />
                          </Button>
                        } />
                        <TooltipContent side="bottom">Remove access</TooltipContent>
                      </Tooltip>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          <Separator />

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <GlobeIcon className="size-4 text-muted-foreground" />
                <span className="text-sm font-medium">Share via link</span>
              </div>
              {linkToken ? (
                <div className="flex items-center gap-1.5">
                  <Select value={linkPermission} onValueChange={async (v) => { if (v) {
                    setLinkPermission(v)
                    await handleCreateLink(v)
                  } }}>
                    <SelectTrigger className="h-7 w-28 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PERMISSION_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Tooltip>
                    <TooltipTrigger render={
                      <Button variant="ghost" size="icon-xs" onClick={handleRemoveLink} data-testid="remove-link-button">
                        <LinkBreakIcon className="size-3.5" />
                      </Button>
                    } />
                    <TooltipContent side="bottom">Remove link</TooltipContent>
                  </Tooltip>
                </div>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs gap-1"
                  onClick={() => handleCreateLink()}
                  disabled={creatingLink}
                >
                  <LinkIcon className="size-3" />
                  Create link
                </Button>
              )}
            </div>
            {linkToken && (
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
                <div className="h-9 px-3 rounded-lg border bg-muted/50 text-xs font-mono text-muted-foreground overflow-hidden flex items-center">
                  <span className="truncate">{frontendUrl ?? window.location.origin}/new?share={linkToken}</span>
                </div>
                <Button variant="secondary" size="sm" className="h-9 gap-1.5" onClick={handleCopyLink}>
                  {linkCopied ? <CheckIcon className="size-3.5" /> : <CopySimpleIcon className="size-3.5" />}
                  {linkCopied ? "Copied" : "Copy"}
                </Button>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
