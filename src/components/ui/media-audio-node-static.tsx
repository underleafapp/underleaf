
import type { TAudioElement } from 'platejs';
import type { SlateElementProps } from 'platejs/static';

import { SlateElement } from 'platejs/static';

import { cn } from '@/lib/utils';
import { mediaCaptionText } from './media-caption-text';

export function AudioElementStatic(props: SlateElementProps<TAudioElement>) {
  const captionText = mediaCaptionText((props.element as TAudioElement & { caption?: unknown }).caption);
  return (
    <SlateElement {...props} className="mb-1">
      <figure className="group relative cursor-default">
        <div className={cn('h-16 rounded-sm')}>
          <audio className="size-full" src={props.element.url} controls />
        </div>
        {captionText && <figcaption>{captionText}</figcaption>}
      </figure>
      {props.children}
    </SlateElement>
  );
}
