'use client';

import * as React from 'react';

import {
  useLinkToolbarButton,
  useLinkToolbarButtonState,
} from '@platejs/link/react';
import { ToolbarButton } from './toolbar';
import { OpenLinkIcon } from './semantic-icons';
import { modDisplay } from '@/lib/platform';

export function LinkToolbarButton(
  props: React.ComponentProps<typeof ToolbarButton>
) {
  const state = useLinkToolbarButtonState();
  const { props: buttonProps } = useLinkToolbarButton(state);

  return (
    <ToolbarButton {...props} {...buttonProps} data-plate-focus tooltip={`Link (${modDisplay("Cmd+Alt+K")})`}>
      <OpenLinkIcon />
    </ToolbarButton>
  );
}
