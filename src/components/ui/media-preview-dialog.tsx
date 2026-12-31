import {
  PreviewImage,
  useImagePreview,
  useImagePreviewValue,
  useScaleInput,
} from '@platejs/media/react';
import { cva } from 'class-variance-authority';
import { useEditorRef } from 'platejs/react';

import { cn } from '@/lib/utils';
import { safeMediaUrl } from '@/lib/media-policy';
import {
  CloseIcon,
  DecreaseIcon,
  DownloadFileIcon,
  IncreaseIcon,
  NextIcon,
  PreviousIcon,
} from './semantic-icons';

const buttonVariants = cva('ui-focus grid size-7 place-items-center rounded-md hover:bg-white/15 focus-visible:outline-white', {
  defaultVariants: {
    variant: 'default',
  },
  variants: {
    variant: {
      default: 'text-white',
      disabled: 'cursor-not-allowed text-white/60',
    },
  },
});

const SCROLL_SPEED = 4;
const DEFAULT_DOWNLOAD_FILENAME = 'image';

export function MediaPreviewDialog() {
  const editor = useEditorRef();
  const isOpen = useImagePreviewValue('isOpen', editor.id);
  const scale = useImagePreviewValue('scale');
  const isEditingScale = useImagePreviewValue('isEditingScale');
  const currentPreview = useImagePreviewValue('currentPreview');
  const {
    closeProps,
    currentUrlIndex,
    maskLayerProps,
    nextDisabled,
    nextProps,
    prevDisabled,
    prevProps,
    scaleTextProps,
    zommOutProps,
    zoomInDisabled,
    zoomInProps,
    zoomOutDisabled,
  } = useImagePreview({ scrollSpeed: SCROLL_SPEED });
  const downloadDisabled = !currentPreview?.url;
  const handleDownload = () => {
    if (!currentPreview?.url) return;

    const link = document.createElement('a');
    link.download = getImageDownloadFilename(currentPreview.url);
    link.href = safeMediaUrl(currentPreview.url) ?? '';
    link.rel = 'noopener noreferrer';
    document.body.append(link);
    link.click();
    link.remove();
  };

  return (
    <div
      className={cn(
        'fixed top-0 left-0 z-50 h-screen w-screen select-none',
        !isOpen && 'hidden'
      )}
      onContextMenu={(e) => e.stopPropagation()}
      {...maskLayerProps}
    >
      <div className="absolute inset-0 bg-black/50" />
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative flex max-h-screen w-full items-center">
          <PreviewImage
            src={safeMediaUrl(currentPreview?.url)}
            className={cn(
              'mx-auto block max-h-[calc(100vh-4rem)] w-auto object-contain transition-transform'
            )}
          />
          <div
            role="group" aria-label="Image controls"
            className="absolute bottom-0 left-1/2 z-40 flex w-max max-w-full -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-xl bg-black/90 p-1 text-center text-ui text-white tabular-nums"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-1">
              <button
                {...prevProps}
                aria-label="Previous image" disabled={prevDisabled}
                className={cn(
                  buttonVariants({
                    variant: prevDisabled ? 'disabled' : 'default',
                  })
                )}
                type="button"
              >
                <PreviousIcon />
              </button>
              {(currentUrlIndex ?? 0) + 1}
              <button
                {...nextProps}
                aria-label="Next image" disabled={nextDisabled}
                className={cn(
                  buttonVariants({
                    variant: nextDisabled ? 'disabled' : 'default',
                  })
                )}
                type="button"
              >
                <NextIcon />
              </button>
            </div>
            <div className="flex items-center">
              <button
                className={cn(
                  buttonVariants({
                    variant: zoomOutDisabled ? 'disabled' : 'default',
                  })
                )}
                {...zommOutProps}
                aria-label="Zoom out" disabled={zoomOutDisabled}
                type="button"
              >
                <DecreaseIcon className="size-4" />
              </button>
              <div className="mx-px">
                {isEditingScale ? (
                  <>
                    <ScaleInput aria-label="Zoom percentage" className="w-10 rounded px-1 text-white outline" />{' '}
                    <span>%</span>
                  </>
                ) : (
                  <span {...scaleTextProps}>{`${scale * 100}%`}</span>
                )}
              </div>
              <button
                className={cn(
                  buttonVariants({
                    variant: zoomInDisabled ? 'disabled' : 'default',
                  })
                )}
                {...zoomInProps}
                aria-label="Zoom in" disabled={zoomInDisabled}
                type="button"
              >
                <IncreaseIcon className="size-4" />
              </button>
            </div>
            <button
              className={cn(
                buttonVariants({
                  variant: downloadDisabled ? 'disabled' : 'default',
                })
              )}
              disabled={downloadDisabled}
              aria-label="Download image"
              onClick={handleDownload}
              type="button"
            >
              <DownloadFileIcon className="size-4" />
            </button>
            <button
              {...closeProps}
              aria-label="Close preview"
              className={cn(buttonVariants())}
              type="button"
            >
              <CloseIcon className="size-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ScaleInput(props: React.ComponentProps<'input'>) {
  const { props: scaleInputProps, ref } = useScaleInput();

  return <input {...scaleInputProps} {...props} ref={ref} />;
}

function getImageDownloadFilename(url: string) {
  try {
    const pathname = new URL(url, window.location.href).pathname;
    const filename = pathname.split('/').filter(Boolean).pop();

    return filename || DEFAULT_DOWNLOAD_FILENAME;
  } catch {
    return DEFAULT_DOWNLOAD_FILENAME;
  }
}
