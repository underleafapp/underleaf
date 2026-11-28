import { useEffect } from 'react'

export function useBlockAnchor(documentId: string | null) {
  useEffect(() => {
    let observer: MutationObserver | undefined
    const follow = () => {
      observer?.disconnect()
      let id: string
      try { id = decodeURIComponent(window.location.hash.slice(1)).replace(/^block-/, '') } catch { return }
      if (!id) return
      const scroll = () => {
        const block = Array.from(document.querySelectorAll<HTMLElement>('[data-block-id]')).find(node => node.dataset.blockId === id)
        if (!block) return false
        block.scrollIntoView({ block: 'center' })
        observer?.disconnect()
        return true
      }
      if (!scroll()) {
        observer = new MutationObserver(scroll)
        observer.observe(document.body, { childList: true, subtree: true })
      }
    }
    follow()
    window.addEventListener('hashchange', follow)
    return () => { observer?.disconnect(); window.removeEventListener('hashchange', follow) }
  }, [documentId])
}
