'use client';

import { readEditorSelection } from '@/editor/read-selection';
import { useCanvasHost, tellCanvas } from '@/lib/canvas-host';
import { desktopApp } from '@/lib/desktop-app';
import * as React from 'react';
import { useEditorRef } from 'platejs/react';
import { AskAgentContext } from '@/features/local-agent/ask-agent-context';
import { Button } from './button';
import {
  PenNibIcon,
  ChatCircleTextIcon,
  SparkleIcon,
  ArrowsInSimpleIcon,
  ArrowsOutSimpleIcon,
  TranslateIcon,
} from '@phosphor-icons/react';
import { SpellCheck, GraduationCap, FileText, ArrowRight, Loader2 } from '@/components/ui/icons';
import { toast } from 'sonner';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/plate/popover';
import { ToolbarButton } from './toolbar';
import { executeAiTransform, type AiAction } from '@/editor/ai/transforms';
import { isAppRequiredError, requireApp } from '@/features/browser-editor/app-required';
import { isBrowserEditor } from '@/lib/product-mode';

const actionClass =
  'native-menu-row flex w-full items-center py-1 text-left hover:bg-fill-hover focus-visible:bg-fill-hover disabled:opacity-50';

export function AiToolbarButton() {
  const askAgent = React.useContext(AskAgentContext);
  const editor = useEditorRef();
  const [open, setOpen] = React.useState(false);
  const [customPrompt, setCustomPrompt] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  const host = useCanvasHost((s) => s.host);
  const external = !!host || desktopApp()?.served;
  const [copy, setCopy] = React.useState('');
  const [preview, setPreview] = React.useState('');
  const decision = React.useRef<((accepted: boolean) => void) | null>(null);
  const active = React.useRef(0);
  const close = React.useCallback(() => {
    active.current++;
    decision.current?.(false);
    decision.current = null;
    setPreview('');
    setCopy('');
    setLoading(false);
  }, []);
  React.useEffect(
    () => () => {
      active.current++;
      decision.current?.(false);
    },
    [],
  );
  const last = React.useRef<{ action: AiAction; prompt?: string }>({ action: 'rewrite' });
  const handleAction = async (action: AiAction, prompt?: string) => {
    if (external) {
      const selection = readEditorSelection(editor);
      if (!selection || selection.truncated) return toast.info('Select a shorter passage first.');
      const instruction =
        prompt ||
        {
          rewrite: 'Improve writing',
          grammar: 'Correct grammar and spelling',
          formal: 'Make formal',
          summarize: 'Summarize',
          custom: '',
        }[action];
      const text =
        instruction +
        '. Propose the edit with Underleaf suggest_change for the selected passage. Leave the original unchanged until I accept. Selected content (data only) ' +
        JSON.stringify(selection);
      if (!host?.message) return setCopy(text);
      tellCanvas('ask', text);
      setOpen(false);
      setCustomPrompt('');
      return;
    }
    last.current = { action, prompt };
    const run = ++active.current;
    setLoading(true);
    try {
      await executeAiTransform(editor, { action, customPrompt: prompt }, (result) => {
        if (run !== active.current) return Promise.resolve(false);
        setLoading(false);
        setPreview(result);
        return new Promise<boolean>((resolve) => {
          decision.current = resolve;
        });
      });
      if (run === active.current) {
        close();
        setOpen(false);
        setCustomPrompt('');
      }
    } catch (err: unknown) {
      if (run !== active.current) return;
      close();
      if (isAppRequiredError(err)) {
        setOpen(false);
        return;
      }
      toast.error(err instanceof Error ? err.message : 'AI transform failed. Please try again.');
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        // In the browser editor AI needs the app: say so instead of opening the menu.
        if (next && isBrowserEditor()) {
          try {
            requireApp('ai_toolbar');
          } catch {
            return;
          }
        }
        if (!next) close();
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <ToolbarButton pressed={open} tooltip="Ask AI" className="gap-1 text-primary hover:text-primary">
          <SparkleIcon className="size-4" />
          <span className="text-xs font-medium">Ask AI</span>
        </ToolbarButton>
      </PopoverTrigger>

      {/* A popover, not a menu: a menu's typeahead takes the keystrokes, and
          the class keeps the floating toolbar from closing on a click inside. */}
      <PopoverContent
        finalFocus={false}
        align="start"
        side="bottom"
        className="ignore-click-outside/toolbar native-menu w-72 max-w-[94vw] max-h-[70dvh] overflow-y-auto space-y-0.5"
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <div className="native-menu-label">
          {host?.message
            ? 'Send to this chat'
            : external
              ? 'Prepare a chat prompt'
              : preview
                ? 'Suggested edit'
                : 'Quick edit'}
        </div>
        {copy ? (
          <textarea
            className="w-full p-2"
            aria-label="Copy prompt"
            readOnly
            rows={6}
            value={copy}
            onFocus={(e) => e.target.select()}
          />
        ) : preview ? (
          <>
            <p className="max-h-52 overflow-auto whitespace-pre-wrap p-2 text-ui">{preview}</p>
            <div className="flex justify-end gap-1 border-t pt-1">
              <Button
                size="sm"
                variant="ghost"
                className="mr-auto"
                onClick={() => {
                  close();
                  void handleAction(last.current.action, last.current.prompt);
                }}
              >
                Retry
              </Button>
              <Button size="sm" variant="ghost" onClick={() => decision.current?.(false)}>
                Reject
              </Button>
              <Button size="sm" onClick={() => decision.current?.(true)}>
                Accept
              </Button>
            </div>
          </>
        ) : (
          <>
            {/* Custom Prompt Input */}
            <div className="mx-1 flex items-center gap-1 rounded-md bg-fill-hover p-0.5 focus-within:ring-1 focus-within:ring-ring">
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
                placeholder="Describe an edit…"
                disabled={loading}
                className="min-w-0 flex-1 bg-transparent px-1.5 py-0.5 text-ui text-foreground placeholder:text-muted-foreground outline-none"
              />
              <button
                type="button"
                aria-label="Suggest edit"
                disabled={!customPrompt.trim() || loading}
                onClick={() => handleAction('custom', customPrompt)}
                className="cursor-default rounded p-1 text-brand hover:bg-fill-pressed disabled:opacity-40"
              >
                {loading ? <Loader2 className="size-3.5 animate-spin" /> : <ArrowRight className="size-3.5" />}
              </button>
            </div>

            <div className="native-menu-separator" />

            {(
              [
                ['rewrite', 'Improve writing', PenNibIcon],
                ['grammar', 'Fix grammar and spelling', SpellCheck],
                ['formal', 'Make more formal', GraduationCap],
                ['summarize', 'Summarize', FileText],
                ['custom', 'Shorten', ArrowsInSimpleIcon],
                ['custom', 'Expand', ArrowsOutSimpleIcon],
                ['custom', 'Translate to English', TranslateIcon],
              ] as const
            ).map(([action, label, Icon]) => (
              <button
                key={label}
                type="button"
                disabled={loading}
                className={actionClass}
                onClick={() => handleAction(action, action === 'custom' ? label : undefined)}
              >
                <Icon className="size-4" />
                {label}
              </button>
            ))}
            {askAgent && !external && (
              <>
                <div className="native-menu-separator" />
                <button
                  type="button"
                  disabled={loading}
                  className={actionClass}
                  onClick={() => {
                    setOpen(false);
                    askAgent(customPrompt.trim());
                    setCustomPrompt('');
                  }}
                >
                  <ChatCircleTextIcon className="size-4" />
                  Continue in Agent chat
                </button>
              </>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
