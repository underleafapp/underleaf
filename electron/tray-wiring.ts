import { app, Menu, nativeImage, Tray } from "electron"
import path from "node:path"
import { setupTray as wireTray, type TrayLike } from "./tray.ts"

export function setupSystemTray(
  send: (action: string) => void,
  showWindow: () => void,
  isMac: boolean,
): TrayLike | null {
  const iconPath = path.join(app.getAppPath(), "electron", "icons", "icon.png")
  let icon = nativeImage.createFromPath(iconPath)
  if (icon.isEmpty()) {
    console.warn(`[main] tray icon not found at ${iconPath}`)
    return null
  }
  icon = icon.resize({ width: 16, height: 16 })
  if (isMac) icon.setTemplateImage(true)
  return wireTray({
    create: (trayIcon, tooltip) => {
      const nativeTray = new Tray(trayIcon as Electron.NativeImage)
      nativeTray.setToolTip(tooltip)
      return {
        setToolTip: (tip) => nativeTray.setToolTip(tip),
        setContextMenu: (template) => nativeTray.setContextMenu(Menu.buildFromTemplate(template)),
        on: (event, listener) => nativeTray.on(event, listener),
        destroy: () => nativeTray.destroy(),
      }
    },
    icon,
    send,
    showWindow,
    quit: () => app.quit(),
  })
}
