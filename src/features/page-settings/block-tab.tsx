import { BlockOptions, useOptionsBlock } from './block-options';
import { ListOptions, useListItem } from './block-options-text';

/** Text marks and paragraph controls stay in the selection toolbar and dock. */
export function BlockTab() {
  const block = useOptionsBlock();
  const listItem = useListItem();
  return (
    <>
      {block && <BlockOptions block={block} />}
      {listItem && <ListOptions item={listItem} />}
    </>
  );
}
