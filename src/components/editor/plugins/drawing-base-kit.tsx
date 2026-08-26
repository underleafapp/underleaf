import { createSlatePlugin } from 'platejs';
import { DrawingElementStatic } from '@/components/ui/drawing-node-static';

export const BaseDrawingPlugin = createSlatePlugin({
  key: 'drawing',
  node: {
    isElement: true,
    isVoid: true,
  },
}).withComponent(DrawingElementStatic);

export const BaseDrawingKit = [BaseDrawingPlugin];
