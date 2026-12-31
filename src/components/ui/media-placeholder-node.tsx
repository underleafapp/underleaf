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

import { useUploadFile } from '@/lib/plate/use-upload-file';
import { useUploadStore } from '@/lib/upload-store';
import { replaceUploadPlaceholders } from '@/editor/replace-upload-placeholders';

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

    const openFilePicker = () => {
      void pickFiles({ accept: ['image/*'], multiple: true }).then(updatedFiles => {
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

    const elementRef = React.useRef(element);
    elementRef.current = element;

    React.useEffect(() => {
      if (!uploadedFile) return;

      const currentElement = elementRef.current;
      const path = editor.api.findPath(currentElement);
      if (!path) return;

      editor.tf.withoutSaving(() => {
        editor.tf.removeNodes({ at: path });

        // Only what the picture needs is stored: no upload bookkeeping (isUpload, name, placeholderId).
        const node = {
          id: (currentElement.id as string) || crypto.randomUUID(),
          children: [{ text: '' }],
          type: currentElement.mediaType!,
          url: uploadedFile.url,
          ...(currentElement.mediaType === KEYS.file ? { name: uploadedFile.name } : {}),
        };

        editor.tf.insertNodes(node, { at: path });

        replacePlaceholderInHistory(editor, currentElement.id as string, node);
      });

      api.placeholder.removeUploadingFile(currentElement.id as string);
      useUploadStore.getState().removeUpload(currentElement.id as string);
    }, [api.placeholder, editor, uploadedFile]);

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
      const currentElement = elementRef.current;
      const path = editor.api.findPath(currentElement);
      if (path) editor.tf.removeNodes({ at: path });
      api.placeholder.removeUploadingFile(currentElement.id as string);
      useUploadStore.getState().removeUpload(currentElement.id as string);
    }, [api.placeholder, editor, error]);

    return (
      <PlateElement className="my-1" {...props}>
        {/* A reader has nothing to add: an empty slot shows nothing. */}
        {!readOnly && (!loading || !isImage) && (
          <button
            type="button"
            disabled={Boolean(loading) || !isImage}
            className="flex w-full cursor-pointer select-none items-center rounded-sm bg-muted p-3 pr-9 text-left hover:bg-primary/10 disabled:cursor-default"
            onClick={openFilePicker}
            contentEditable={false}
            data-underleaf-ui
          >
            <div className="relative mr-3 flex text-muted-foreground/80 [&_svg]:size-6">
              <ImageIcon />
            </div>
            <div className="min-w-0 break-words text-muted-foreground text-sm">
              <div>
                {loading ? uploadingFile?.name : isImage ? 'Add an image' : 'This media type is not supported yet'}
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
          <ImageProgress file={uploadingFile} progress={progress} />
        )}

        {props.children}
      </PlateElement>
    );
  }
);

function ImageProgress({
  file,
  progress = 0,
}: {
  file: File;
  progress?: number;
}) {
  const [objectUrl, setObjectUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    const url = URL.createObjectURL(file);
    setObjectUrl(url);

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  if (!objectUrl) {
    return null;
  }

  return (
    <div className="relative" contentEditable={false}>
      <img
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
