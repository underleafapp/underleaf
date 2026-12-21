import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { Button } from './button';
import { IconButton } from './icon-button';
import { Segmented } from './segmented';
import { Spinner } from './spinner';

it('keeps a single accessible button name while a request is pending', () => {
  const click = vi.fn();
  render(<Button loading onClick={click}>Save</Button>);
  const save = screen.getByRole('button', { name: 'Save' });
  expect(save).toBeDisabled();
  expect(save).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByRole('progressbar')).toBeNull();
  fireEvent.click(save);
  expect(click).not.toHaveBeenCalled();
});

it('announces standalone progress and names icon actions independently of the tooltip', () => {
  render(<><Spinner aria-label="Loading files" /><IconButton aria-label="Close" tooltip="Close (Esc)">×</IconButton></>);
  expect(screen.getByRole('progressbar', { name: 'Loading files' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Close' })).toHaveAttribute('type', 'button');
});

it('keeps one tab stop and moves focus with the selected segment', () => {
  function Choice() {
    const [value, set] = useState('One');
    return <Segmented label="Options" value={value} onChange={set} options={['One', 'Two', 'Three'].map(label => ({ value: label, label }))} />;
  }
  render(<Choice />);
  const [one, two, three] = screen.getAllByRole('radio');
  expect(one.tabIndex).toBe(0);
  expect(two.tabIndex).toBe(-1);
  fireEvent.keyDown(one, { key: 'ArrowLeft' });
  expect(three).toHaveFocus();
  expect(three).toHaveAttribute('aria-checked', 'true');
  expect(one.tabIndex).toBe(-1);
  fireEvent.keyDown(three, { key: 'Home' });
  expect(one).toHaveFocus();
  expect(one).toHaveAttribute('aria-checked', 'true');
});
