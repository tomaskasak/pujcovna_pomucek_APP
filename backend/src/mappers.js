// Převod řádků z PostgreSQL (snake_case) na tvar, se kterým pracuje frontend (camelCase),
// beze změny na existujícím datovém modelu React aplikace.

export function mapClient(row) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone || "",
    address: row.address || "",
    note: row.note || "",
  };
}

export function mapItem(row) {
  return {
    id: row.id,
    name: row.name,
    category: row.category || "",
    quantityTotal: row.quantity_total,
    dailyRate: row.daily_rate,
    monthlyRate: row.monthly_rate || null,
    priceTiers: row.price_tiers || [],
    serviceFlag: row.service_flag,
  };
}

export function mapReservation(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    itemId: row.item_id,
    quantity: row.quantity,
    startDate: row.start_date,
    endDate: row.end_date,
    deposit: row.deposit,
    price: row.price,
    status: row.status,
    paymentStatus: row.payment_status,
    returnedAt: row.returned_at,
  };
}

export function mapService(row) {
  return {
    id: row.id,
    name: row.name,
    priceText: row.price_text,
  };
}

export function mapSale(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    itemId: row.item_id,
    itemName: row.item_name,
    reservationId: row.reservation_id,
    quantity: row.quantity,
    price: row.price,
    date: row.date,
    note: row.note || "",
    status: row.status || "completed",
  };
}

export function mapProtocol(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    reservationIds: row.reservation_ids || [],
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

export function mapPayment(row) {
  return {
    id: row.id,
    clientId: row.client_id,
    reservationId: row.reservation_id,
    saleId: row.sale_id || null,
    date: row.date,
    amount: row.amount,
    method: row.method || "",
    variableSymbol: row.variable_symbol || "",
    note: row.note || "",
  };
}
