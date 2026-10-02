import { desktop } from "@/lib/desktop-bridge"

/** The only file-system capability used by the renderer-side local adapter. */
export interface ElectronDocumentFilePort {
  read(filePath: string): Promise<string>
  write(filePath: string, data: string, options?: { expectedContent?: string; exclusive?: boolean }): Promise<void>
  list(directory: string): Promise<string[]>
  documentsDirectory(): Promise<string>
  delete(filePath: string): Promise<void>
}
export function createElectronDocumentFilePort(): ElectronDocumentFilePort {
  return {
    read: (filePath) => desktop.files.read(filePath),
    write: (filePath, data, options) => desktop.files.write(filePath, data, options),
    list: (directory) => desktop.files.list(directory),
    documentsDirectory: () => desktop.files.documentsDirectory(),
    delete: (filePath) => desktop.files.delete(filePath),
  }
}
