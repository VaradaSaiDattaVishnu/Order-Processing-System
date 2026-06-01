'use client';

import { useEffect, useState } from 'react';
import { getNotifications } from '@/lib/api';

interface Notification {
  type: string;
  message: string;
  timestamp: string;
  correlationId: string;
}

const typeIcons: Record<string, string> = {
  ORDER_CONFIRMED: '✅',
  PAYMENT_FAILED: '❌',
  ANOMALY_ALERT: '🚨',
};

const typeColors: Record<string, string> = {
  ORDER_CONFIRMED: 'border-green-200 bg-green-50',
  PAYMENT_FAILED: 'border-red-200 bg-red-50',
  ANOMALY_ALERT: 'border-orange-200 bg-orange-50',
};

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const data = await getNotifications();
        setNotifications(data.notifications);
      } catch (err) {
        console.error('Failed to load notifications:', err);
      } finally {
        setLoading(false);
      }
    }
    load();
    const interval = setInterval(load, 2000);
    return () => clearInterval(interval);
  }, []);

  if (loading) return <div className="text-gray-500">Loading notifications...</div>;

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-bold">Notifications</h2>
        <span className="text-sm text-gray-500">Live feed (2s refresh)</span>
      </div>

      {notifications.length === 0 ? (
        <div className="text-center py-12 text-gray-500">
          No notifications yet. Create an order to see the event flow!
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((notification, i) => (
            <div
              key={i}
              className={`border rounded-lg p-4 ${typeColors[notification.type] || 'bg-white'}`}
            >
              <div className="flex items-start gap-3">
                <span className="text-2xl">{typeIcons[notification.type] || '📬'}</span>
                <div className="flex-1">
                  <div className="flex justify-between">
                    <span className="font-semibold text-sm">
                      {notification.type.replace(/_/g, ' ')}
                    </span>
                    <span className="text-xs text-gray-500">
                      {new Date(notification.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="mt-1 text-sm">{notification.message}</p>
                  <p className="mt-1 text-xs text-gray-400">
                    Correlation: {notification.correlationId.slice(0, 12)}...
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
