import * as React from 'react';

import type { SlateElementProps } from 'platejs/static';

import { type VariantProps, cva } from 'class-variance-authority';
import { SlateElement } from 'platejs/static';
import { numberingFor } from '@/editor/features/references/numbering';
import { useViewPublishing } from '@/features/page-view/view-publishing';

const headingVariants = cva('relative mb-1', {
  variants: {
    variant: {
      h1: 'mt-[1.6em] pb-1 font-bold font-heading text-4xl tracking-[-0.025em] leading-[1.1]',
      h2: 'mt-[1.4em] pb-px font-heading font-semibold text-2xl tracking-[-0.02em] leading-[1.2]',
      h3: 'mt-[1em] pb-px font-heading font-semibold text-xl tracking-[-0.015em] leading-[1.25]',
      h4: 'mt-[0.75em] font-heading font-semibold text-lg tracking-[-0.01em] leading-[1.3]',
      h5: 'mt-[0.75em] font-semibold text-base tracking-normal leading-[1.35]',
      h6: 'mt-[0.75em] font-semibold text-sm tracking-[0.005em] leading-[1.4]',
    },
  },
});

export function HeadingElementStatic({
  variant = 'h1',
  ...props
}: SlateElementProps & VariantProps<typeof headingVariants>) {
  const id = props.element.id as string | undefined;
  const publishing = useViewPublishing();
  const depth = publishing.headingNumbering ? publishing.headingNumbering.split('.').length : 0;
  const number = depth > 0 && Number(variant!.slice(1)) <= depth && props.editor
    ? numberingFor(props.editor.children, publishing).headingNumbers.get(props.element)
    : undefined;

  return (
    <SlateElement
      as={variant!}
      className={headingVariants({ variant })}
      {...props}
      style={{ ...props.style, lineHeight: typeof props.element.lineHeight === 'number' ? props.element.lineHeight : undefined }}
    >
      {/* Bookmark anchor for DOCX TOC internal links */}
      {id && <span id={id} />}
      {number && <span className="ul-heading-number">{number}</span>}
      {props.children}
    </SlateElement>
  );
}

export function H1ElementStatic(props: SlateElementProps) {
  return <HeadingElementStatic variant="h1" {...props} />;
}

export function H2ElementStatic(
  props: React.ComponentProps<typeof HeadingElementStatic>
) {
  return <HeadingElementStatic variant="h2" {...props} />;
}

export function H3ElementStatic(
  props: React.ComponentProps<typeof HeadingElementStatic>
) {
  return <HeadingElementStatic variant="h3" {...props} />;
}

export function H4ElementStatic(
  props: React.ComponentProps<typeof HeadingElementStatic>
) {
  return <HeadingElementStatic variant="h4" {...props} />;
}

export function H5ElementStatic(
  props: React.ComponentProps<typeof HeadingElementStatic>
) {
  return <HeadingElementStatic variant="h5" {...props} />;
}

export function H6ElementStatic(
  props: React.ComponentProps<typeof HeadingElementStatic>
) {
  return <HeadingElementStatic variant="h6" {...props} />;
}
