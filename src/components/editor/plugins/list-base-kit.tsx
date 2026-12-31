import { htmlListProperties } from '@underleaf/document-export/html-node-properties';
import { BaseListPlugin } from '@platejs/list';

import { BaseIndentKit, BASE_INDENT_TARGETS } from '@/components/editor/plugins/indent-base-kit';
import { BlockListStatic } from '@/components/ui/block-list-static';

export const BaseListKit = [
  ...BaseIndentKit,
  BaseListPlugin.configure({
    parsers: { html: { deserializer: { parse: ({ element }) => htmlListProperties(element) } } },
    inject: {
      targetPlugins: BASE_INDENT_TARGETS,
    },
    render: {
      belowNodes: BlockListStatic,
    },
  }),
];
