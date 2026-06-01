'use client';

import { useEffect, useState } from 'react';
import { getProducts } from '@/lib/api';

interface Product {
  _id: string;
  name: string;
  sku: string;
  stock: number;
  price: number;
}

export default function InventoryPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const data = await getProducts();
        setProducts(data.products);
      } catch (err) {
        console.error('Failed to load products:', err);
      } finally {
        setLoading(false);
      }
    }
    load();
    const interval = setInterval(load, 5000); // Refresh stock levels
    return () => clearInterval(interval);
  }, []);

  if (loading) return <div className="text-gray-500">Loading inventory...</div>;

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-bold">Inventory</h2>
        <span className="text-sm text-gray-500">Auto-refreshing every 5s</span>
      </div>

      <div className="bg-white rounded-xl shadow-sm border overflow-hidden">
        <table className="w-full">
          <thead className="bg-gray-50">
            <tr>
              <th className="text-left px-6 py-3 text-sm font-medium text-gray-500">Product</th>
              <th className="text-left px-6 py-3 text-sm font-medium text-gray-500">SKU</th>
              <th className="text-right px-6 py-3 text-sm font-medium text-gray-500">Price</th>
              <th className="text-right px-6 py-3 text-sm font-medium text-gray-500">Stock</th>
              <th className="text-right px-6 py-3 text-sm font-medium text-gray-500">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {products.map((product) => (
              <tr key={product._id} className="hover:bg-gray-50">
                <td className="px-6 py-4 font-medium">{product.name}</td>
                <td className="px-6 py-4 text-gray-500">{product.sku}</td>
                <td className="px-6 py-4 text-right">${product.price.toFixed(2)}</td>
                <td className="px-6 py-4 text-right font-bold">{product.stock}</td>
                <td className="px-6 py-4 text-right">
                  <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                    product.stock > 20
                      ? 'bg-green-100 text-green-800'
                      : product.stock > 0
                      ? 'bg-yellow-100 text-yellow-800'
                      : 'bg-red-100 text-red-800'
                  }`}>
                    {product.stock > 20 ? 'In Stock' : product.stock > 0 ? 'Low Stock' : 'Out of Stock'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
