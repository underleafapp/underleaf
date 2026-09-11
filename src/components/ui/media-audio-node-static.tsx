
import type { TAudioElement } from 'platejs';
import type { SlateElementProps } from 'platejs/static';

import { SlateElement } from 'platejs/static';

import { cn } from '@/lib/utils';
import { createMediaNodeAdapter, MediaNodeShell } from './media-node-shell';

const audioNodeAdapter = createMediaNodeAdapter<TAudioElement>();

export function AudioElementStatic(props: SlateElementProps<TAudioElement>) {
  const { caption, url } = audioNodeAdapter(props.element);
  return (
    <SlateElement {...props} className="mb-1">
      <MediaNodeShell
        className="group relative cursor-default"
        caption={caption && <figcaption>{caption}</figcaption>}
      >
        <div className={cn('h-16 rounded-sm')}>
          <audio className="size-full" src={url} controls />
        </div>
      </MediaNodeShell>
      {props.children}
    </SlateElement>
  );
}
