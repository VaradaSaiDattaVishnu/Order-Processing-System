import type { Metadata } from 'next';
import './globals.css';

/**
 * Root Layout — wraps every page.
 *
 * INTERVIEW: "In Next.js App Router, layout.tsx is like a persistent shell.
 * It doesn't re-render when you navigate between pages — only the page
 * content changes. This is great for navigation bars and auth providers."
 */
export const metadata: Metadata = {
  title: 'Order Processing System',
  description: 'Event-driven microservices order processing dashboard',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-gray-50 text-gray-900 min-h-screen">
        {children}
      </body>
    </html>
  );
}
