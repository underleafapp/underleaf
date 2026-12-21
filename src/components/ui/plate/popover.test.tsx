import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { Popover, PopoverContent, PopoverTrigger } from '../popover'
it.each([['span', 'Enter'], ['div', 'Enter'], ['span', ' '], ['div', ' ']] as const)('B35: %s popover triggers open with %s', async (tag, key) => {
  const child = tag === 'span' ? <span>Date</span> : <div>Equation</div>
  render(<Popover><PopoverTrigger asChild>{child}</PopoverTrigger><PopoverContent>Settings</PopoverContent></Popover>)
  const trigger = screen.getByRole('button', { name: tag === 'span' ? 'Date' : 'Equation' })
  expect(trigger).toHaveAttribute('tabindex', '0')
  fireEvent.keyDown(trigger, { key, code: key === 'Enter' ? 'Enter' : 'Space' })
  fireEvent.keyUp(trigger, { key, code: key === 'Enter' ? 'Enter' : 'Space' })
  expect(await screen.findByText('Settings')).toBeVisible()
})
