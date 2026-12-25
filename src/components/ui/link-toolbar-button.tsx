
import {
  useLinkToolbarButton,
  useLinkToolbarButtonState,
} from '@platejs/link/react';
import { ToolbarButton } from './toolbar';
import { OpenLinkIcon } from './semantic-icons';
import { modDisplay } from '@/lib/platform';

export function LinkToolbarButton() {
  const state = useLinkToolbarButtonState();
  const { props: buttonProps } = useLinkToolbarButton(state);

  return (
    <ToolbarButton {...buttonProps} data-plate-focus tooltip={`Link (${modDisplay("Cmd+Alt+K")})`}>
      <OpenLinkIcon />
    </ToolbarButton>
  );
}
