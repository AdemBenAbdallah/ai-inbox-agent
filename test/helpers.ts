import type { AgentEmail, OrderLookup } from "../src/worker/agent/tools";
import { buildSeedEmails, type SeedEmail } from "../src/worker/seed/emails";
import { buildSeedOrders } from "../src/worker/seed/orders";

export const NOW = new Date("2026-11-28T12:00:00Z");
export const seedEmails = buildSeedEmails(NOW);
export const seedOrders = buildSeedOrders(NOW);

export function seed(key: string): SeedEmail {
  const e = seedEmails.find((x) => x.key === key);
  if (!e) throw new Error(`no seed email ${key}`);
  return e;
}

export function toAgentEmail(e: SeedEmail): AgentEmail {
  return {
    id: `test_${e.key}`,
    fromName: e.fromName ?? "",
    fromEmail: e.from,
    toEmail: e.to ?? "",
    subject: e.subject,
    bodyText: e.text,
    receivedAt: NOW.toISOString(),
  };
}

export const memoryOrders: OrderLookup = {
  async find({ orderNumber, customerEmail }) {
    return seedOrders.filter(
      (o) =>
        (orderNumber && o.orderNumber === orderNumber) ||
        (customerEmail && o.customerEmail.toLowerCase() === customerEmail.toLowerCase()),
    );
  },
};
