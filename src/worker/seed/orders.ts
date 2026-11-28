import type { Order } from "../../shared/types";

// DEMO DATA — Olive & Thread is a fictional shop. All customers, addresses and
// order numbers are invented. Email domains use the reserved `.example` TLD.

const DAY = 86_400_000;
const iso = (now: Date, daysAgo: number) => new Date(now.getTime() - daysAgo * DAY).toISOString();

export function buildSeedOrders(now = new Date()): Order[] {
  const o = (
    orderNumber: string,
    customerName: string,
    customerEmail: string,
    items: Order["items"],
    status: Order["status"],
    orderedDaysAgo: number,
    shipping: { carrier?: string; tracking?: string; shippedDaysAgo?: number; deliveredDaysAgo?: number } = {},
  ): Order => ({
    orderNumber,
    customerName,
    customerEmail,
    items,
    total: Math.round(items.reduce((s, i) => s + i.price * i.quantity, 0) * 100) / 100,
    currency: "USD",
    status,
    carrier: shipping.carrier ?? null,
    trackingNumber: shipping.tracking ?? null,
    orderedAt: iso(now, orderedDaysAgo),
    shippedAt: shipping.shippedDaysAgo != null ? iso(now, shipping.shippedDaysAgo) : null,
    deliveredAt: shipping.deliveredDaysAgo != null ? iso(now, shipping.deliveredDaysAgo) : null,
  });

  return [
    o("OT-10412", "Maya Lindqvist", "maya.lindqvist@mailbox.example",
      [{ name: "Stonewashed Linen Duvet Cover — Queen, Sage", quantity: 1, price: 189 },
       { name: "Linen Pillowcase Pair — Sage", quantity: 1, price: 48 }],
      "delivered", 12, { carrier: "UPS", tracking: "1Z84A0W90312877412", shippedDaysAgo: 10, deliveredDaysAgo: 6 }),
    o("OT-10418", "Daniel Okafor", "d.okafor@postbox.example",
      [{ name: "Olive Wood Serving Board — Large", quantity: 2, price: 64 }],
      "shipped", 24, { carrier: "USPS", tracking: "9400 1118 9922 3344 5566 78", shippedDaysAgo: 21 }),
    o("OT-10423", "Priya Raman", "priya.raman@inbox.example",
      [{ name: "Waffle Cotton Throw — Oat", quantity: 1, price: 96 }],
      "processing", 1),
    o("OT-10427", "Tomás Herrera", "tomas.h@mailbox.example",
      [{ name: "Hand-thrown Ceramic Mug — Set of 4, Speckled", quantity: 1, price: 72 }],
      "delivered", 9, { carrier: "FedEx", tracking: "7745 2210 9081", shippedDaysAgo: 7, deliveredDaysAgo: 2 }),
    o("OT-10431", "Elena Fischer", "elena.fischer@postbox.example",
      [{ name: "Linen Apron — Charcoal", quantity: 2, price: 42 }],
      "delivered", 15, { carrier: "USPS", tracking: "9400 1118 9922 1200 4411 09", shippedDaysAgo: 13, deliveredDaysAgo: 9 }),
    o("OT-10433", "Grace Whitfield", "grace.w@inbox.example",
      [{ name: "Linen Napkins — Set of 6, Natural", quantity: 1, price: 54 }],
      "shipped", 5, { carrier: "UPS", tracking: "1Z84A0W90312880551", shippedDaysAgo: 3 }),
    o("OT-10436", "Hannah Moreau", "hannah.moreau@mailbox.example",
      [{ name: "Linen Sheet Set — King, White", quantity: 1, price: 289 }],
      "delivered", 18, { carrier: "UPS", tracking: "1Z84A0W90312869034", shippedDaysAgo: 16, deliveredDaysAgo: 11 }),
    o("OT-10440", "Kenji Watanabe", "kenji.w@postbox.example",
      [{ name: "Olive Wood Salad Servers", quantity: 1, price: 38 }],
      "cancelled", 14),
    o("OT-10442", "Sofia Russo", "sofia.russo@inbox.example",
      [{ name: "Linen Curtain Panel — 96in, Flax", quantity: 2, price: 156 }],
      "shipped", 6, { carrier: "FedEx", tracking: "7745 2210 9563", shippedDaysAgo: 4 }),
    o("OT-10445", "Liam Brennan", "liam.brennan@mailbox.example",
      [{ name: "Ceramic Planter — Medium, Olive Glaze", quantity: 1, price: 58 }],
      "processing", 2),
    o("OT-10447", "Amara Nwosu", "amara.nwosu@postbox.example",
      [{ name: "Linen Duvet Cover — King, Terracotta", quantity: 1, price: 219 }],
      "delivered", 20, { carrier: "UPS", tracking: "1Z84A0W90312860017", shippedDaysAgo: 18, deliveredDaysAgo: 14 }),
    o("OT-10450", "Noah Feldman", "noah.feldman@inbox.example",
      [{ name: "Waffle Bath Towel Set — Stone", quantity: 1, price: 88 }],
      "shipped", 4, { carrier: "USPS", tracking: "9400 1118 9922 7788 0012 34", shippedDaysAgo: 2 }),
    o("OT-10452", "Isabel Cortez", "isabel.cortez@mailbox.example",
      [{ name: "Linen Tablecloth — 60x108in, Oat", quantity: 1, price: 129 }],
      "processing", 1),
    o("OT-10455", "Oliver Grant", "oliver.grant@postbox.example",
      [{ name: "Olive Wood Utensil Set — 5 pieces", quantity: 1, price: 46 }],
      "delivered", 30, { carrier: "USPS", tracking: "9400 1118 9922 5500 6611 22", shippedDaysAgo: 28, deliveredDaysAgo: 25 }),
    o("OT-10458", "Maya Lindqvist", "maya.lindqvist@mailbox.example",
      [{ name: "Linen Pillowcase Pair — Oat", quantity: 1, price: 48 }],
      "shipped", 3, { carrier: "UPS", tracking: "1Z84A0W90312883390", shippedDaysAgo: 1 }),
  ];
}
