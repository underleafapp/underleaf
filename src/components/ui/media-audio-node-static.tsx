
import type { TAudioElement } from 'platejs';
import type { SlateElementProps } from 'platejs/static';

import { SlateElement } from 'platejs/static';

import { cn } from '@/lib/utils';
import { mediaCaptionText, safeMediaUrl } from '@/lib/media-policy';

export function AudioElementStatic(props: SlateElementProps<TAudioElement>) {
  const caption = mediaCaptionText(props.element.caption);
  const url = safeMediaUrl(props.element.url);
  return (
    <SlateElement {...props} className="mb-1">
      <figure
        className="group relative cursor-default"
      >
        <div className={cn('h-16 rounded-sm')}>
          <audio className="size-full" src={url} controls />
        </div>
        {caption && <figcaption>{caption}</figcaption>}
      </figure>
      {props.children}
    </SlateElement>
  );
}
