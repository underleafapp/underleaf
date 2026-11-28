import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CodeCopyButton } from './code-copy-button'
import { copyText } from '@/lib/clipboard'

vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn() }))
beforeEach(() => { vi.useFakeTimers(); vi.mocked(copyText).mockReset() })
afterEach(() => { vi.useRealTimers() })

async function clickCopy() {
  await act(async () => { fireEvent.click(screen.getByRole('button')) })
}

describe('code clipboard feedback', () => {
  it('shows confirmation only after a successful clipboard write', async () => {
    let finish!: (success: boolean) => void
    vi.mocked(copyText).mockImplementation(() => new Promise(resolve => { finish = resolve }))
    render(<CodeCopyButton value="source" />)
    await clickCopy()
    expect(screen.getByRole('button')).toHaveAttribute('title', 'Copy code')
    await act(async () => finish(false))
    expect(screen.getByRole('button')).toHaveAttribute('title', 'Copy code')
    await clickCopy()
    await act(async () => finish(true))
    expect(screen.getByRole('button')).toHaveAttribute('title', 'Copied')
    expect(copyText).toHaveBeenCalledWith('source')
  })

  it('restarts the confirmation timer on each successful copy', async () => {
    vi.mocked(copyText).mockResolvedValue(true)
    render(<CodeCopyButton value="source" />)
    await clickCopy()
    act(() => vi.advanceTimersByTime(1500))
    await clickCopy()
    act(() => vi.advanceTimersByTime(1500))
    expect(screen.getByRole('button')).toHaveAttribute('title', 'Copied')
    act(() => vi.advanceTimersByTime(500))
    expect(screen.getByRole('button')).toHaveAttribute('title', 'Copy code')
  })

  it('cleans up the feedback timeout on unmount', async () => {
    vi.mocked(copyText).mockResolvedValue(true)
    const view = render(<CodeCopyButton value="source" />)
    await clickCopy()
    const clear = vi.spyOn(globalThis, 'clearTimeout')
    view.unmount()
    expect(clear).toHaveBeenCalled()
    clear.mockRestore()
  })
})
