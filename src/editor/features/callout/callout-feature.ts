import type { AnyPluginConfig } from "platejs"

/**
 * Native Plate features expose the same one-plugin shape on interactive and
 * static surfaces. Keeping the adapter here means the surface-specific
 * modules only choose a runtime plugin and renderer; they cannot drift on
 * array shape or plugin registration semantics.
 */
export function createCalloutKit<TComponent>(
  plugin: { withComponent: (component: TComponent) => AnyPluginConfig },
  component: TComponent,
): readonly AnyPluginConfig[] {
  return [plugin.withComponent(component)]
}
