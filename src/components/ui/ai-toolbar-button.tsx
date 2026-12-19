'use client';

import * as React from 'react';
import { useEditorRef } from 'platejs/react';
import { PenNibIcon } from "@phosphor-icons/react";
import { SpellCheck, GraduationCap, FileText, ArrowRight, Loader2 } from "@/components/ui/icons";
import { toast } from 'sonner';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/plate/popover';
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
    <Popover open={open} onOpenChange={(next) => {
      // In the browser editor AI needs the app: say so instead of opening the menu.
      if (next && isBrowserEditor()) {
        try { requireApp('ai_toolbar'); } catch { return; }
      }
      setOpen(next);
    }}>
      <PopoverTrigger asChild>
        <ToolbarButton pressed={open} tooltip="Ask AI" className="gap-1 text-primary hover:text-primary">
          <PenNibIcon className="size-3.5 text-primary" />
          <span className="text-xs font-medium">AI</span>
        </ToolbarButton>
      </PopoverTrigger>

      {/* A popover, not a menu: a menu's typeahead takes the keystrokes, and
          the class keeps the floating toolbar from closing on a click inside. */}
      <PopoverContent
        align="start"
        side="bottom"
        className="ignore-click-outside/toolbar native-menu w-64 space-y-0.5"
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <div className="native-menu-label">Ask AI</div>

        {/* Custom Prompt Input */}
        <div className="mx-1 flex items-center gap-1 rounded-md bg-fill-hover p-0.5">
          <input
            value={customPrompt}
            onChange={(e) => setCustomPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && customPrompt.trim() && !loading) {
                e.preventDefault();
                void handleAction('custom', customPrompt);
              }
            }}
            autoFocus
            placeholder="Ask AI to edit or generate…"
            disabled={loading}
            className="flex-1 bg-transparent px-1.5 py-0.5 text-ui text-foreground placeholder:text-muted-foreground outline-none"
          />
          <button
            type="button"
            disabled={!customPrompt.trim() || loading}
            onClick={() => handleAction('custom', customPrompt)}
            className="cursor-default rounded p-1 text-brand hover:bg-fill-pressed disabled:opacity-40"
          >
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowRight className="size-3.5" />}
          </button>
        </div>

        <div className="native-menu-separator" />

        <button
          type="button"
          disabled={loading}
          onClick={() => handleAction('rewrite')}
          className="native-menu-row flex w-full cursor-default items-center text-left hover:bg-(--menu-highlight) hover:text-(--menu-highlight-ink) disabled:opacity-50 [&:hover_svg]:text-inherit"
        >
          <PenNibIcon className="size-3.5 text-muted-foreground" />
          <span>Improve writing</span>
        </button>

        <button
          type="button"
          disabled={loading}
          onClick={() => handleAction('grammar')}
          className="native-menu-row flex w-full cursor-default items-center text-left hover:bg-(--menu-highlight) hover:text-(--menu-highlight-ink) disabled:opacity-50 [&:hover_svg]:text-inherit"
        >
          <SpellCheck className="size-3.5 text-muted-foreground" />
          <span>Fix grammar & spelling</span>
        </button>

        <button
          type="button"
          disabled={loading}
          onClick={() => handleAction('formal')}
          className="native-menu-row flex w-full cursor-default items-center text-left hover:bg-(--menu-highlight) hover:text-(--menu-highlight-ink) disabled:opacity-50 [&:hover_svg]:text-inherit"
        >
          <GraduationCap className="size-3.5 text-muted-foreground" />
          <span>Make academic & formal</span>
        </button>

        <button
          type="button"
          disabled={loading}
          onClick={() => handleAction('summarize')}
          className="native-menu-row flex w-full cursor-default items-center text-left hover:bg-(--menu-highlight) hover:text-(--menu-highlight-ink) disabled:opacity-50 [&:hover_svg]:text-inherit"
        >
          <FileText className="size-3.5 text-muted-foreground" />
          <span>Summarize selection</span>
        </button>
      </PopoverContent>
    </Popover>
  );
}
