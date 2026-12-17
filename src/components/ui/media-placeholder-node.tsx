'use client';

import * as React from 'react';

import type { TPlaceholderElement } from 'platejs';
import type { PlateElementProps } from 'platejs/react';

import {
  PlaceholderPlugin,
  PlaceholderProvider,
} from '@platejs/media/react';
import { ImageIcon, Loader2Icon } from "@/components/ui/icons";
import { KEYS } from 'platejs';
import { PlateElement, useEditorPlugin, useReadOnly, withHOC } from 'platejs/react';
import { formatBytes, openFilePicker as pickFiles } from '@/lib/open-file-picker';

import { cn } from '@/lib/utils';
import { useUploadFile } from '@/lib/plate/use-upload-file';
import { useUploadStore } from '@/lib/upload-store';
import { replaceUploadPlaceholders } from '@/editor/replace-upload-placeholders';

const CONTENT: Record<
  string,
  {
    accept: string[];
    content: React.ReactNode;
    icon: React.ReactNode;
  }
> = {
  [KEYS.img]: {
    accept: ['image/*'],
    content: 'Add an image',
    icon: <ImageIcon />,
  },
};

/** Undo of the paste puts back the picture, not the placeholder it replaced (as Plate's updateUploadHistory). */
function replacePlaceholderInHistory(editor: PlateElementProps['editor'], placeholderId: string, node: object): void {
  const undos = editor.history.undos;
  const index = undos.findLastIndex((batch) => batch.operations.some((op) => op.type === 'insert_node' && (op.node as { id?: unknown }).id === placeholderId));
  if (index < 0) return;
  undos[index] = {
    ...undos[index],
    operations: undos[index].operations.map((op) => (op.type === 'insert_node' && (op.node as { id?: unknown }).id === placeholderId ? { ...op, node: node as typeof op.node } : op)),
  };
}

