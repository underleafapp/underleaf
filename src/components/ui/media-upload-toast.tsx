'use client';

import * as React from 'react';

import { PlaceholderPlugin, UploadErrorCode } from '@platejs/media/react';
import { usePluginOption } from 'platejs/react';
import { toast } from 'sonner';

export function MediaUploadToast() {
  useUploadErrorToast();

  return null;
}

function names(files: readonly { name: string }[]): string {
  const list = files.map((f) => `“${f.name}”`);
  return list.length > 3 ? `${list.slice(0, 3).join(', ')} and ${list.length - 3} more` : list.join(', ') || 'The file';
}

const useUploadErrorToast = () => {
  const uploadError = usePluginOption(PlaceholderPlugin, 'error');

  React.useEffect(() => {
    if (!uploadError) return;

    const { code, data } = uploadError;

    switch (code) {
      case UploadErrorCode.INVALID_FILE_SIZE: {
        toast.error(`${names(data.files)} could not be added: the file is empty or its size is unreadable.`);

        break;
      }
      case UploadErrorCode.INVALID_FILE_TYPE: {
        toast.error(`${names(data.files)} could not be added: only pictures (PNG, JPEG, GIF, WebP, SVG, AVIF, BMP) go in a document.`);

        break;
      }
      case UploadErrorCode.TOO_LARGE: {
        toast.error(`${names(data.files)} could not be added: pictures may be at most ${data.maxFileSize}.`);

        break;
      }
      case UploadErrorCode.TOO_LESS_FILES: {
        toast.error(
          `Add at least ${data.minFileCount} file${data.minFileCount === 1 ? '' : 's'}.`
        );

        break;
      }
      case UploadErrorCode.TOO_MANY_FILES: {
        if (data.maxFileCount === 0) {
          toast.error('Video and audio files can’t go in a document.');
          break;
        }
        toast.error(
          `At most ${data.maxFileCount} pictures can be added at once.`
        );

        break;
      }
    }
  }, [uploadError]);
};
