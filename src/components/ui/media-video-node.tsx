import { Component, lazy, Suspense, type ReactNode } from 'react';
import LiteYouTubeEmbed from 'react-lite-youtube-embed';

const ReactPlayer = lazy(() => import('react-player'));

class VideoEmbedErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) {
      return (
        <div className="flex min-h-24 items-center justify-center rounded-sm bg-muted px-3 py-4 text-xs text-muted-foreground">
          This video could not be loaded.
        </div>
      );
    }
    return this.props.children;
  }
}

import type { TResizableProps, TVideoElement } from 'platejs';
import type { PlateElementProps } from 'platejs/react';

import { useDraggable } from '@platejs/dnd';
import { parseTwitterUrl, parseVideoUrl } from '@platejs/media';
import { useMediaState } from '@platejs/media/react';
import { ResizableProvider, useResizableValue } from '@platejs/resizable';
import { PlateElement, useEditorMounted, withHOC } from 'platejs/react';

import { cn } from '@/lib/utils';
import { safeMediaUrl } from '@/lib/media-policy';

import { Caption, CaptionTextarea } from './caption';
import { LITE_YOUTUBE_WRAPPER_CLASS } from './lite-youtube-class';
import {
  mediaResizeHandleVariants,
  Resizable,
  ResizeHandle,
} from './resize-handle';

export const VideoElement = withHOC(
  ResizableProvider,
  function VideoElement(
    props: PlateElementProps<TVideoElement & TResizableProps>
  ) {
    const {
      align = 'center',
      embed,
      isVideo,
      isUpload,
      isYoutube,
      readOnly,
      unsafeUrl,
    } = useMediaState({
      urlParsers: [parseTwitterUrl, parseVideoUrl],
    });
    const width = useResizableValue('width');
    const safeUrl = safeMediaUrl(unsafeUrl);

    const isEditorMounted = useEditorMounted();
    const shouldRenderEmbedPlayer =
      isEditorMounted && !isUpload && !isYoutube && isVideo;
    const shouldRenderFileVideo = isEditorMounted && (isUpload || !isVideo);

    const isTweet = Boolean(embed?.provider === 'twitter' || (unsafeUrl && parseTwitterUrl(unsafeUrl)));

    const { isDragging, handleRef } = useDraggable({
      element: props.element,
    });

    return (
      <PlateElement className="py-2.5" {...props}>
        <figure className="relative m-0 cursor-default" contentEditable={false}>
          <Resizable
            className={cn(isDragging && 'opacity-50')}
            align={align}
            options={{
              align,
              maxWidth: isTweet ? 550 : '100%',
              minWidth: isTweet ? 300 : 100,
              readOnly,
            }}
          >
            <div className="group/media">
              <ResizeHandle
                className={mediaResizeHandleVariants({ direction: 'left' })}
                options={{ direction: 'left' }}
              />

              <ResizeHandle
                className={mediaResizeHandleVariants({ direction: 'right' })}
                options={{ direction: 'right' }}
              />

              {!isUpload && isYoutube && (
                <div ref={handleRef}>
                  <LiteYouTubeEmbed
                    id={embed!.id!}
                    title="youtube"
                    wrapperClass={cn(
                      'aspect-video rounded-sm',
                      LITE_YOUTUBE_WRAPPER_CLASS
                    )}
                  />
                </div>
              )}

              {shouldRenderFileVideo && (
                <div ref={handleRef}>
                  <video
                    className="w-full max-w-full rounded-sm object-cover px-0"
                    src={safeUrl}
                    controls
                  />
                </div>
              )}

              {shouldRenderEmbedPlayer && (
                <div ref={handleRef}>
                  <VideoEmbedErrorBoundary key={safeUrl}>
                    <Suspense fallback={null}>
                      <ReactPlayer
                        height="100%"
                        src={safeUrl}
                        width="100%"
                        controls
                      />
                    </Suspense>
                  </VideoEmbedErrorBoundary>
                </div>
              )}
            </div>
          </Resizable>

          <Caption style={{ width }} align={align}>
            <CaptionTextarea
              readOnly={readOnly}
              placeholder="Write a caption…"
            />
          </Caption>
        </figure>
        {props.children}
      </PlateElement>
    );
  }
);
