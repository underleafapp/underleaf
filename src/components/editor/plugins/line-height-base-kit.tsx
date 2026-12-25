import { BaseLineHeightPlugin } from '@platejs/basic-styles';
import { KEYS } from 'platejs';

export const LINE_HEIGHT_OPTIONS = {
  inject: {
    nodeProps: {
      defaultNodeValue: 1.5,
      validNodeValues: [1, 1.2, 1.5, 2, 3],
    },
    targetPlugins: [...KEYS.heading, KEYS.p],
  },
};

export const BaseLineHeightKit = [
  BaseLineHeightPlugin.configure(LINE_HEIGHT_OPTIONS),
];
