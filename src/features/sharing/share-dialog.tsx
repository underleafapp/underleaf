import * as React from 'react';
import { useNavigate } from '@tanstack/react-router';
import { CheckIcon, LinkSimpleIcon, SpinnerGapIcon } from '@phosphor-icons/react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { ApiError } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import {
  changeMemberRole,
  inviteMember,
  leaveDocument,
  listMembers,
  removeMember,
  type DocumentMember,
  type DocumentMembers,
  type MemberRole,
} from '@/features/sharing/sharing-api';

const ROLE_LABEL = { owner: 'Owner', editor: 'Can edit', viewer: 'Can view' } as const;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 0) return 'You appear to be offline';
  return error instanceof Error ? error.message : 'Something went wrong';
}

function initials(member: Pick<DocumentMember, 'name' | 'email'>): string {
  const source = member.name?.trim() || member.email;
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

function RoleSelect({ value, onChange, disabled, label }: { value: MemberRole; onChange: (role: MemberRole) => void; disabled?: boolean; label: string }) {
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value as MemberRole)}
      className="h-8 shrink-0 cursor-pointer rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-default disabled:opacity-60"
    >
      <option value="editor">{ROLE_LABEL.editor}</option>
      <option value="viewer">{ROLE_LABEL.viewer}</option>
    </select>
  );
}

export interface ShareDialogProps {
  documentId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Who has access to a document. The owner invites people by email as editors
 * or viewers, changes roles and removes people; everyone else sees the list
 * and can leave. The link is the document's normal address: it only opens for
 * people on the list.
 */
export function ShareDialog({ documentId, open, onOpenChange }: ShareDialogProps) {
  const navigate = useNavigate();
  const [state, setState] = React.useState<DocumentMembers | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [email, setEmail] = React.useState('');
  const [role, setRole] = React.useState<MemberRole>('editor');
  const [busy, setBusy] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoadError(null);
    listMembers(documentId, controller.signal)
      .then(setState)
      .catch((error) => { if (!controller.signal.aborted) setLoadError(errorMessage(error)); });
    return () => controller.abort();
  }, [documentId, open]);

  const isOwner = state?.role === 'owner';
  const trimmed = email.trim();
  const canInvite = isOwner && EMAIL.test(trimmed) && busy === null;

  const run = async (key: string, action: () => Promise<DocumentMembers>, success?: string) => {
    setBusy(key);
    try {
      setState(await action());
      if (success) toast.success(success);
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const invite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canInvite) return;
    const invited = trimmed;
    if (await run('invite', () => inviteMember(documentId, invited, role), `Shared with ${invited}`)) setEmail('');
  };

  const leave = async (member: DocumentMember) => {
    setBusy(member.email);
    try {
      await leaveDocument(documentId, member.email);
      onOpenChange(false);
      toast.success('You left the document');
      void navigate({ to: '/home' });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async () => {
    const url = new URL('/new', window.location.origin);
    url.searchParams.set('draft', documentId);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error('Could not copy the link');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md gap-0 p-0" data-testid="share-dialog">
        <DialogHeader className="px-5 pt-5 pb-3">
          <DialogTitle>Share document</DialogTitle>
          <DialogDescription>
            {isOwner || !state
              ? 'Invite people by email. They sign in with that address to open it.'
              : 'Only the owner can change who has access.'}
          </DialogDescription>
        </DialogHeader>

        {isOwner && (
          <form onSubmit={invite} className="flex items-center gap-2 px-5 pb-4">
            <Input
              type="email"
              autoFocus
              placeholder="name@example.com"
              aria-label="Email to invite"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="h-8 flex-1"
            />
            <RoleSelect value={role} onChange={setRole} label="Role for new person" />
            <Button type="submit" size="sm" disabled={!canInvite} className="h-8">
              {busy === 'invite' ? <SpinnerGapIcon className="size-4 animate-spin" /> : 'Invite'}
            </Button>
          </form>
        )}

        <div className="border-t border-border px-2 py-2 max-h-80 overflow-y-auto" aria-label="People with access">
          {!state && !loadError && (
            <div className="flex items-center gap-2 px-3 py-4 text-muted-foreground"><SpinnerGapIcon className="size-4 animate-spin" />Loading…</div>
          )}
          {loadError && <p className="px-3 py-4 text-destructive">{loadError}</p>}
          {state?.members.map((member) => (
            <div key={member.email} className="flex items-center gap-3 rounded-lg px-3 py-2" data-member={member.email}>
              <Avatar size="sm" className={cn(member.pending && 'opacity-60')}>
                {member.avatarUrl && <AvatarImage src={member.avatarUrl} alt="" />}
                <AvatarFallback>{initials(member)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm text-foreground">
                  {member.name ?? member.email}
                  {member.you && <span className="text-muted-foreground"> (you)</span>}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {member.pending ? 'Invited · hasn’t opened it yet' : member.name ? member.email : null}
                </div>
              </div>
              {member.role === 'owner' ? (
                <span className="shrink-0 px-2 text-xs text-muted-foreground">Owner</span>
              ) : isOwner ? (
                <div className="flex shrink-0 items-center gap-1">
                  <RoleSelect
                    value={member.role}
                    label={`Role for ${member.email}`}
                    disabled={busy !== null}
                    onChange={(next) => void run(member.email, () => changeMemberRole(documentId, member.email, next))}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy !== null}
                    className="h-8 px-2 text-xs text-muted-foreground hover:text-destructive"
                    onClick={() => void run(member.email, () => removeMember(documentId, member.email))}
                  >
                    Remove
                  </Button>
                </div>
              ) : member.you ? (
                <div className="flex shrink-0 items-center gap-1">
                  <span className="px-1 text-xs text-muted-foreground">{ROLE_LABEL[member.role]}</span>
                  <Button variant="ghost" size="sm" disabled={busy !== null} className="h-8 px-2 text-xs" onClick={() => void leave(member)}>
                    Leave
                  </Button>
                </div>
              ) : (
                <span className="shrink-0 px-2 text-xs text-muted-foreground">{ROLE_LABEL[member.role]}</span>
              )}
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3">
          <p className="text-xs text-muted-foreground">Only people listed here can open the link.</p>
          <Button variant="outline" size="sm" className="h-8 shrink-0" onClick={() => void copyLink()}>
            {copied ? <CheckIcon className="size-4" /> : <LinkSimpleIcon className="size-4" />}
            {copied ? 'Copied' : 'Copy link'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
