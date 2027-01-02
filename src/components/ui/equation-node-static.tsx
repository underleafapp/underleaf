
import type { TEquationElement } from 'platejs';
import type { SlateElementProps } from 'platejs/static';

import katex from 'katex';
import { displayMathSource } from '@underleaf/document-export/print/math-source';
import { equationRenderOptions } from './equation-render-options';
import { RadicalIcon } from "@/components/ui/icons";
import { SlateElement } from 'platejs/static';

import { numberingFor } from '@/editor/features/references/numbering';
import { useViewPublishing } from '@/features/page-view/view-publishing';
import { cn } from '@/lib/utils';
import { mediaCaptionText } from '@/lib/media-policy';

export function EquationElementStatic(
  props: SlateElementProps<TEquationElement>
) {
  const publishing = useViewPublishing();
  const texExpression =
    typeof props.element.texExpression === 'string'
      ? props.element.texExpression
      : '';
  const captionText = mediaCaptionText((props.element as TEquationElement & { caption?: unknown }).caption);
  const id = typeof props.element.id === 'string' ? props.element.id : undefined;
  const target = id && props.editor ? numberingFor(props.editor.children, publishing).byId.get(id) : undefined;
  const number = target && !target.provisional ? target.numberLabel : undefined;

  const html = katex.renderToString(displayMathSource(texExpression), { ...equationRenderOptions(true), output: 'mathml' });

  return (
    <SlateElement className="ul-equation my-1" {...props}>
      <div
        className={cn(
          'ul-equation-body group flex select-none items-center justify-center rounded-sm hover:bg-primary/10 data-[selected=true]:bg-primary/10',
          texExpression.length === 0 ? 'bg-muted p-3 pr-9' : 'px-2 py-1'
        )}
      >
        {texExpression.length > 0 ? (
          <>
            {number && <span aria-hidden="true" className="ul-equation-number invisible">{number}</span>}
            <span
              className="flex-1 text-center"
              dangerouslySetInnerHTML={{
                __html: html,
              }}
            />
            {number && <span className="ul-equation-number">{number}</span>}
          </>
        ) : (
          <div className="flex h-7 w-full items-center gap-2 whitespace-nowrap text-muted-foreground text-sm">
            <RadicalIcon className="size-6 text-muted-foreground/80" />
            <div>Add a Tex equation</div>
          </div>
        )}
      </div>
      {captionText && <div className="ul-equation-caption text-center text-xs text-muted-foreground italic">{captionText}</div>}
      {props.children}
    </SlateElement>
  );
}

export function InlineEquationElementStatic(
  props: SlateElementProps<TEquationElement>
) {
  const texExpression =
    typeof props.element.texExpression === 'string'
      ? props.element.texExpression
      : '';
  const html = katex.renderToString(texExpression, { ...equationRenderOptions(false), output: 'mathml' });

  return (
    <SlateElement
      {...props}
      as="span"
      className="ul-inline-equation inline-block select-none rounded-sm [&_.katex-display]:my-0"
    >
      <span
        className={cn(
          'after:-top-0.5 after:-left-1 after:absolute after:inset-0 after:z-1 after:h-[calc(100%)+4px] after:w-[calc(100%+8px)] after:rounded-sm after:content-[""]',
          'h-6',
          texExpression.length === 0 &&
            'text-muted-foreground after:bg-fill-pressed'
        )}
      >
        <span
          className={cn(
            texExpression.length === 0 && 'hidden',
            'font-mono leading-none'
          )}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </span>
      {props.children}
    </SlateElement>
  );
}
