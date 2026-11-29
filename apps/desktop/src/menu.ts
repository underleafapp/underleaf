import { app, Menu, type MenuItemConstructorOptions } from "electron"

export interface MenuActions {
  newDocument(): void
  importDocument(): void
  goHome(): void
  checkForUpdates(): void
  restartToUpdate(): void
}

export interface MenuState { updateReady?: string, checking?: boolean }

export function buildMenu(actions: MenuActions, state: MenuState = {}): void {
  const mac = process.platform === "darwin"
  const update: MenuItemConstructorOptions = state.updateReady
    ? { label: `Restart to Update to ${state.updateReady}`, click: actions.restartToUpdate }
    : { label: state.checking ? "Checking for Updates…" : "Check for Updates…", enabled: !state.checking, click: actions.checkForUpdates }
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{
      label: app.name,
      submenu: [
        { role: "about" }, update, { type: "separator" },
        { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" },
        { role: "quit" },
      ],
    } satisfies MenuItemConstructorOptions] : []),
    {
      label: "File",
      submenu: [
        { label: "New Document", accelerator: "CmdOrCtrl+N", click: actions.newDocument },
        { label: "Import…", accelerator: "CmdOrCtrl+O", click: actions.importDocument },
        { label: "All Documents", accelerator: "CmdOrCtrl+Shift+D", click: actions.goHome },
        { type: "separator" },
        mac ? { role: "close" } : { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" }, { role: "redo" }, { type: "separator" },
        { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "pasteAndMatchStyle" }, { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" }, { role: "toggleDevTools" }, { type: "separator" },
        { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    { role: "windowMenu" },
    ...(mac ? [] : [{ label: "Help", submenu: [update, { role: "about" }] } satisfies MenuItemConstructorOptions]),
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}
