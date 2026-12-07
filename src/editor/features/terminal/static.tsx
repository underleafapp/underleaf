import { createSlatePlugin } from 'platejs'

import { TerminalElementStatic } from '@/components/ui/terminal-node-static'

export const BaseTerminalPlugin = createSlatePlugin({
  key: 'terminal',
  node: {
    isElement: true,
    isVoid: true,
  },
}).withComponent(TerminalElementStatic)

export const BaseTerminalKit = [BaseTerminalPlugin]
