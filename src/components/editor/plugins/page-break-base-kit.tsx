import { createSlatePlugin } from 'platejs';
import { PageBreakElementStatic } from '@/components/ui/page-break-node-static';

export const BasePageBreakPlugin = createSlatePlugin({
  key: 'pagebreak',
  node: {
    isElement: true,
    isVoid: true,
  },
}).withComponent(PageBreakElementStatic);

export const BasePageBreakKit = [BasePageBreakPlugin];
