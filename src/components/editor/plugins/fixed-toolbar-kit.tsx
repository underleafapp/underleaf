'use client';

import { createPlatePlugin, usePluginOption } from 'platejs/react';

import { FixedToolbar } from '@/components/ui/fixed-toolbar';
import { FixedToolbarButtons } from '@/components/ui/fixed-toolbar-buttons';

export const FixedToolbarPlugin = createPlatePlugin({
  key: 'fixed-toolbar',
  options: { enabled: true },
  render: {
    beforeEditable: () => <FixedToolbarSlot />,
  },
});

function FixedToolbarSlot() {
  const enabled = usePluginOption(FixedToolbarPlugin, 'enabled');

  if (!enabled) return null;

  return (
    <FixedToolbar>
      <FixedToolbarButtons />
    </FixedToolbar>
  );
}

export const FixedToolbarKit = [FixedToolbarPlugin];
