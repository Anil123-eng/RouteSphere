import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { publicApi } from '@/lib/api';
import { PublicTrackingView } from './PublicTrackingView';

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    publicApi: { track: vi.fn() },
  };
});

const track = vi.mocked(publicApi.track);

describe('PublicTrackingView', () => {
  beforeEach(() => {
    track.mockReset();
  });

  it('looks up a shipment and renders the privacy-limited result', async () => {
    track.mockResolvedValue({
      data: {
        reference: 'RS-2026-100003',
        status: 'in_transit',
        isDelayed: false,
        destinationCity: 'Bengaluru',
        recipientName: 'A**** K****',
        promisedAt: new Date(Date.now() + 3_600_000).toISOString(),
        latestPosition: { lat: 12.97, lng: 77.64, recordedAt: new Date().toISOString() },
        eta: {
          shipmentId: 'shipment-1',
          status: 'in_transit',
          distanceKm: 4.2,
          etaMinutes: 18,
          estimatedArrival: new Date(Date.now() + 1_080_000).toISOString(),
          late: false,
          confidence: 'high',
          averageSpeedKph: 32,
          positionRecordedAt: new Date().toISOString(),
          provider: 'routesphere-tracking',
        },
        timeline: [
          { to_status: 'in_transit', reason: 'Departed hub', created_at: new Date().toISOString() },
          { to_status: 'pending', reason: null, created_at: new Date(Date.now() - 3_600_000).toISOString() },
        ],
      },
    });

    render(<PublicTrackingView />);
    await userEvent.type(screen.getByLabelText('Reference'), 'RS-2026-100003');
    await userEvent.type(screen.getByLabelText('Phone last 4'), '3333');
    await userEvent.click(screen.getByRole('button', { name: 'Track' }));

    await waitFor(() => expect(track).toHaveBeenCalledWith('RS-2026-100003', '3333'));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'In Transit' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/To Bengaluru/)).toBeInTheDocument();
    expect(screen.getByText('Delivery timeline')).toBeInTheDocument();
    expect(screen.getByText(/Departed hub/)).toBeInTheDocument();
  });

  it('shows a safe error when the reference cannot be found', async () => {
    const { ApiError } = await import('@/lib/api');
    track.mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Shipment not found'));

    render(<PublicTrackingView />);
    await userEvent.type(screen.getByLabelText('Reference'), 'RS-2026-999999');
    await userEvent.type(screen.getByLabelText('Phone last 4'), '0000');
    await userEvent.click(screen.getByRole('button', { name: 'Track' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Shipment not found');
  });
});
