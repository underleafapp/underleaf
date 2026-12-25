
import type { TCaptionElement, TResizableProps, TVideoElement } from 'platejs';
import type { SlateElementProps } from 'platejs/static';

import { SlateElement } from 'platejs/static';
import { mediaCaptionText, safeMediaUrl } from '@/lib/media-policy';

export function VideoElementStatic(
  props: SlateElementProps<TVideoElement & TCaptionElement & TResizableProps>
) {
  const { align = 'center', width } = props.element;
  const caption = mediaCaptionText(props.element.caption);
  const url = safeMediaUrl(props.element.url);

  return (
    <SlateElement className="py-2.5" {...props}>
      <div style={{ textAlign: align }}>
        <figure
          className="group relative m-0 inline-block cursor-default"
          style={{ width }}
        >
          <div>
            <video
              className="w-full max-w-full rounded-sm object-cover px-0"
              src={url}
              controls
            />
          </div>
          {caption && <figcaption>{caption}</figcaption>}
        </figure>
      </div>
      {props.children}
    </SlateElement>
  );
}
