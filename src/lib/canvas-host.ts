import { create } from 'zustand'

interface Host {
  origin: string
  theme?: 'dark' | 'light'
  expand: boolean
  fullscreen: boolean
  message: boolean
  download: boolean
}

export const useCanvasHost = create<{ host?: Host }>(() => ({}))

export function connectCanvas(origin: string, context: Omit<Host, 'origin'>) {
  useCanvasHost.setState({ host: { ...context, origin } })
}

export function tellCanvas(action: 'expand' | 'open' | 'ask' | 'tabs', text?: string) {
  const host = useCanvasHost.getState().host
  if (host) window.parent.postMessage({ type: 'underleaf-action', action, text }, host.origin)
}

// Pass bytes only. Neither the private loopback URL nor its access key belongs in a host download.
export async function hostDownload(file: Blob, filename: string) {
  const host = useCanvasHost.getState().host
  if (!host?.download) throw new Error('Open the document in a browser to download it.')
  const blob = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1]!)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
  const { port1, port2 } = new MessageChannel()
  const resource = {
    uri: 'underleaf://download/' + encodeURIComponent(filename),
    mimeType: file.type.split(';')[0] || 'application/octet-stream',
    blob,
  }
  return new Promise<boolean>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      port1.close()
      reject(new Error('The host did not confirm the download.'))
    }, 60000)
    port1.onmessage = ({ data }) => {
      clearTimeout(timer)
      port1.close()
      if (data === true) resolve(true)
      else reject(new Error('The host cancelled or declined the download.'))
    }
    window.parent.postMessage({ type: 'underleaf-action', action: 'download', resource }, host.origin, [
      port2,
    ])
  })
}

export async function hostDownloadUrl(fetchImpl: typeof fetch, url: string, fallback: string, key: string) {
  const response = await fetchImpl(url, { headers: { "x-underleaf-key": key }, redirect: "error" })
  if (!response.ok) throw new Error('Unable to read this export.')
  const name = response.headers.get('content-disposition')?.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
  return hostDownload(await response.blob(), name ? decodeURIComponent(name) : fallback)
}
