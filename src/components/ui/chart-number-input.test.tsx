import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ChartNumberInput } from './chart-number-input'

function Harness() {
  const [value, setValue] = useState(0)
  return <><ChartNumberInput aria-label="Chart value" value={value} onValueChange={setValue} /><output>{value}</output><button onClick={() => setValue(42)}>External update</button></>
}
describe('B37: chart number editing', () => {
  it('allows a minus sign before committing a negative value', () => {
    render(<Harness />)
    const input = screen.getByLabelText('Chart value')
    fireEvent.change(input, { target: { value: '-' } })
    expect(input).toHaveValue('-')
    expect(screen.getByRole('status')).toHaveTextContent('0')
    fireEvent.change(input, { target: { value: '-5' } })
    expect(input).toHaveValue('-5')
    expect(screen.getByRole('status')).toHaveTextContent('-5')
  })
  it('preserves decimal and exponent intermediates and rejects nonfinite values', () => {
    render(<Harness />)
    const input = screen.getByLabelText('Chart value')
    for (const value of ['1.', '1.5', '-1.5', '-1.5e', '-1.5e2', '1e309']) fireEvent.change(input, { target: { value } })
    expect(screen.getByRole('status')).toHaveTextContent('-150')
    fireEvent.blur(input)
    expect(input).toHaveValue('-150')
  })
  it('keeps negative zero and decimal keystrokes while accepting external changes', () => {
    render(<Harness />)
    const input = screen.getByLabelText('Chart value')
    for (const value of ['-', '-0', '-0.', '-0.5']) {
      fireEvent.change(input, { target: { value } })
      expect(input).toHaveValue(value)
    }
    expect(screen.getByRole('status')).toHaveTextContent('-0.5')
    fireEvent.click(screen.getByRole('button', { name: 'External update' }))
    expect(input).toHaveValue('42')
  })
})
