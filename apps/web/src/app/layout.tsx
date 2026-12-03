import type { Metadata } from 'next';
import './globals.css';
import { AuthProvider } from '@/lib/auth';

export const metadata: Metadata = {
  title: {
    default: 'RouteSphere — Logistics Control Tower',
    template: '%s · RouteSphere',
  },
  description:
    'RouteSphere is a fleet, shipment, dispatch and real-time delivery tracking platform.',
  applicationName: 'RouteSphere',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
