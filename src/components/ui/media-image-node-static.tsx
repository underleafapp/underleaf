
import type { TCaptionProps, TImageElement, TResizableProps } from 'platejs';
import type { SlateElementProps } from 'platejs/static';

import { SlateElement } from 'platejs/static';

import { cn } from '@/lib/utils';
import { createMediaNodeAdapter, MediaNodeShell } from './media-node-shell';

const imageNodeAdapter = createMediaNodeAdapter<TImageElement>();

export function ImageElementStatic(
  props: SlateElementProps<TImageElement & TCaptionProps & TResizableProps>
) {
  const { align = 'center', width } = props.element;
  const { caption, url } = imageNodeAdapter(props.element);

  return (
    <SlateElement {...props} className="py-2.5" style={{ textAlign: align }}>
      <MediaNodeShell
        className="group relative m-0 inline-block"
        style={{ width, maxWidth: '100%', display: 'inline-block', margin: 0 }}
        caption={
          caption && (
            <figcaption
              className="mx-auto mt-2 h-[24px] max-w-full"
              style={{ textAlign: 'center', whiteSpace: 'pre-wrap' }}
            >
              {caption}
            </figcaption>
          )
        }
      >
        <div
          className="relative min-w-[92px] max-w-full"
          style={{ textAlign: align }}
        >
          <div>
            <img
              className={cn(
                'w-full max-w-full cursor-default object-cover px-0',
                'rounded-sm'
              )}
              alt={typeof props.element.alt === 'string' ? props.element.alt : ''}
              src={url}
            />
          </div>
        </div>
      </MediaNodeShell>
      {props.children}
    </SlateElement>
  );
}
