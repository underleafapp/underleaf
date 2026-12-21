'use client';


import type { TImageElement } from 'platejs';
import type { PlateElementProps } from 'platejs/react';
import { useEffect, useState } from 'react';
import type { SyntheticEvent } from 'react';

import { useDraggable } from '@platejs/dnd';
import { Image, ImagePlugin, useMediaState } from '@platejs/media/react';
import { ResizableProvider, useResizableValue } from '@platejs/resizable';
import { CropIcon } from '@underleaf/document-export/product-icons';
import { PlateElement, useEditorRef, useEditorSelector, withHOC } from 'platejs/react';

import { useDocumentStore } from '@/editor/document/store';
import { numberingFor } from '@/editor/features/references/numbering';
import { cropDisplay, readCrop, roundCrop } from '@/features/image-crop/crop-geometry';
import type { CropRect } from '@/features/image-crop/crop-geometry';
import { ImageCropper } from '@/features/image-crop/image-cropper';
import { isCropSupported } from '@/lib/image-compression';
import { cn } from '@/lib/utils';
import { safeMediaUrl } from '@/lib/media-policy';
import { isBrowserEditor, isLocalMode } from '@/lib/product-mode';

import { Button } from './plate/button';

import { Caption, CaptionTextarea } from './caption';
import { MediaToolbar } from './media-toolbar';
import {
  mediaResizeHandleVariants,
  Resizable,
  ResizeHandle,
} from './resize-handle';

export const ImageElement = withHOC(
  ResizableProvider,
  function ImageElement(props: PlateElementProps<TImageElement>) {
    const { align = 'center', focused, readOnly, selected } = useMediaState();
    const width = useResizableValue('width');
    // "Figure 1", as the PDF prints it before the caption; none while unnumbered.
    const publishing = useDocumentStore((state) => state.publishing);
    const figureLabel = useEditorSelector(
      (current) => {
        const target = typeof props.element.id === 'string' ? numberingFor(current.children, publishing).byId.get(props.element.id) : undefined;
        return target && !target.provisional ? target.label : undefined;
      },
      [publishing, props.element.id],
    );
    const editor = useEditorRef();
    const [failed, setFailed] = useState(false);
    const [natural, setNatural] = useState<{ width: number; height: number } | null>(null);
    const [cropping, setCropping] = useState(false);
    useEffect(() => { setFailed(false); setNatural(null); setCropping(false); }, [props.element.url]);

    const { isDragging, handleRef } = useDraggable({
      element: props.element,
    });

    const src = safeMediaUrl(props.element.url) ?? '';
    // In the app a picture on the web is not fetched (a document opening reaches no server), as it doesn't print.
    const onWeb = isLocalMode() && !isBrowserEditor() && /^https?:\/\//i.test(src);
    // SVG and GIF print uncropped, so the page doesn't pretend otherwise.
    const croppable = !failed && Boolean(src) && isCropSupported(undefined, src);
    const crop = croppable ? readCrop((props.element as { crop?: unknown }).crop) : undefined;
    const imageAspect = natural ? natural.width / natural.height : undefined;
    const display = crop && imageAspect ? cropDisplay(crop, imageAspect) : undefined;
    const canCrop = croppable && !readOnly && natural !== null;
    const startCrop = () => { if (canCrop) setCropping(true); };

    const applyCrop = (next: CropRect | undefined) => {
      setCropping(false);
      const at = editor.api.findPath(props.element);
      if (!at) return;
      if (next) editor.tf.setNodes({ crop: roundCrop(next) } as Partial<TImageElement>, { at });
      else if ((props.element as { crop?: unknown }).crop !== undefined) editor.tf.unsetNodes('crop', { at });
    };

    const alt = typeof props.element.alt === 'string' ? props.element.alt : '';

    return (
      <MediaToolbar
        plugin={ImagePlugin}
        allowEditLink={false}
        hidden={cropping}
        actions={canCrop ? (
          <Button size="sm" variant="ghost" onClick={startCrop} title="Crop (or double-click the image)">
            <CropIcon className="size-4" />
            Crop
          </Button>
        ) : null}
      >
        <PlateElement {...props} className="py-2.5">
          <figure className="group relative m-0" contentEditable={false}>
            <Resizable
              align={align}
              options={{
                align,
                readOnly,
              }}
            >
              {!cropping && (
                <ResizeHandle
                  className={mediaResizeHandleVariants({ direction: 'left' })}
                  options={{ direction: 'left' }}
                />
              )}
              <div>
                {onWeb ? <div role="status" className="rounded-md border bg-muted p-4 text-sm" data-print-problem="This image is on the web; PDFs are printed offline, so it shows \u201cImage unavailable\u201d. Save the picture and add it from the file.">Image unavailable: this picture is on the web. Save it and add it from the file.</div> : failed ? <div role="status" className="rounded-md border bg-muted p-4 text-sm" data-print-problem="This image could not be loaded, so the PDF shows \u201cImage unavailable\u201d. Put the picture beside the document (underleaf_asset add) or fix its address.">Image unavailable{alt ? `: ${alt}` : ''}</div> : cropping && natural ? (
                  <ImageCropper
                    src={src}
                    alt={alt}
                    naturalWidth={natural.width}
                    naturalHeight={natural.height}
                    initial={crop}
                    onApply={applyCrop}
                    onCancel={() => setCropping(false)}
                  />
                ) : (
                  // A crop shows as a window onto the whole image, the shape the PDF prints.
                  <div
                    className={cn(
                      display && 'relative overflow-hidden rounded-sm',
                      display && focused && selected && 'ring-2 ring-ring ring-offset-2',
                    )}
                    style={display ? { aspectRatio: display.aspectRatio } : undefined}
                  >
                    <Image
                      ref={handleRef}
                      className={cn(
                        'cursor-pointer px-0',
                        display ? 'absolute max-w-none' : 'block w-full max-w-full rounded-sm object-cover',
                        !display && focused && selected && 'ring-2 ring-ring ring-offset-2',
                        isDragging && 'opacity-50'
                      )}
                      alt={alt}
                      onError={() => setFailed(true)}
                      onLoad={(event: SyntheticEvent<HTMLImageElement>) => {
                        const image = event.currentTarget;
                        if (image.naturalWidth > 0 && image.naturalHeight > 0) setNatural({ width: image.naturalWidth, height: image.naturalHeight });
                      }}
                      // The page's print stylesheet caps the height at the text block, as in the PDF.
                      style={display
                        ? { width: display.width, height: display.height, left: display.left, top: display.top, maxWidth: 'none', maxHeight: 'none', objectFit: 'fill' }
                        : { objectFit: 'contain' }}
                      setProps={({ src: imageSrc, ...imageProps }) => ({
                        ...imageProps,
                        src: safeMediaUrl(imageSrc) ?? '',
                        // Double-click crops, as in other editors, rather than opening a preview.
                        ...(canCrop ? { onDoubleClickCapture: startCrop } : {}),
                      })}
                    />
                  </div>
                )}
              </div>
              {!cropping && (
                <ResizeHandle
                  className={mediaResizeHandleVariants({
                    direction: 'right',
                  })}
                  options={{ direction: 'right' }}
                />
              )}
            </Resizable>

            <Caption style={{ width }} align={align}>
              <CaptionTextarea
                readOnly={readOnly}
                label={figureLabel}
                onFocus={(e) => {
                  e.preventDefault();
                }}
                placeholder="Write a caption…"
              />
            </Caption>
          </figure>

          {props.children}
        </PlateElement>
      </MediaToolbar>
    );
  }
);
