import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge, statusTone } from './StatusBadge';

describe('StatusBadge', () => {
  it('renders a human-readable status', () => {
    render(<StatusBadge status="in_transit" />);
    expect(screen.getByTestId('status-badge')).toHaveTextContent('In Transit');
  });

  it('maps known statuses to distinct tones', () => {
    expect(statusTone('delivered')).toContain('emerald');
    expect(statusTone('failed')).toContain('rose');
    expect(statusTone('pending')).toContain('amber');
    expect(statusTone('unknown-status')).toContain('slate');
  });

  it('falls back gracefully for empty values', () => {
    render(<StatusBadge status={undefined} />);
    expect(screen.getByTestId('status-badge')).toHaveTextContent('—');
  });
});
