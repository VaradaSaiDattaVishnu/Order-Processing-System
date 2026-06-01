'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getProducts, createOrder } from '@/lib/api';

interface Product {
  _id: string;
  name: string;
  sku: string;
  stock: number;
  price: number;
}

interface CartItem {
  productId: string;
  name: string;
  quantity: number;
  price: number;
}

export default function NewOrderPage() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    async function load() {
      try {
        const data = await getProducts();
        setProducts(data.products);
      } catch {
        setError('Failed to load products');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  function addToCart(product: Product) {
    setCart((prev) => {
      const existing = prev.find((item) => item.productId === product._id);
      if (existing) {
        return prev.map((item) =>
          item.productId === product._id
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      }
      return [...prev, { productId: product._id, name: product.name, quantity: 1, price: product.price }];
    });
  }

  function removeFromCart(productId: string) {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
  }

  const total = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);

  async function handleSubmit() {
    if (cart.length === 0) return;
    setSubmitting(true);
    setError('');

    try {
      await createOrder(cart);
      router.push('/orders');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <div className="text-gray-500">Loading products...</div>;

  return (
    <div>
      <h2 className="text-2xl font-bold mb-6">Create New Order</h2>

      <div className="grid grid-cols-2 gap-8">
        {/* Product List */}
        <div>
          <h3 className="text-lg font-semibold mb-4">Available Products</h3>
          <div className="space-y-3">
            {products.map((product) => (
              <div
                key={product._id}
                className="bg-white rounded-lg shadow-sm border p-4 flex justify-between items-center"
              >
                <div>
                  <p className="font-medium">{product.name}</p>
                  <p className="text-sm text-gray-500">SKU: {product.sku} | Stock: {product.stock}</p>
                  <p className="text-lg font-bold text-blue-600">${product.price.toFixed(2)}</p>
                </div>
                <button
                  onClick={() => addToCart(product)}
                  disabled={product.stock === 0}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  Add
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Cart */}
        <div>
          <h3 className="text-lg font-semibold mb-4">Cart</h3>
          <div className="bg-white rounded-lg shadow-sm border p-6">
            {cart.length === 0 ? (
              <p className="text-gray-500 text-center py-4">Cart is empty</p>
            ) : (
              <>
                <div className="space-y-3">
                  {cart.map((item) => (
                    <div key={item.productId} className="flex justify-between items-center">
                      <div>
                        <p className="font-medium">{item.name}</p>
                        <p className="text-sm text-gray-500">
                          ${item.price.toFixed(2)} x {item.quantity}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-bold">
                          ${(item.price * item.quantity).toFixed(2)}
                        </span>
                        <button
                          onClick={() => removeFromCart(item.productId)}
                          className="text-red-500 hover:text-red-700"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="border-t mt-4 pt-4 flex justify-between items-center">
                  <span className="text-xl font-bold">Total: ${total.toFixed(2)}</span>
                  <button
                    onClick={handleSubmit}
                    disabled={submitting}
                    className="px-6 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 transition-colors font-semibold"
                  >
                    {submitting ? 'Placing Order...' : 'Place Order'}
                  </button>
                </div>
              </>
            )}

            {error && (
              <div className="mt-4 bg-red-50 text-red-600 p-3 rounded-lg text-sm">{error}</div>
            )}
          </div>

          {/* The anomaly model scores every order — no fixed threshold. */}
          <div className="mt-6 bg-indigo-50 border border-indigo-200 rounded-lg p-4">
            <h4 className="font-semibold text-indigo-800">🤖 AI Anomaly Detection</h4>
            <p className="text-sm text-indigo-700 mt-1">
              Every order is scored by an unsupervised Isolation Forest trained on
              real order history — looking at amount, item mix, time of day, and how
              far this order deviates from your normal pattern. Try an unusually large
              order, or several in quick succession, and watch it get flagged
              (with the reasons why) on the Orders page.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
