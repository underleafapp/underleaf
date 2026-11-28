import { useEffect, useRef, useState, type ComponentProps } from 'react'

/** Keep incomplete keystrokes local; only complete finite numbers edit data. */
export function ChartNumberInput({ value, onValueChange, ...props }: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & {
  value: number
  onValueChange: (value: number) => void
}) {
  const [text, setText] = useState(String(value))
  const committedValue = useRef(value)
  useEffect(() => {
    if (Object.is(value, committedValue.current)) return
    committedValue.current = value
    setText(String(value))
  }, [value])
  return <input {...props} type="text" inputMode="decimal" value={text}
    onChange={(event) => {
      const next = event.target.value
      setText(next)
      if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(next) && Number.isFinite(Number(next))) {
        committedValue.current = Number(next)
        onValueChange(committedValue.current)
      }
    }}
    onBlur={(event) => {
      setText(String(value))
      props.onBlur?.(event)
    }} />
}
