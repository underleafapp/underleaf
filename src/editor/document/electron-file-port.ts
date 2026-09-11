import { invoke } from "@/lib/desktop-bridge"

/** The only file-system capability used by the renderer-side local adapter. */
export interface ElectronDocumentFilePort {
  read(filePath: string): Promise<string>
  write(filePath: string, data: string): Promise<void>
  list(directory: string): Promise<string[]>
  documentsDirectory(): Promise<string>
  delete(filePath: string): Promise<void>
}

export function createElectronDocumentFilePort(): ElectronDocumentFilePort {
  return {
    read: (filePath) => invoke<string>("read_underleaf_file", { path: filePath }),
    write: (filePath, data) => invoke("write_underleaf_file", { path: filePath, data }),
    list: (directory) => invoke<string[]>("list_directory", { path: directory }),
    documentsDirectory: () => invoke<string>("get_documents_dir"),
    delete: (filePath) => invoke("delete_file", { path: filePath }),
  }
}

