import type { SlateElementProps } from 'platejs/static';

import { ChevronRight } from "@/components/ui/icons";
import { SlateElement } from 'platejs/static';

export function ToggleElementStatic(props: SlateElementProps) {
  return (
    <SlateElement {...props} className="pl-6">
      <div
        className="ul-toggle-icon -left-0.5 absolute top-0 size-6 cursor-pointer select-none items-center justify-center rounded-md p-px text-muted-foreground transition-colors hover:bg-accent [&_svg]:size-4"
        contentEditable={false}
        aria-hidden="true"
      >
        <ChevronRight className="rotate-0 transition-transform duration-75" />
      </div>
      <div className="ul-toggle-content">{props.children}</div>
    </SlateElement>
  );
}
