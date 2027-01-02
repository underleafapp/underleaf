import { BaseIndentPlugin } from '@platejs/indent';
import { KEYS } from 'platejs';

export const BASE_INDENT_TARGETS = [
    ...KEYS.heading,
    KEYS.p,
    KEYS.blockquote,
    KEYS.codeBlock,
    KEYS.toggle,
    KEYS.img,
];

export const BaseIndentKit = [
  BaseIndentPlugin.configure({
    inject: {
      targetPlugins: BASE_INDENT_TARGETS,
    },
    options: {
      offset: 24,
    },
  }),
];
