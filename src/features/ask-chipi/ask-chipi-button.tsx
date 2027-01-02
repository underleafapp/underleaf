import { useEffect, useRef, useState } from 'react';
import { useEditorRef } from 'platejs/react';
import { SparkleIcon } from '@underleaf/document-export/product-icons';
import { toast } from 'sonner';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ToolbarButton } from '@/components/ui/toolbar';
import { readEditorSelection } from '@/editor/read-selection';
import { requireApp } from '@/features/browser-editor/app-required';
import { desktopApp } from '@/lib/desktop-app';
import { isBrowserEditor } from '@/lib/product-mode';
import { AskChipiBox } from './ask-chipi-box';
import { holdSelection, selectedRange, useAskChipi } from './use-ask-chipi';

/**
 * Ask Chipi in the selection toolbar: a box under the selected text. In a page served to another app's browser the
 * assistant is that app's, so the box copies a prompt for its chat instead.
 */
export function AskChipiButton() {
  const editor = useEditorRef();
  const [open, setOpen] = useState(false);
  const [copy, setCopy] = useState('');
  const range = useRef<Range | undefined>(undefined);
  const release = useRef<(() => void) | undefined>(undefined);
  const external = Boolean(desktopApp()?.served);
  const letGo = () => { release.current?.(); release.current = undefined; };
  useEffect(() => letGo, []);
  const show = (next: boolean) => {
    letGo();
    if (next) {
      // In the browser editor AI needs the app: say so instead of opening the box.
      if (isBrowserEditor()) { try { requireApp('ai_toolbar'); } catch { return; } }
      range.current = selectedRange();
      if (range.current) release.current = holdSelection(range.current);
    } else {
      ask.stop();
      setCopy('');
    }
    setOpen(next);
  };
  const ask = useAskChipi(() => { letGo(); setOpen(false); });

  const copyPrompt = async (instruction: string) => {
    const selection = readEditorSelection(editor);
    if (!selection || selection.truncated) { toast.info('Select a shorter passage first.'); return; }
    const text = `${instruction}. Suggest the change in Underleaf and leave the original until I accept. Only edit this passage:\n\n${selection.text}`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Prompt copied. Paste it into your chat.');
      show(false);
    } catch {
      setCopy(text);
    }
  };

  return (
    <Popover open={open} onOpenChange={show}>
      <PopoverTrigger asChild>
        <ToolbarButton pressed={open} tooltip="Ask Chipi" className="gap-1 text-primary hover:text-primary">
          <SparkleIcon className="size-4" />
          <span className="text-xs font-medium">Ask Chipi</span>
        </ToolbarButton>
      </PopoverTrigger>
      {/* The class keeps the floating toolbar from closing on a click inside. */}
      <PopoverContent
        finalFocus={false}
        anchor={range.current ? { getBoundingClientRect: () => range.current!.getBoundingClientRect() } : undefined}
        align="start"
        side="bottom"
        sideOffset={8}
        className="ignore-click-outside/toolbar w-[min(26rem,94vw)] rounded-xl p-0"
      >
        <AskChipiBox
          placeholder="Ask Chipi to change this…"
          sendLabel={external ? 'Copy prompt' : 'Send'}
          quickEdits
          working={ask.working}
          onSend={external ? (prompt) => void copyPrompt(prompt) : ask.send}
          onQuickEdit={external ? (edit) => void copyPrompt(edit.label) : (edit) => void ask.quickEdit(edit)}
          onStop={ask.stop}
          onClose={() => show(false)}
        >
          {copy && (
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Copy this prompt into your chat
              <textarea readOnly rows={5} value={copy} onFocus={(event) => event.target.select()} className="w-full rounded-md bg-fill-hover p-2 text-ui text-foreground outline-none focus-visible:outline-1 focus-visible:outline-ring/50" />
            </label>
          )}
        </AskChipiBox>
      </PopoverContent>
    </Popover>
  );
}