export const PlaceholderElement = withHOC(
  PlaceholderProvider,
  function PlaceholderElement(props: PlateElementProps<TPlaceholderElement>) {
    const { editor, element } = props;
    const readOnly = useReadOnly();

    const { api } = useEditorPlugin(PlaceholderPlugin);

    const { isUploading, progress, uploadedFile, uploadFile, uploadingFile, error } =
      useUploadFile(element.id as string);

    const loading = isUploading && uploadingFile;

    const isImage = element.mediaType === KEYS.img;
    const currentContent = isImage
      ? CONTENT[KEYS.img]
      : { accept: [], content: 'This media type is not supported yet', icon: <ImageIcon /> };

    const imageRef = React.useRef<HTMLImageElement>(null);

    const openFilePicker = () => {
      void pickFiles({ accept: currentContent.accept, multiple: true }).then(updatedFiles => {
        const firstFile = updatedFiles[0];
        if (!firstFile || readOnly) return;
        if (!firstFile.type.startsWith('image/')) { replaceCurrentPlaceholder(firstFile); return; }
        const uploads = replaceUploadPlaceholders(editor, element, updatedFiles.filter(file => file.type.startsWith('image/')));
        for (const upload of uploads) api.placeholder.addUploadingFile(upload.id, upload.file);
      });
    };

    const replaceCurrentPlaceholder = React.useCallback(
      (file: File) => {
        void uploadFile(file);
        api.placeholder.addUploadingFile(element.id as string, file);
      },
      [api.placeholder, element.id, uploadFile]
    );

    React.useEffect(() => {
      if (!uploadedFile) return;

      const path = editor.api.findPath(element);
      if (!path) return;

      editor.tf.withoutSaving(() => {
        editor.tf.removeNodes({ at: path });

        // Only what the picture needs is stored: no upload bookkeeping (isUpload, name, placeholderId).
        const node = {
          id: (element.id as string) || crypto.randomUUID(),
          children: [{ text: '' }],
          type: element.mediaType!,
          url: uploadedFile.url,
          ...(element.mediaType === KEYS.file ? { name: uploadedFile.name } : {}),
        };

        editor.tf.insertNodes(node, { at: path });

        replacePlaceholderInHistory(editor, element.id as string, node);
      });

      api.placeholder.removeUploadingFile(element.id as string);
      useUploadStore.getState().removeUpload(element.id as string);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [uploadedFile, element.id]);

    // Track whether this placeholder has triggered replacement
    const isReplaced = React.useRef(false);

    /** Paste and drop */
    React.useEffect(() => {
      if (isReplaced.current || uploadedFile) return;

      const currentFiles = api.placeholder.getUploadingFile(
        element.id as string
      );

      if (!currentFiles) return;

      isReplaced.current = true;
      replaceCurrentPlaceholder(currentFiles);

      return () => {
        isReplaced.current = false;
      };
    }, [api.placeholder, element.id, replaceCurrentPlaceholder, uploadedFile]);

    // A pasted or dropped picture that could not be added leaves nothing behind: the reason is shown in a toast
    // (useUploadFile), and a placeholder would only stay in the file as an empty block.
    React.useEffect(() => {
      if (!error || !isReplaced.current) return;
      const path = editor.api.findPath(element);
      if (path) editor.tf.removeNodes({ at: path });
      api.placeholder.removeUploadingFile(element.id as string);
      useUploadStore.getState().removeUpload(element.id as string);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [error]);

    return (
      <PlateElement className="my-1" {...props}>
        {(!loading || !isImage) && (
          <button
            type="button"
            disabled={readOnly || Boolean(loading) || !isImage}
            className={cn(
              'flex w-full cursor-pointer select-none items-center rounded-sm bg-muted p-3 pr-9 text-left hover:bg-primary/10 disabled:cursor-default'
            )}
            onClick={() => !loading && isImage && openFilePicker()}
            contentEditable={false}
            data-underleaf-ui
          >
            <div className="relative mr-3 flex text-muted-foreground/80 [&_svg]:size-6">
              {currentContent.icon}
            </div>
            <div className="min-w-0 break-words text-muted-foreground text-sm">
              <div>
                {loading ? uploadingFile?.name : currentContent.content}
              </div>

              {loading && !isImage && (
                <div className="mt-1 flex items-center gap-1.5">
                  <div>{formatBytes(uploadingFile?.size ?? 0)}</div>
                  <div>–</div>
                  <div className="flex items-center">
                    <Loader2Icon className="mr-1 size-3.5 animate-spin text-muted-foreground" />
                    {progress ?? 0}%
                  </div>
                </div>
              )}
              {!loading && error && <div className="mt-1 whitespace-normal text-destructive">{error} Click to retry.</div>}
            </div>
          </button>
        )}

        {isImage && loading && (
          <ImageProgress
            file={uploadingFile}
            imageRef={imageRef}
            progress={progress}
          />
        )}

        {props.children}
      </PlateElement>
    );
  }
);

export function ImageProgress({
  className,
  file,
  imageRef,
  progress = 0,
}: {
  file: File;
  className?: string;
  imageRef?: React.RefObject<HTMLImageElement | null>;
  progress?: number;
}) {
  const [objectUrl, setObjectUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    const url = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Store the object URL tied to this File and revoke it on cleanup.
    setObjectUrl(url);

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  if (!objectUrl) {
    return null;
  }

  return (
    <div className={cn('relative', className)} contentEditable={false}>
      <img
        ref={imageRef}
        className="h-auto w-full rounded-sm object-cover"
        alt={file.name}
        src={objectUrl}
      />
      {progress < 100 && (
        <div className="absolute right-1 bottom-1 flex items-center space-x-2 rounded-full bg-black/50 px-1 py-0.5">
          <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />
          <span className="font-medium text-white text-xs">
            {Math.round(progress)}%
          </span>
        </div>
      )}
    </div>
  );
}
