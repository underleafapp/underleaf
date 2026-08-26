import { createSlatePlugin } from 'platejs';
import { MermaidElementStatic } from '@/components/ui/mermaid-node-static';

export const BaseMermaidPlugin = createSlatePlugin({
  key: 'mermaid',
  node: {
    isElement: true,
    isVoid: true,
  },
}).withComponent(MermaidElementStatic);

export const BaseMermaidKit = [BaseMermaidPlugin];
