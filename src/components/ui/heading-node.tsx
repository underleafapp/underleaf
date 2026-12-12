'use client';


import { useStructureSelector } from '@/editor/document/structure';
import type { PlateElementProps } from 'platejs/react';

import { type VariantProps, cva } from 'class-variance-authority';
import { PlateElement } from 'platejs/react';

import { useDocumentStore } from '@/editor/document/store';
import { numberingFor } from '@/editor/features/references/numbering';

const headingVariants = cva(
  'relative mb-1 data-[nav-target=true]:rounded-md data-[nav-target=true]:bg-(--color-highlight)',
  {
    variants: {
      variant: {
        h1: 'mt-8 mb-2 font-heading font-bold text-3xl sm:text-4xl tracking-[-0.025em] leading-[1.1] text-foreground',
        h2: 'mt-6 mb-2 font-heading font-semibold text-2xl tracking-[-0.02em] leading-[1.2] text-foreground',
        h3: 'mt-4 mb-1.5 font-heading font-semibold text-xl tracking-[-0.015em] leading-[1.25] text-foreground',
        h4: 'mt-3 mb-1 font-heading font-semibold text-lg tracking-[-0.01em] leading-[1.3] text-foreground',
        h5: 'mt-2 mb-1 font-heading font-semibold text-base tracking-normal leading-[1.35] text-foreground',
        h6: 'mt-2 mb-1 font-heading font-semibold text-sm tracking-[0.005em] leading-[1.4] text-muted-foreground',
      },
    },
  }
);

export function HeadingElement({
  variant = 'h1',
  ...props
}: PlateElementProps & VariantProps<typeof headingVariants>) {
  const publishing = useDocumentStore((state) => state.publishing);
  // The number the PDF prints; selecting a string re-renders only when it changes.
  // The PDF numbers only as many levels as the pattern has parts ("1" numbers h1 alone, "1.1" h1 and h2).
  const depth = publishing.headingNumbering ? publishing.headingNumbering.split('.').length : 0;
  const number = useStructureSelector(
    (children) => Number(variant!.slice(1)) <= depth ? numberingFor(children, publishing).headingNumbers.get(props.element) : undefined,
    [publishing, props.element, depth, variant],
  );
  return (
    <PlateElement
      as={variant!}
      className={headingVariants({ variant })}
      {...props}
    >
      {/* The number is its own span, as print sets it, so a heading's ::before stays free for the theme's accent bar. */}
      {number && <span className="ul-heading-number select-none" contentEditable={false}>{number}</span>}
      {props.children}
    </PlateElement>
  );
}

export function H1Element(props: PlateElementProps) {
  return <HeadingElement variant="h1" {...props} />;
}

export function H2Element(props: PlateElementProps) {
  return <HeadingElement variant="h2" {...props} />;
}

export function H3Element(props: PlateElementProps) {
  return <HeadingElement variant="h3" {...props} />;
}

export function H4Element(props: PlateElementProps) {
  return <HeadingElement variant="h4" {...props} />;
}

export function H5Element(props: PlateElementProps) {
  return <HeadingElement variant="h5" {...props} />;
}

export function H6Element(props: PlateElementProps) {
  return <HeadingElement variant="h6" {...props} />;
}
