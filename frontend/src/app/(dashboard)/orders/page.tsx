'use client';

import { useEffect, useState } from 'react';
import { getOrders } from '@/lib/api';

/**
 * Orders Dashboard — polls for updates to show real-time order status.
 *
 * INTERVIEW: "We poll every 3 seconds to show orders progressing through
 * the pipeline in real-time. In production, we'd use Server-Sent Events
 * (SSE) or WebSockets for true real-time. Polling is simpler to demo and
 * sufficient for moderate traffic."
 */

const statusColors: Record<string, string> = {
  pending: 'bg-yellow-100 text-yellow-800',
  inventory_reserved: 'bg-blue-100 text-blue-800',
  inventory_failed: 'bg-red-100 text-red-800',
  payment_processing: 'bg-purple-100 text-purple-800',
  payment_completed: 'bg-green-100 text-green-800',
  payment_failed: 'bg-red-100 text-red-800',
  completed: 'bg-green-100 text-green-800',
  cancelled: 'bg-gray-100 text-gray-800',
  flagged: 'bg-orange-100 text-orange-800',
};

interface Order {
  _id: string;
  userId: string;
  items: { name: string; quantity: number; price: number }[];
  totalAmount: number;
  status: string;
  correlationId: string;
  createdAt: string;
  anomalyScore?: number;
  anomalyReasons?: string[];
  anomalyModelVersion?: string;
}

export default function OrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  async function fetchOrders() {
    try {
      const data = await getOrders();
      setOrders(data.orders);
    } catch (err) {
      console.error('Failed to fetch orders:', err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchOrders();
    const interval = setInterval(fetchOrders, 3000); // Poll every 3s
    return () => clearInterval(interval);
  }, []);

  if (loading) {
    return <div className="text-gray-500">Loading orders...</div>;
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-bold">Orders</h2>
        <span className="text-sm text-gray-500">Auto-refreshing every 3s</span>
      </div>

      {orders.length === 0 ? (
        <div className="text-center py-12 text-gray-500">
          No orders yet. Create your first order!
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <div key={order._id} className="bg-white rounded-xl shadow-sm border p-6">
              <div className="flex justify-between items-start">
                <div>
                  <div className="flex items-center gap-3">
                    <h3 className="font-semibold text-lg">
                      Order #{order._id.slice(-8)}
                    </h3>
                    <span className={`px-3 py-1 rounded-full text-xs font-medium ${statusColors[order.status] || 'bg-gray-100'}`}>
                      {order.status.replace(/_/g, ' ').toUpperCase()}
                    </span>
                  </div>
                  <p className="text-gray-500 text-sm mt-1">
                    {new Date(order.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-bold">${order.totalAmount.toFixed(2)}</p>
                  <p className="text-xs text-gray-400 mt-1">
                    ID: {order.correlationId.slice(0, 8)}...
                  </p>
                </div>
              </div>

              <div className="mt-4 border-t pt-4">
                <div className="grid grid-cols-3 gap-4">
                  {order.items.map((item, i) => (
                    <div key={i} className="text-sm">
                      <span className="font-medium">{item.name}</span>
                      <span className="text-gray-500"> x{item.quantity}</span>
                      <span className="text-gray-400 ml-2">${(item.price * item.quantity).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              </div>

              {order.status === 'flagged' && (
                <div className="mt-4 bg-orange-50 border border-orange-200 rounded-lg p-4">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-orange-800 flex items-center gap-2">
                      🚨 Flagged by AI anomaly detection
                    </span>
                    {typeof order.anomalyScore === 'number' && (
                      <span className="text-orange-900 font-bold">
                        Risk score: {(order.anomalyScore * 100).toFixed(0)}%
                      </span>
                    )}
                  </div>

                  {typeof order.anomalyScore === 'number' && (
                    <div className="mt-2 h-2 w-full rounded-full bg-orange-100 overflow-hidden">
                      <div
                        className="h-full bg-orange-500"
                        style={{ width: `${Math.min(order.anomalyScore * 100, 100)}%` }}
                      />
                    </div>
                  )}

                  {order.anomalyReasons && order.anomalyReasons.length > 0 ? (
                    <ul className="mt-3 space-y-1 text-sm text-orange-800">
                      {order.anomalyReasons.map((reason, i) => (
                        <li key={i} className="flex gap-2">
                          <span className="text-orange-400">•</span>
                          <span>{reason}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-sm text-orange-800">
                      Held for review by the anomaly detection model.
                    </p>
                  )}

                  {order.anomalyModelVersion && (
                    <p className="mt-3 text-xs text-orange-500">
                      Model: {order.anomalyModelVersion}
                    </p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
