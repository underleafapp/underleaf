import type { PlatePluginConfig } from 'platejs/react';

import {
  FontBackgroundColorPlugin,
  FontColorPlugin,
  FontFamilyPlugin,
  FontSizePlugin,
} from '@platejs/basic-styles/react';
import { resolveFontFamily } from '@underleaf/document-export/fonts';
import { FONT_TARGET_PLUGINS } from './font-base-kit';

const options = {
  inject: {
    targetPlugins: FONT_TARGET_PLUGINS,
  },
} satisfies PlatePluginConfig;

export const FontKit = [
  FontColorPlugin.configure(options),
  FontBackgroundColorPlugin.configure(options),
  FontSizePlugin.configure(options),
  FontFamilyPlugin.configure({
    ...options,
    inject: {
      ...options.inject,
      nodeProps: {
        nodeKey: 'fontFamily',
        // Stored values are catalog ids ("source-serif-4"); print resolves them to quoted family names, and so does the editor.
        transformNodeValue: ({ nodeValue }) => {
          const family = typeof nodeValue === 'string' ? resolveFontFamily(nodeValue) : undefined;
          return family ? `"${family}"` : nodeValue;
        },
      },
    },
  }),
];
