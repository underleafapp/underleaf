'use client';

import { useEditorRef } from 'platejs/react';
import { ChatCircleTextIcon } from '@phosphor-icons/react';

import { ToolbarButton } from '@/components/ui/toolbar';
import { desktopApp } from '@/lib/desktop-app';
import { blockIdAt } from './comment-blocks';
import { useCommentsStore } from './comments-store';

/** Selection toolbar: leave a comment on the selected block (the app only: comments are kept beside the file). */
export function CommentToolbarButton() {
  const editor = useEditorRef();
  if (!desktopApp()?.editor?.changeComments) return null;
  const comment = () => {
    const at = editor.selection?.anchor.path;
    const id = at && blockIdAt(editor, at);
    if (id) useCommentsStore.getState().startDraft(id);
  };
  return (
    <ToolbarButton tooltip="Comment on this block" aria-label="Comment on this block" onClick={comment}>
      <ChatCircleTextIcon />
    </ToolbarButton>
  );
}
