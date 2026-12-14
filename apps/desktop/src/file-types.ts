/**
 * Tells the system which files the app opens, as the installed app finds itself, so a moved or updated
 * install stays right without the install script:
 *
 * - Linux: `underleaf.desktop` (with its MIME types and a New Document action), the MIME types for
 *   `.underleaf` and `.uleaf`, and the icon, in the person's own XDG data folder.
 * - Windows (per user, no administrator rights): the `.underleaf` and `.uleaf` file types, Explorer's
 *   thumbnail handler (`UnderleafThumbnails.dll` beside the app), and the Start menu shortcut with the
 *   app's AppUserModelID, which Windows needs before it shows the app's notifications.
 *
 * macOS reads all of this from the app's Info.plist.
 */
import { execFile } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { app, shell } from "electron"

export const APP_ID = "xyz.underleaf.app"
export const DOCUMENT_MIME = "application/vnd.underleaf+json"
export const PACKAGE_MIME = "application/vnd.underleaf+zip"
/** CLSID of the Explorer thumbnail handler in native/windows/thumbnails.cpp. */
export const THUMBNAIL_CLSID = "{6C3B4C1E-8E0B-4E83-9C1F-3D5A2B7E91A4}"
/** Explorer's IThumbnailProvider shell extension slot. */
const THUMBNAIL_SLOT = "{e357fccd-a995-4576-b01f-234630154e96}"

/** Whether to register at all: the installed app does; a run from source or a test only when asked. */
function wanted(): boolean {
  if (process.env.UNDERLEAF_NO_REGISTER === "1") return false
  return app.isPackaged || process.env.UNDERLEAF_REGISTER_FILE_TYPES === "1"
}

const run = (command: string, args: string[]) =>
  new Promise<boolean>((resolve) => execFile(command, args, { windowsHide: true, timeout: 15_000 }, (error) => resolve(!error)))

/** Writes `text` to `file` when it differs; true when it wrote. */
function writeIfChanged(file: string, text: string): boolean {
  try {
    if (readFileSync(file, "utf8") === text) return false
  } catch {
    // missing: write it
  }
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
  return true
}

// ---- Linux ----------------------------------------------------------------------

/** The command that starts the app: the `underleaf-desktop` script beside the executable when there is one. */
function linuxLauncher(): string {
  const script = path.join(path.dirname(process.execPath), "underleaf-desktop")
  return existsSync(script) ? script : process.execPath
}

const quoteExec = (value: string) => `"${value.replace(/(["`$\\])/g, "\\$1")}"`

export function desktopEntry(launcher: string): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Underleaf",
    "GenericName=Document Editor",
    "Comment=Write beautiful documents",
    `Exec=${quoteExec(launcher)} %F`,
    "Icon=underleaf",
    "Terminal=false",
    "Categories=Office;WordProcessor;",
    `MimeType=${DOCUMENT_MIME};${PACKAGE_MIME};`,
    "StartupNotify=true",
    "StartupWMClass=Underleaf",
    "Actions=new-document;",
    "",
    "[Desktop Action new-document]",
    "Name=New Document",
    `Exec=${quoteExec(launcher)} --new-document`,
    "",
  ].join("\n")
}

export const MIME_XML = `<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="${DOCUMENT_MIME}">
    <comment>Underleaf document</comment>
    <sub-class-of type="application/json"/>
    <icon name="underleaf"/>
    <glob pattern="*.underleaf"/>
  </mime-type>
  <mime-type type="${PACKAGE_MIME}">
    <comment>Underleaf document package</comment>
    <sub-class-of type="application/zip"/>
    <icon name="underleaf"/>
    <glob pattern="*.uleaf"/>
  </mime-type>
</mime-info>
`

async function registerLinux(): Promise<void> {
  const data = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share")
  const applications = path.join(data, "applications")
  const mime = path.join(data, "mime")
  const desktopChanged = writeIfChanged(path.join(applications, "underleaf.desktop"), desktopEntry(linuxLauncher()))
  const mimeChanged = writeIfChanged(path.join(mime, "packages", "underleaf.xml"), MIME_XML)
  const icon = path.join(path.dirname(process.execPath), "resources", "icon.png")
  const iconTarget = path.join(data, "icons", "hicolor", "512x512", "apps", "underleaf.png")
  if (existsSync(icon) && !existsSync(iconTarget)) {
    mkdirSync(path.dirname(iconTarget), { recursive: true })
    copyFileSync(icon, iconTarget)
  }
  if (mimeChanged) await run("update-mime-database", [mime])
  if (desktopChanged) await run("update-desktop-database", [applications])
}

