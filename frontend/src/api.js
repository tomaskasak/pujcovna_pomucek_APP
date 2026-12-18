// Tenká vrstva nad fetch() pro komunikaci s backend API.
const BASE = "/api";

// Zavolá se, kdykoli server odpoví 401 (nepřihlášeno / session vypršela) —
// App.jsx si na to napojí přepnutí na přihlašovací obrazovku.
let unauthorizedHandler = null;
export function onUnauthorized(handler) {
  unauthorizedHandler = handler;
}

async function request(path, options = {}) {
  const res = await fetch(BASE + path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  if (res.status === 401 && unauthorizedHandler) {
    unauthorizedHandler();
  }
  if (!res.ok) {
    let message = "Požadavek na server selhal.";
    try {
      const body = await res.json();
      if (body && body.error) message = body.error;
    } catch {
      // odpověď nebyla JSON — necháme obecnou zprávu
    }
    throw new Error(message);
  }
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  getMe: () => request("/auth/me"),
  getUsers: () => request("/auth/users"),
  login: (username, password) => request("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }),
  logout: () => request("/auth/logout", { method: "POST" }),
  getPublicItems: () => request("/public/items"),
  getPublicServices: () => request("/public/services"),
  submitPublicReservation: (data) => request("/public/reservations", { method: "POST", body: JSON.stringify(data) }),

  getState: () => request("/state"),

  createClient: (data) => request("/clients", { method: "POST", body: JSON.stringify(data) }),
  updateClient: (id, patch) => request(`/clients/${id}`, { method: "PUT", body: JSON.stringify(patch) }),
  deleteClient: (id) => request(`/clients/${id}`, { method: "DELETE" }),

  createItem: (data) => request("/items", { method: "POST", body: JSON.stringify(data) }),
  updateItem: (id, patch) => request(`/items/${id}`, { method: "PUT", body: JSON.stringify(patch) }),
  deleteItem: (id) => request(`/items/${id}`, { method: "DELETE" }),
  uploadItemPhoto: (id, data, contentType) =>
    request(`/items/${id}/photos`, { method: "POST", body: JSON.stringify({ data, contentType }) }),
  deleteItemPhoto: (id, photoId) => request(`/items/${id}/photos/${photoId}`, { method: "DELETE" }),

  createReservation: (data) => request("/reservations", { method: "POST", body: JSON.stringify(data) }),
  updateReservation: (id, patch) => request(`/reservations/${id}`, { method: "PUT", body: JSON.stringify(patch) }),
  returnReservation: (id, data) => request(`/reservations/${id}/return`, { method: "PUT", body: data ? JSON.stringify(data) : undefined }),
  unreturnReservation: (id) => request(`/reservations/${id}/unreturn`, { method: "PUT" }),
  approveReservation: (id) => request(`/reservations/${id}/approve`, { method: "PUT" }),
  rejectReservation: (id) => request(`/reservations/${id}/reject`, { method: "PUT" }),
  deleteReservation: (id) => request(`/reservations/${id}`, { method: "DELETE" }),
  setPaymentStatus: (id, paymentStatus) =>
    request(`/reservations/${id}/payment-status`, { method: "PUT", body: JSON.stringify({ paymentStatus }) }),

  createPayment: (data) => request("/payments", { method: "POST", body: JSON.stringify(data) }),
  updatePayment: (id, patch) => request(`/payments/${id}`, { method: "PUT", body: JSON.stringify(patch) }),
  deletePayment: (id) => request(`/payments/${id}`, { method: "DELETE" }),

  getProtocols: () => request("/protocols"),

  createSale: (data) => request("/sales", { method: "POST", body: JSON.stringify(data) }),
  updateSale: (id, patch) => request(`/sales/${id}`, { method: "PUT", body: JSON.stringify(patch) }),
  deleteSale: (id) => request(`/sales/${id}`, { method: "DELETE" }),
  completeSale: (id, data) => request(`/sales/${id}/complete`, { method: "POST", body: JSON.stringify(data || {}) }),
  cancelSale: (id) => request(`/sales/${id}/cancel`, { method: "POST" }),
};
