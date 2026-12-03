'use client';

import { useMemo } from 'react';

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  label: string;
  status?: string;
  kind?: 'vehicle' | 'destination' | 'depot';
}

const COLORS: Record<string, string> = {
  moving: '#4f46e5',
  idle: '#f59e0b',
  destination: '#e11d48',
  depot: '#0f766e',
  default: '#2563eb',
};

function colorFor(point: MapPoint): string {
  if (point.kind === 'destination') return COLORS.destination;
  if (point.kind === 'depot') return COLORS.depot;
  if (point.status === 'moving') return COLORS.moving;
  if (point.status === 'idle') return COLORS.idle;
  return COLORS.default;
}

export function MapCanvas({
  points,
  height = 360,
  emptyLabel = 'No live positions yet',
}: {
  points: MapPoint[];
  height?: number;
  emptyLabel?: string;
}) {
  const geometry = useMemo(() => {
    if (points.length === 0) return null;
    const lats = points.map((point) => point.lat);
    const lngs = points.map((point) => point.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const padLat = Math.max((maxLat - minLat) * 0.15, 0.01);
    const padLng = Math.max((maxLng - minLng) * 0.15, 0.01);
    const bounds = {
      minLat: minLat - padLat,
      maxLat: maxLat + padLat,
      minLng: minLng - padLng,
      maxLng: maxLng + padLng,
    };
    const project = (lat: number, lng: number) => ({
      x: ((lng - bounds.minLng) / (bounds.maxLng - bounds.minLng)) * 100,
      y: 100 - ((lat - bounds.minLat) / (bounds.maxLat - bounds.minLat)) * 100,
    });
    return { project, bounds };
  }, [points]);

  if (!geometry) {
    return (
      <div
        className="flex items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-sm text-slate-500"
        style={{ height }}
      >
        {emptyLabel}
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-[#f3f7fb]" style={{ height }}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <defs>
          <pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M 10 0 L 0 0 0 10" fill="none" stroke="#dbe6f1" strokeWidth="0.4" />
          </pattern>
        </defs>
        <rect width="100" height="100" fill="url(#grid)" />
      </svg>

      {points.map((point) => {
        const { x, y } = geometry.project(point.lat, point.lng);
        return (
          <div
            key={point.id}
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${x}%`, top: `${y}%` }}
            title={`${point.label} (${point.lat.toFixed(4)}, ${point.lng.toFixed(4)})`}
          >
            <span
              className="block h-3 w-3 rounded-full ring-4 ring-white"
              style={{ backgroundColor: colorFor(point) }}
            />
            <span className="mt-1 block max-w-[9rem] truncate rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 shadow-sm">
              {point.label}
            </span>
          </div>
        );
      })}

      <div className="absolute bottom-2 left-3 rounded bg-white/85 px-2 py-1 text-[10px] text-slate-500">
        Schematic view · coordinates projected to a local grid (no external map tiles)
      </div>
    </div>
  );
}
