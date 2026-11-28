'use client';


import type { TImageElement } from 'platejs';
import type { PlateElementProps } from 'platejs/react';
import { useEffect, useState } from 'react';

import { useDraggable } from '@platejs/dnd';
import { Image, ImagePlugin, useMediaState } from '@platejs/media/react';
import { ResizableProvider, useResizableValue } from '@platejs/resizable';
import { PlateElement, useEditorSelector, withHOC } from 'platejs/react';

import { useDocumentStore } from '@/editor/document/store';
import { numberingFor } from '@/editor/features/references/numbering';
import { cn } from '@/lib/utils';
import { safeMediaUrl } from '@/lib/media-policy';

import { Caption, CaptionTextarea } from './caption';
import { MediaToolbar } from './media-toolbar';
import {
  mediaResizeHandleVariants,
  Resizable,
  ResizeHandle,
} from './resize-handle';

export const ImageElement = withHOC(
  ResizableProvider,
  function ImageElement(props: PlateElementProps<TImageElement>) {
    const { align = 'center', focused, readOnly, selected } = useMediaState();
    const width = useResizableValue('width');
    // "Figure 1", as the PDF prints it before the caption; none while unnumbered.
    const publishing = useDocumentStore((state) => state.publishing);
    const figureLabel = useEditorSelector(
      (current) => {
        const target = typeof props.element.id === 'string' ? numberingFor(current.children, publishing).byId.get(props.element.id) : undefined;
        return target && !target.provisional ? target.label : undefined;
      },
      [publishing, props.element.id],
    );
    const [failed, setFailed] = useState(false);
    useEffect(() => { setFailed(false); }, [props.element.url]);

    const { isDragging, handleRef } = useDraggable({
      element: props.element,
    });

    return (
      <MediaToolbar plugin={ImagePlugin} allowEditLink={false}>
        <PlateElement {...props} className="py-2.5">
          <figure className="group relative m-0" contentEditable={false}>
            <Resizable
              align={align}
              options={{
                align,
                readOnly,
              }}
            >
              <ResizeHandle
                className={mediaResizeHandleVariants({ direction: 'left' })}
                options={{ direction: 'left' }}
              />
              <div>
                {failed ? <div role="status" className="rounded-md border bg-muted p-4 text-sm">Image unavailable{props.element.alt ? `: ${props.element.alt}` : ''}</div> : <Image
                  ref={handleRef}
                  className={cn(
                    'block w-full max-w-full cursor-pointer object-cover px-0',
                    'rounded-sm',
                    focused && selected && 'ring-2 ring-ring ring-offset-2',
                    isDragging && 'opacity-50'
                  )}
                  alt={typeof props.element.alt === 'string' ? props.element.alt : ''}
                  onError={() => setFailed(true)}
                  // The page's print stylesheet caps the height at the text block, as in the PDF.
                  style={{ objectFit: 'contain' }}
                  setProps={({ src, ...imageProps }) => ({
                    ...imageProps,
                    src: safeMediaUrl(src) ?? '',
                  })}
                />}
              </div>
              <ResizeHandle
                className={mediaResizeHandleVariants({
                  direction: 'right',
                })}
                options={{ direction: 'right' }}
              />
            </Resizable>

            <Caption style={{ width }} align={align}>
              <CaptionTextarea
                readOnly={readOnly}
                label={figureLabel}
                onFocus={(e) => {
                  e.preventDefault();
                }}
                placeholder="Write a caption…"
              />
            </Caption>
          </figure>

          {props.children}
        </PlateElement>
      </MediaToolbar>
    );
  }
);
