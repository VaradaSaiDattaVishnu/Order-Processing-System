const API_BASE = '/api';

async function fetchAPI(endpoint: string, options: RequestInit = {}) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;

  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (!res.ok) {
    const error = await res.json().catch(() => ({ error: 'Request failed' }));
    throw new Error(error.error || 'Request failed');
  }

  return res.json();
}

// ─── Auth ────────────────────────────────────────────────
export async function login(email: string, password: string) {
  const data = await fetchAPI('/users/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  localStorage.setItem('token', data.token);
  return data;
}

export async function register(name: string, email: string, password: string) {
  const data = await fetchAPI('/users/register', {
    method: 'POST',
    body: JSON.stringify({ name, email, password }),
  });
  localStorage.setItem('token', data.token);
  return data;
}

export function logout() {
  localStorage.removeItem('token');
}

export function getToken() {
  return typeof window !== 'undefined' ? localStorage.getItem('token') : null;
}

// ─── Orders ──────────────────────────────────────────────
export async function getOrders() {
  return fetchAPI('/orders');
}

export async function getOrder(id: string) {
  return fetchAPI(`/orders/${id}`);
}

export async function createOrder(items: { productId: string; name: string; quantity: number; price: number }[]) {
  return fetchAPI('/orders', {
    method: 'POST',
    body: JSON.stringify({ items }),
  });
}

// ─── Inventory ───────────────────────────────────────────
export async function getProducts() {
  return fetchAPI('/inventory');
}

// ─── Notifications ───────────────────────────────────────
// Routed through the API Gateway (and the Next.js rewrite), so there is no
// hard-coded backend host — works identically in dev, Docker, and prod.
export async function getNotifications() {
  return fetchAPI('/notifications');
}