// ---- Windows --------------------------------------------------------------------

/** `reg add` calls (per user) for the file types and the thumbnail handler. */
export function windowsRegistry(exe: string, thumbnails: string | null): string[][] {
  const classes = "HKCU\\Software\\Classes"
  const set = (key: string, value: string, name?: string) => ["add", `${classes}\\${key}`, ...(name ? ["/v", name] : ["/ve"]), "/d", value, "/f"]
  const open = `"${exe}" "%1"`
  const rows: string[][] = [
    set(".underleaf", "Underleaf.Document"),
    set(".underleaf", DOCUMENT_MIME, "Content Type"),
    set(".underleaf\\OpenWithProgids", "", "Underleaf.Document"),
    set(".uleaf", "Underleaf.Package"),
    set(".uleaf", PACKAGE_MIME, "Content Type"),
    set(".uleaf\\OpenWithProgids", "", "Underleaf.Package"),
    set("Underleaf.Document", "Underleaf Document"),
    set("Underleaf.Document", APP_ID, "AppUserModelID"),
    set("Underleaf.Document\\DefaultIcon", `"${exe}",0`),
    set("Underleaf.Document\\shell\\open\\command", open),
    set("Underleaf.Package", "Underleaf Document Package"),
    set("Underleaf.Package", APP_ID, "AppUserModelID"),
    set("Underleaf.Package\\DefaultIcon", `"${exe}",0`),
    set("Underleaf.Package\\shell\\open\\command", open),
    set("Applications\\Underleaf.exe\\shell\\open\\command", open),
    set("Applications\\Underleaf.exe\\SupportedTypes", "", ".underleaf"),
    set("Applications\\Underleaf.exe\\SupportedTypes", "", ".uleaf"),
  ]
  if (thumbnails) {
    rows.push(
      set(`CLSID\\${THUMBNAIL_CLSID}`, "Underleaf Thumbnails"),
      set(`CLSID\\${THUMBNAIL_CLSID}\\InprocServer32`, thumbnails),
      set(`CLSID\\${THUMBNAIL_CLSID}\\InprocServer32`, "Apartment", "ThreadingModel"),
      set(`.underleaf\\ShellEx\\${THUMBNAIL_SLOT}`, THUMBNAIL_CLSID),
      set(`Underleaf.Document\\ShellEx\\${THUMBNAIL_SLOT}`, THUMBNAIL_CLSID),
    )
  }
  return rows
}

async function registerWindows(): Promise<void> {
  const exe = process.execPath
  const dll = path.join(path.dirname(exe), "UnderleafThumbnails.dll")
  const thumbnails = existsSync(dll) ? dll : null
  // The Start menu shortcut carries the AppUserModelID: without it Windows drops the app's toasts.
  const link = path.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", "Underleaf.lnk")
  try {
    const options = { target: exe, cwd: path.dirname(exe), description: "Underleaf", appUserModelId: APP_ID, icon: exe, iconIndex: 0 }
    shell.writeShortcutLink(link, existsSync(link) ? "update" : "create", options)
  } catch {
    // a missing Start menu folder is not worth failing over
  }
  // Skip the registry when nothing moved since the last start.
  const marker = path.join(app.getPath("userData"), "file-types.json")
  const signature = JSON.stringify({ exe, thumbnails, version: app.getVersion() })
  try {
    if (readFileSync(marker, "utf8") === signature) return
  } catch {
    // first start
  }
  let ok = true
  for (const args of windowsRegistry(exe, thumbnails)) ok = (await run("reg.exe", args)) && ok
  // Explorer rereads file types and thumbnail handlers when told they changed.
  if (thumbnails) await run("rundll32.exe", [`${thumbnails},RefreshAssociations`])
  if (ok) writeIfChanged(marker, signature)
}

/** Registers what this platform needs; never throws. */
export async function registerFileTypes(): Promise<void> {
  if (!wanted()) return
  try {
    if (process.platform === "linux") await registerLinux()
    else if (process.platform === "win32") await registerWindows()
  } catch (error) {
    console.error(`registering file types: ${error instanceof Error ? error.message : String(error)}`)
  }
}
