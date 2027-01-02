
import type { TFileElement } from 'platejs';
import type { SlateElementProps } from 'platejs/static';

import { SlateElement } from 'platejs/static';

import { mediaCaptionText, safeMediaUrl } from '@/lib/media-policy';
import { UploadFileIcon } from './semantic-icons';

export function FileElementStatic(props: SlateElementProps<TFileElement>) {
  const { name } = props.element;
  const caption = mediaCaptionText(props.element.caption);
  const url = safeMediaUrl(props.element.url);

  return (
    <SlateElement className="my-px rounded-sm" {...props}>
      <a
        className="ul-file group relative m-0 flex cursor-pointer items-center rounded px-0.5 py-[3px] hover:bg-muted"
        contentEditable={false}
        download={name}
        href={url}
        rel="noopener noreferrer"
        target="_blank"
      >
        <div className="flex items-center gap-1 p-1">
          <UploadFileIcon className="size-5" />
          <div>{name || 'Download file'}</div>
        </div>
      </a>
      {caption && <div className="text-xs text-muted-foreground">{caption}</div>}
      {props.children}
    </SlateElement>
  );
}
