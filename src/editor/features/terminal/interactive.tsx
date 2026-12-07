'use client'

import { createPlatePlugin } from 'platejs/react'

import { TerminalElement } from '@/components/ui/terminal-node'

export const TerminalPlugin = createPlatePlugin({
  key: 'terminal',
  node: {
    isElement: true,
    isVoid: true,
  },
}).withComponent(TerminalElement)

export const TerminalKit = [TerminalPlugin]
