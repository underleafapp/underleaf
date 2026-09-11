'use client';


import type { TFileElement } from 'platejs';
import type { PlateElementProps } from 'platejs/react';

import { useMediaState } from '@platejs/media/react';
import { ResizableProvider } from '@platejs/resizable';
import { PlateElement, useReadOnly, withHOC } from 'platejs/react';

import { cn } from '@/lib/utils';
import { safeMediaUrl } from '@/lib/media-policy';
import { Caption, CaptionTextarea } from './caption';
import { UploadFileIcon } from './semantic-icons';

export const FileElement = withHOC(
  ResizableProvider,
  function FileElement(props: PlateElementProps<TFileElement>) {
    const readOnly = useReadOnly();
    const { name, unsafeUrl } = useMediaState();
    const url = safeMediaUrl(unsafeUrl);

    return (
      <PlateElement className="my-px rounded-sm" {...props}>
        <a
          className={cn(
            'group relative m-0 flex cursor-pointer items-center rounded px-0.5 py-[3px] hover:bg-muted'
          )}
          contentEditable={false}
          download={name}
          href={url}
          rel="noopener noreferrer"
          role="button"
          target="_blank"
        >
          <div className={cn('flex items-center gap-1 p-1')}>
            <UploadFileIcon className="size-5" />
            <div>{name}</div>
          </div>

          <Caption align="left">
            <CaptionTextarea
              className="text-left"
              readOnly={readOnly}
              placeholder="Write a caption..."
            />
          </Caption>
        </a>
        {props.children}
      </PlateElement>
    );
  }
);
