
import type { TCaptionElement, TResizableProps, TVideoElement } from 'platejs';
import type { SlateElementProps } from 'platejs/static';

import { SlateElement } from 'platejs/static';
import { createMediaNodeAdapter, MediaNodeShell } from './media-node-shell';

const videoNodeAdapter = createMediaNodeAdapter<TVideoElement>();

export function VideoElementStatic(
  props: SlateElementProps<TVideoElement & TCaptionElement & TResizableProps>
) {
  const { align = 'center', width } = props.element;
  const { caption, url } = videoNodeAdapter(props.element);

  return (
    <SlateElement className="py-2.5" {...props}>
      <div style={{ textAlign: align }}>
        <MediaNodeShell
          className="group relative m-0 inline-block cursor-default"
          style={{ width }}
          caption={caption && <figcaption>{caption}</figcaption>}
        >
          <div>
            <video
              className="w-full max-w-full rounded-sm object-cover px-0"
              src={url}
              controls
            />
          </div>
        </MediaNodeShell>
      </div>
      {props.children}
    </SlateElement>
  );
}
