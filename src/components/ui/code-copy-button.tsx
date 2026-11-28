import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { CheckIcon, CopyIcon } from './icons'
import { Button } from './plate/button'
import { copyText } from '@/lib/clipboard'

export function CodeCopyButton({ value, ...props }: { value: string | (() => string) } & Omit<ComponentProps<typeof Button>, 'value' | 'onClick'>) {
  const [copyVersion, setCopyVersion] = useState(0)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => {
    if (!copyVersion) return
    const timeout = setTimeout(() => setCopyVersion(0), 2000)
    return () => clearTimeout(timeout)
  }, [copyVersion])
  return (
    <Button
      {...props}
      title={copyVersion ? 'Copied' : 'Copy code'}
      onClick={() => {
        void copyText(typeof value === 'function' ? value() : value).then(success => {
          if (success && mounted.current) setCopyVersion(version => version + 1)
        })
      }}
    >
      <span className="sr-only" aria-live="polite">{copyVersion ? 'Copied' : 'Copy code'}</span>
      {copyVersion ? <CheckIcon className="!size-3" /> : <CopyIcon className="!size-3" />}
    </Button>
  )
}
