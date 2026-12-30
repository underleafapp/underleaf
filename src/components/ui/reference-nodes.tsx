import { useStructureSelector } from '@/editor/document/structure';
import type { PlateElementProps } from 'platejs/react';
import { PlateElement } from 'platejs/react';
import { useStore } from 'zustand';
import { blockPageLabel, blockPagesStore } from '@/features/page-view/block-pages-store';
import { useDocumentStore } from '@/editor/document/store';
import { numberingFor, useCitationStyle } from '@/editor/features/references/numbering';
import { cn } from '@/lib/utils';

type NodeRecord = Record<string, unknown>;

// Set as print sets refs and citations: plain text in the line's own size and color. Only a hover tint shows it is a link.
const chipClass = 'rounded-xs transition-colors hover:bg-(--ul-fill)';

type Block = { id?: unknown; children?: unknown };

/** Id of the top-level block that holds the node with `target` as its id. */
function topLevelBlockOf(children: readonly Block[], target: string): string | undefined {
  const holds = (node: unknown, depth: number): boolean => {
    if (!node || typeof node !== 'object' || depth > 64) return false;
    const record = node as Block;
    if (record.id === target) return true;
    return Array.isArray(record.children) && record.children.some((child) => holds(child, depth + 1));
  };
  const block = children.find((node) => holds(node, 0));
  return typeof block?.id === 'string' ? block.id : undefined;
}

/** Shows what a ref points at, with the number the PDF will show. */
export function RefElement(props: PlateElementProps) {
  const element = props.element as NodeRecord;
  const publishing = useDocumentStore((state) => state.publishing);
  // Select a string so the chip re-renders only when its own label changes.
  const label = useStructureSelector((children) => numberingFor(children, publishing).refLabel(element), [element, publishing]);
  const detail = useStructureSelector((children) => {
    const target = typeof element.target === 'string' ? numberingFor(children, publishing).byId.get(element.target) : undefined;
    return target?.detail.slice(0, 60) ?? '';
  }, [element, publishing]);
  const broken = label === '??';
  const target = typeof element.target === 'string' ? element.target : '';
  // A page reference shows the page its target starts on in the page view, as print fills it in.
  const pageForm = element.form === 'page' && !broken;
  const targetBlock = useStructureSelector((children) => (pageForm && target ? topLevelBlockOf(children as Block[], target) : undefined), [pageForm, target]);
  const pageLabel = useStore(blockPagesStore(props.editor), (state) => (targetBlock ? blockPageLabel(state, targetBlock) : undefined));
  const shown = pageForm ? (pageLabel ?? label) : label;
  return (
    <PlateElement {...props} as="span" className="inline-block" attributes={props.attributes}>
      <span
        contentEditable={false}
        data-reference-chip="ref"
        title={broken ? `No numbered node with ID ${target || '(none)'}` : `Reference${detail ? `: ${detail}` : ''}`}
        className={cn(chipClass, broken && 'text-destructive')}
      >
        {shown}
      </span>
      {props.children}
    </PlateElement>
  );
}

export function CiteElement(props: PlateElementProps) {
  const element = props.element as NodeRecord;
  const publishing = useDocumentStore((state) => state.publishing);
  const style = useStructureSelector((children) => {
    const numbering = numberingFor(children, publishing)
    if (numbering.entries.size > 0) return numbering.citationStyle
  }, [publishing])
  const { format, pending, failed } = useCitationStyle(style)
  const label = useStructureSelector((children) => numberingFor(children, publishing, format).citeLabel(element), [element, publishing, format]);
  const keys = Array.isArray(element.keys) ? element.keys.filter((key): key is string => typeof key === 'string') : [];
  const broken = label === '[?]';
  return (
    <PlateElement {...props} as="span" className="inline-block" attributes={props.attributes}>
      <span
        contentEditable={false}
        data-reference-chip="cite"
        data-csl-pending={pending ? '' : undefined}
        data-print-problem={failed ? 'The citation style could not load.' : undefined}
        title={broken ? `Not in the bibliography: ${keys.join(', ') || '(no keys)'}` : `Citation: ${keys.join(', ')}`}
        className={cn(chipClass, broken && 'text-destructive')}
      >
        {style === 'nature' && element.form !== 'prose' && format && !broken ? <sup>{label}</sup> : label}
      </span>
      {props.children}
    </PlateElement>
  );
}
