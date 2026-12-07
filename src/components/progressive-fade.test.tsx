import { readFileSync } from 'node:fs';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ProgressiveFade } from '@/components/progressive-fade';

/**
 * Regression guard: on the translucent macOS window the fade must paint no
 * color (only blur), or the title bar and outline turn a different gray from
 * the desk. An inline `background-image` always beats the stylesheet's
 * "translucent: none" rule, so the gradient must come through a variable.
 */
describe('ProgressiveFade on a translucent window', () => {
  it('sets no inline background on the desk fade, so the stylesheet can clear it', () => {
    const { container } = render(<ProgressiveFade />);
    const fade = container.querySelector('[data-desk-fade]') as HTMLElement;
    expect(fade.style.backgroundImage).toBe('');
    expect(fade.classList.contains('desk-fade')).toBe(true);
  });

  it('clears the desk fade color when the window is translucent', () => {
    const css = readFileSync('src/index.css', 'utf8');
    expect(css).toMatch(/html\.mac-app\.window-translucent \.desk-fade\s*\{\s*background-image:\s*none/);
  });
});
