
import { insertInlineEquation } from '@platejs/math';
import { RadicalIcon } from "@/components/ui/icons";
import { useEditorRef } from 'platejs/react';

import { ToolbarButton } from './toolbar';

export function InlineEquationToolbarButton() {
  const editor = useEditorRef();

  return (
    <ToolbarButton
      onClick={() => {
        insertInlineEquation(editor);
      }}
      tooltip="Inline equation"
    >
      <RadicalIcon />
    </ToolbarButton>
  );
}
