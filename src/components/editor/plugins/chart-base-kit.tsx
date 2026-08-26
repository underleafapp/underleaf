import { createSlatePlugin } from 'platejs';
import { ChartElementStatic } from '@/components/ui/chart-node-static';

export const BaseChartPlugin = createSlatePlugin({
  key: 'barchart',
  node: {
    isElement: true,
    isVoid: true,
  },
}).withComponent(ChartElementStatic);

export const BaseChartKit = [BaseChartPlugin];
