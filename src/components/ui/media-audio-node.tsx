'use client';


import type { TAudioElement } from 'platejs';
import type { PlateElementProps } from 'platejs/react';

import { useMediaState } from '@platejs/media/react';
import { ResizableProvider } from '@platejs/resizable';
import { PlateElement, withHOC } from 'platejs/react';

import { cn } from '@/lib/utils';
import { safeMediaUrl } from '@/lib/media-policy';

import { Caption, CaptionTextarea } from './caption';
import { MediaNodeShell } from './media-node-shell';

export const AudioElement = withHOC(
  ResizableProvider,
  function AudioElement(props: PlateElementProps<TAudioElement>) {
    const { align = 'center', readOnly, unsafeUrl } = useMediaState();
    const url = safeMediaUrl(unsafeUrl);

    return (
      <PlateElement {...props} className="mb-1">
        <MediaNodeShell
          className="group relative cursor-default"
          contentEditable={false}
        >
          <div className={cn('h-16 rounded-sm')}>
            <audio className="size-full" src={url} controls />
          </div>

          <Caption style={{ width: '100%' }} align={align}>
            <CaptionTextarea
              className="h-20"
              readOnly={readOnly}
              placeholder="Write a caption..."
            />
          </Caption>
        </MediaNodeShell>
        {props.children}
      </PlateElement>
    );
  }
);
