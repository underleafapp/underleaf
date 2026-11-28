import { memo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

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
  return (
    <div className={cn('typeset typeset-chat min-w-0', className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>{text}</ReactMarkdown>
    </div>
  );
});
