import { htmlImageProperties } from '@underleaf/document-export/html-node-properties';
import { CaptionPlugin } from '@platejs/caption/react';
import {
  AudioPlugin,
  FilePlugin,
  ImagePlugin,
  MediaEmbedPlugin,
  PlaceholderPlugin,
  VideoPlugin,
} from '@platejs/media/react';
import { KEYS } from 'platejs';

import { AudioElement } from '@/components/ui/media-audio-node';
import { MediaEmbedElement } from '@/components/ui/media-embed-node';
import { FileElement } from '@/components/ui/media-file-node';
import { ImageElement } from '@/components/ui/media-image-node';
import { lazyEditorElement } from '@/components/editor/lazy-element';
import { MediaPreviewDialog } from '@/components/ui/media-preview-dialog';
import { MediaUploadToast } from '@/components/ui/media-upload-toast';
import { VideoElement } from '@/components/ui/media-video-node';

const PlaceholderElement = lazyEditorElement(async () => {
  const module = await import('@/components/ui/media-placeholder-node');
  return { default: module.PlaceholderElement };
});

export const MediaKit = [
  ImagePlugin.configure({
    parsers: { html: { deserializer: { parse: ({ element }) => htmlImageProperties(element) } } },
    options: { disableUploadInsert: true },
    render: { afterEditable: MediaPreviewDialog, node: ImageElement },
  }),
  MediaEmbedPlugin.withComponent(MediaEmbedElement),
  VideoPlugin.withComponent(VideoElement),
  AudioPlugin.withComponent(AudioElement),
  FilePlugin.withComponent(FileElement),
  PlaceholderPlugin.configure({
    options: {
      disableEmptyPlaceholder: true,
      // Documents hold no video or audio: those files are refused (a limit of 0; the toast explains).
      uploadConfig: {
        audio: { maxFileCount: 0, mediaType: KEYS.file },
        blob: { maxFileCount: 1, maxFileSize: '8MB', mediaType: KEYS.file, minFileCount: 1 },
        // Pictures are scaled down before they are stored; the app refuses what is still over 25 MiB, and says so.
        image: { maxFileCount: 3, maxFileSize: '64MB', mediaType: KEYS.img, minFileCount: 1 },
        pdf: { maxFileCount: 1, maxFileSize: '4MB', mediaType: KEYS.file, minFileCount: 1 },
        text: { maxFileCount: 1, maxFileSize: '64KB', mediaType: KEYS.file, minFileCount: 1 },
        video: { maxFileCount: 0, mediaType: KEYS.file },
      },
    },
    render: { afterEditable: MediaUploadToast, node: PlaceholderElement },
  }),
  CaptionPlugin.configure({
    options: {
      query: {
        allow: [KEYS.img, KEYS.video, KEYS.audio, KEYS.file, KEYS.mediaEmbed],
      },
    },
  }),
];
