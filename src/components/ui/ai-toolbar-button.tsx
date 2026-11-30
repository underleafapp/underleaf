'use client';

import * as React from 'react';
import { useEditorRef } from 'platejs/react';
import { PenNibIcon } from "@phosphor-icons/react";
import { SpellCheck, GraduationCap, FileText, ArrowRight, Loader2 } from "@/components/ui/icons";
import { toast } from 'sonner';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/plate/dropdown-menu';
import { ToolbarButton } from './toolbar';
import { executeAiTransform, type AiAction } from '@/editor/ai/transforms';
import { isAppRequiredError, requireApp } from '@/features/browser-editor/app-required';
import { isBrowserEditor } from '@/lib/product-mode';

export function AiToolbarButton() {
  const editor = useEditorRef();
  const [open, setOpen] = React.useState(false);
  const [customPrompt, setCustomPrompt] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  const handleAction = async (action: AiAction, prompt?: string) => {
    setLoading(true);
    try {
      await executeAiTransform(editor, {
        action,
        customPrompt: prompt,
      });
      toast.success('AI transform applied');
      setOpen(false);
      setCustomPrompt('');
    } catch (err: unknown) {
      if (isAppRequiredError(err)) { setOpen(false); return; }
      toast.error('AI transform failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <DropdownMenu open={open} onOpenChange={(next) => {
      // In the browser editor AI needs the app: say so instead of opening the menu.
      if (next && isBrowserEditor()) {
        try { requireApp('ai_toolbar'); } catch { return; }
      }
      setOpen(next);
    }}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton pressed={open} tooltip="Ask AI" className="gap-1 text-primary hover:text-primary">
          <PenNibIcon className="size-3.5 text-primary" />
          <span className="text-xs font-medium">AI</span>
        </ToolbarButton>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" side="bottom" className="w-64 p-2 space-y-1">
        <div className="flex items-center gap-1.5 px-2 py-1 text-xs font-semibold text-foreground">
          <PenNibIcon className="size-3.5 text-primary" />
          <span>Ask AI</span>
        </div>

        {/* Custom Prompt Input */}
        <div className="flex items-center gap-1 p-1 rounded-md border border-border bg-background">
          <input
            value={customPrompt}
            onChange={(e) => setCustomPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && customPrompt.trim() && !loading) {
                e.preventDefault();
                void handleAction('custom', customPrompt);
              }
            }}
            placeholder="Ask AI to edit or generate…"
            disabled={loading}
            className="flex-1 bg-transparent px-1.5 py-0.5 text-xs text-foreground placeholder:text-muted-foreground outline-none"
          />
          <button
            type="button"
            disabled={!customPrompt.trim() || loading}
            onClick={() => handleAction('custom', customPrompt)}
            className="rounded p-1 text-primary hover:bg-primary/10 disabled:opacity-40 cursor-pointer"
          >
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowRight className="size-3.5" />}
          </button>
        </div>

        <DropdownMenuSeparator />

        <DropdownMenuItem
          disabled={loading}
          onClick={() => handleAction('rewrite')}
          className="flex items-center gap-2 text-xs cursor-pointer"
        >
          <PenNibIcon className="size-3.5 text-muted-foreground" />
          <span>Improve writing</span>
        </DropdownMenuItem>

        <DropdownMenuItem
          disabled={loading}
          onClick={() => handleAction('grammar')}
          className="flex items-center gap-2 text-xs cursor-pointer"
        >
          <SpellCheck className="size-3.5 text-muted-foreground" />
          <span>Fix grammar & spelling</span>
        </DropdownMenuItem>

        <DropdownMenuItem
          disabled={loading}
          onClick={() => handleAction('formal')}
          className="flex items-center gap-2 text-xs cursor-pointer"
        >
          <GraduationCap className="size-3.5 text-muted-foreground" />
          <span>Make academic & formal</span>
        </DropdownMenuItem>

        <DropdownMenuItem
          disabled={loading}
          onClick={() => handleAction('summarize')}
          className="flex items-center gap-2 text-xs cursor-pointer"
        >
          <FileText className="size-3.5 text-muted-foreground" />
          <span>Summarize selection</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
