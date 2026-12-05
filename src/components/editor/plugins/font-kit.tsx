'use client';

import type { PlatePluginConfig } from 'platejs/react';

import {
  FontBackgroundColorPlugin,
  FontColorPlugin,
  FontFamilyPlugin,
  FontSizePlugin,
} from '@platejs/basic-styles/react';
import { KEYS } from 'platejs';
import { resolveFontFamily } from '@underleaf/document-export/fonts';

const options = {
  inject: {
    targetPlugins: [
      KEYS.p,
      KEYS.h1,
      KEYS.h2,
      KEYS.h3,
      KEYS.h4,
      KEYS.h5,
      KEYS.h6,
      KEYS.blockquote,
      KEYS.callout,
      KEYS.td,
      KEYS.th,
      KEYS.li,
    ],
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
