import { memo, useMemo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { useEditorRef } from 'platejs/react';

import { citedBlockId, hasBlock, jumpToBlock } from '@/features/block-jump/block-jump';
import { cn } from '@/lib/utils';

/**
 * Raw HTML is never rendered (react-markdown's default), links open outside
 * the editor, and images show their alt text: an agent's reply must not make
 * the page fetch anything.
 */
const COMPONENTS: Components = {
  a: ({ node: _node, href, children, ...props }) => (
    <a {...props} href={href} target="_blank" rel="noreferrer noopener">{children}</a>
  ),
  img: ({ alt }) => (alt ? <span className="text-muted-foreground">[{alt}]</span> : null),
  table: ({ node: _node, ...props }) => (
    <div className="typeset-scroll"><table {...props} /></div>
  ),
};

/** One block of the agent's reply, as Markdown styled by Typeset. */
export const AgentMarkdown = memo(function AgentMarkdown({ text, className }: { text: string; className?: string }) {
  const editor = useEditorRef();
  // A link to `#block-<id>` is a citation: it jumps to that block. An id that is not in the document is plain text.
  const components = useMemo<Components>(() => ({
    ...COMPONENTS,
    a: (props) => {
      const { node: _node, href, children, ...rest } = props;
      const id = citedBlockId(href);
      if (id === undefined) return <a {...rest} href={href} target="_blank" rel="noreferrer noopener">{children}</a>;
      if (!hasBlock(editor.children, id)) return <>{children}</>;
      return (
        <a {...rest} href={href} className="cursor-pointer" onClick={(event) => { event.preventDefault(); jumpToBlock(id); }}>{children}</a>
      );
    },
  }), [editor]);
  return (
    <div className={cn('typeset typeset-chat min-w-0', className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{text}</ReactMarkdown>
    </div>
  );
});
