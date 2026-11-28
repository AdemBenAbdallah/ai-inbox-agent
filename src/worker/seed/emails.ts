import type { Category, InboundEmail } from "../../shared/types";

// DEMO DATA — every sender, company, invoice and order below is fictional.
// Email domains use the reserved `.example` TLD so nothing can ever be delivered.

export interface SeedEmail extends InboundEmail {
  key: string;
  /** Minutes before "now" the email arrived (for the initial demo inbox). */
  minutesAgo: number;
  /** Held back from the initial inbox so "Simulate incoming email" has fresh mail to drop. */
  holdBack?: boolean;
  /** Expected category — used by tests to check the demo classifier. */
  expected: Category;
}

const DAY = 86_400_000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const longDate = (d: Date) => `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
const dmyDate = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
const monthName = (d: Date) => MONTHS[d.getUTCMonth()];

export const SHOP_ADDRESS = "hello@oliveandthread.example";

export function buildSeedEmails(now = new Date()): SeedEmail[] {
  const to = SHOP_ADDRESS;
  return [
    // ── Order issues & support ──────────────────────────────────────────────
    {
      key: "wrong-colour-duvet",
      expected: "order_issue",
      minutesAgo: 14,
      from: "maya.lindqvist@mailbox.example",
      fromName: "Maya Lindqvist",
      to,
      subject: "Wrong colour duvet cover — order OT-10412",
      text: `Hi there,

My order OT-10412 arrived on Saturday, thank you for the lovely packaging! Unfortunately the duvet cover inside is Terracotta, not the Sage I ordered (the pillowcases are the right colour, so it's just the cover).

Could you let me know how to swap it? I'd really like to have it before my parents visit in two weeks.

Thanks so much,
Maya`,
    },
    {
      key: "where-is-my-order",
      expected: "order_issue",
      minutesAgo: 38,
      from: "d.okafor@postbox.example",
      fromName: "Daniel Okafor",
      to,
      subject: "WHERE IS MY ORDER?? 3 weeks and nothing",
      text: `I ordered two serving boards (order OT-10418) more than three weeks ago. The tracking hasn't moved in 18 days and nobody has answered my last message.

This is completely unacceptable. They were meant to be a wedding gift and the wedding is next Saturday. If I don't hear back today with a real answer I'm filing a chargeback with my bank and leaving a review everywhere I can.

Daniel Okafor`,
    },
    {
      key: "change-address",
      expected: "order_issue",
      minutesAgo: 95,
      from: "priya.raman@inbox.example",
      fromName: "Priya Raman",
      to,
      subject: "Can I change the shipping address on my order?",
      text: `Hello!

I placed an order yesterday for the oat waffle throw and just realised it's going to my old flat. Is it possible to update the shipping address before it ships? The new address is 42 Larkspur Lane, Apt 3, Portland, OR 97211.

Thank you!
Priya`,
    },
    {
      key: "broken-mugs",
      expected: "order_issue",
      minutesAgo: 160,
      from: "tomas.h@mailbox.example",
      fromName: "Tomás Herrera",
      to,
      subject: "Mugs arrived broken (OT-10427)",
      text: `Hi,

My set of four speckled mugs (order OT-10427) was delivered on Wednesday but two of them are cracked straight through — the box looked crushed on one corner. I've attached photos to this email.

I'd like a replacement for the two broken mugs, or a partial refund if that's easier. Pretty disappointed as these were a birthday present for my partner.

Tomás`,
    },
    {
      key: "apron-care",
      expected: "support",
      minutesAgo: 240,
      from: "elena.fischer@postbox.example",
      fromName: "Elena Fischer",
      to,
      subject: "Question about washing the linen aprons",
      text: `Hi Olive & Thread,

I bought two of your charcoal linen aprons a couple of weeks ago and absolutely love them. Quick question before I wash them for the first time: can they go in the dryer, or should I line dry? And is it ok to iron them on high heat?

Many thanks,
Elena`,
    },
    {
      key: "return-sheets",
      expected: "order_issue",
      minutesAgo: 410,
      holdBack: true,
      from: "hannah.moreau@mailbox.example",
      fromName: "Hannah Moreau",
      to,
      subject: "Return request for sheet set OT-10436",
      text: `Hello,

I'd like to return the king linen sheet set from order OT-10436. They're beautiful but we've ended up switching to a queen bed. The set has been washed once — is that still ok for a return or exchange?

Best,
Hannah Moreau`,
    },
    {
      key: "ship-to-canada",
      expected: "support",
      minutesAgo: 520,
      holdBack: true,
      from: "j.tremblay@courriel.example",
      fromName: "Julien Tremblay",
      to,
      subject: "Do you ship to Canada?",
      text: `Hi,

I'm based in Montréal and would love to order a couple of your linen tablecloths for the holidays. Do you ship to Canada, and roughly how long does delivery take? Will I have to pay import duties on arrival?

Merci,
Julien`,
    },

    // ── Sales leads ─────────────────────────────────────────────────────────
    {
      key: "hotel-wholesale",
      expected: "sales_lead",
      minutesAgo: 75,
      from: "purchasing@juniperhouse.example",
      fromName: "Clara Benton — Juniper House Hotel",
      to,
      subject: "Wholesale inquiry — 32-room boutique hotel",
      text: `Good morning,

I'm the purchasing manager at Juniper House, a 32-room boutique hotel opening in Hudson, NY this spring. We love your stonewashed linen and would like to discuss wholesale pricing for:

• 70 king duvet covers (Sage and Natural)
• 140 pillowcase pairs
• 40 linen tablecloths for our restaurant

Could you send your wholesale price list, minimum order quantities and lead times? We'd ideally take delivery by mid-March. Happy to jump on a call this week.

Kind regards,
Clara Benton
Purchasing Manager, Juniper House Hotel`,
    },
    {
      key: "concept-store",
      expected: "sales_lead",
      minutesAgo: 300,
      from: "hello@marlowfinch.example",
      fromName: "Marlow & Finch",
      to,
      subject: "Stocking Olive & Thread at our concept store",
      text: `Hi there,

We run Marlow & Finch, a small homeware concept store in Asheville. A customer brought in one of your olive wood boards and we've been hooked since. Would you be open to a stockist / retail partnership? We'd start with a mixed opening order of around $2,500 at wholesale.

What are your wholesale terms and do you offer any exclusivity by city?

Warmly,
Jo Marlow`,
    },
    {
      key: "corporate-gifting",
      expected: "sales_lead",
      minutesAgo: 620,
      holdBack: true,
      from: "events@northwind-legal.example",
      fromName: "Rebecca Shaw",
      to,
      subject: "Quote for 60 engraved olive wood boards (corporate gifting)",
      text: `Hello,

Our firm is looking for year-end client gifts and your olive wood serving boards are on our shortlist. Could you provide a quote for 60 boards with our logo laser-engraved, gift-wrapped, delivered to one address by December 15?

If bulk pricing is available please include it. We'd need an invoice to our accounts team.

Thanks,
Rebecca Shaw
Office & Events Manager`,
    },

    // ── Supplier invoices (in the email body) ───────────────────────────────
    (() => {
      const issued = addDays(now, -3);
      const due = addDays(now, 5);
      return {
        key: "invoice-flaxworks",
        expected: "invoice" as const,
        minutesAgo: 55,
        from: "accounts@flaxworksmill.example",
        fromName: "Flaxworks Mill",
        to,
        subject: "Invoice FWM-2026-0187 — November linen order",
        text: `Hi Olive & Thread team,

Please find your invoice for the November linen order below.

Invoice Number: FWM-2026-0187
Invoice Date: ${isoDate(issued)}
Due Date: ${isoDate(due)}
Payment terms: Net 8

Items:
- Belgian linen, natural, 280cm width — 120 × $11.50 = $1,380.00
- Stonewashed linen, sage dyed — 80 × $13.25 = $1,060.00
- Cotton twill tape, 2cm — 200 × $0.45 = $90.00

Subtotal: $2,530.00
Freight: $85.00
Total Due: $2,615.00 USD

Bank transfer details are unchanged. Thank you for your business!

Ruth Calloway
Accounts, Flaxworks Mill`,
      };
    })(),
    (() => {
      const due = addDays(now, 12);
      return {
        key: "invoice-parcelkite",
        expected: "invoice" as const,
        minutesAgo: 200,
        from: "billing@parcelkite.example",
        fromName: "Parcelkite Shipping",
        to,
        subject: `Your Parcelkite invoice for ${monthName(addDays(now, -20))} is ready`,
        text: `Hello Olive & Thread,

Your monthly shipping invoice is ready.

Invoice #: PK-55821
Amount due: $412.60
Due: ${longDate(due)}

Description | Qty | Unit price | Amount
Domestic Ground labels | 46 | $6.85 | $315.10
Priority Express labels | 5 | $16.90 | $84.50
Address correction fees | 2 | $6.50 | $13.00

Payment will be collected automatically from the card on file on the due date.

— The Parcelkite billing team`,
      };
    })(),
    (() => {
      const issued = addDays(now, -12);
      const due = addDays(now, 2);
      return {
        key: "invoice-kiln",
        expected: "invoice" as const,
        minutesAgo: 340,
        from: "studio@kilnandco.example",
        fromName: "Kiln & Co. Ceramics",
        to,
        subject: "Invoice 2026-114 (wholesale mugs & planters)",
        text: `Hi Sam,

Thanks again for the restock order — everything shipped Monday. Invoice below.

INVOICE 2026-114
Issued: ${longDate(issued)}
Payment due: ${longDate(due)}

48 x Speckled stoneware mug @ $9.50 = $456.00
24 x Medium planter, olive glaze @ $14.00 = $336.00
1 x Packing & crating @ $40.00 = $40.00

TOTAL: $832.00

Payable by ACH. Shout if anything arrived damaged.

Ines
Kiln & Co. Ceramics`,
      };
    })(),
    (() => {
      const issued = addDays(now, -30);
      const due = addDays(now, -2);
      return {
        key: "invoice-atelier-lumen",
        expected: "invoice" as const,
        minutesAgo: 900,
        holdBack: true,
        from: "studio@atelierlumen.example",
        fromName: "Atelier Lumen Photography",
        to,
        subject: "Reminder: invoice AL-0942 (product photography)",
        text: `Bonjour,

A gentle reminder that the invoice below for the autumn linen collection shoot is now due.

Invoice No. AL-0942
Date: ${dmyDate(issued)}
Payment due by ${dmyDate(due)}

- Studio day, linen collection — 1 × €850.00 = €850.00
- Retouching, web-ready images — 40 × €12.00 = €480.00
- Prop styling — 1 × €220.00 = €220.00

Total: €1,550.00 EUR

IBAN on the original invoice. Merci!
Camille Durand
Atelier Lumen`,
      };
    })(),

    // ── Newsletters ─────────────────────────────────────────────────────────
    {
      key: "newsletter-shopfront",
      expected: "newsletter",
      minutesAgo: 130,
      from: "digest@shopfrontweekly.example",
      fromName: "Shopfront Weekly",
      to,
      subject: "This week in e-commerce: holiday shipping cut-offs & BFCM recap",
      text: `Shopfront Weekly — Issue #212

In this issue:
1. Holiday shipping cut-off dates for every major carrier
2. BFCM recap: what small brands saw this year
3. Five email flows worth setting up before January

Read the full issue online.

You're receiving this because you subscribed at shopfrontweekly.example.
Unsubscribe | Manage preferences`,
    },
    {
      key: "newsletter-textile",
      expected: "newsletter",
      minutesAgo: 700,
      from: "news@textiletrends.example",
      fromName: "Textile Trends Digest",
      to,
      subject: "Winter palette: 12 colours buyers are asking for",
      text: `TEXTILE TRENDS DIGEST — Monthly edition

This month: the 12 winter colours wholesale buyers keep requesting, why washed linen is still growing, and a short interview with a natural-dye studio.

View this email in your browser.

To stop receiving the Textile Trends newsletter, unsubscribe here.`,
    },
    {
      key: "newsletter-platform",
      expected: "newsletter",
      minutesAgo: 1300,
      holdBack: true,
      from: "updates@cartwheel-commerce.example",
      fromName: "Cartwheel Commerce",
      to,
      subject: "Your November store recap + new features",
      text: `Hi Olive & Thread,

Here's your monthly recap from Cartwheel Commerce: 214 orders, 3.1% conversion, and your top product was the Stonewashed Linen Duvet Cover.

New this month: bulk-edit product tags and scheduled discount codes.

You are receiving this product update newsletter as a Cartwheel merchant. Unsubscribe from product updates.`,
    },

    // ── Spam ────────────────────────────────────────────────────────────────
    {
      key: "spam-giftcard",
      expected: "spam",
      minutesAgo: 180,
      from: "rewards@prize-center.example",
      fromName: "Customer Rewards",
      to,
      subject: "Congratulations!! You've been selected for a $500 gift card",
      text: `CONGRATULATIONS!

You have been selected as this week's lucky winner of a $500 gift card. Click here to claim your reward now — offer expires in 24 hours!

Act now, limited time only. 100% free, no purchase necessary.`,
    },
    {
      key: "spam-seo",
      expected: "spam",
      minutesAgo: 450,
      from: "growth.team@rank-rocket.example",
      fromName: "Rank Rocket SEO",
      to,
      subject: "Rank #1 on Google — guaranteed results in 7 days",
      text: `Dear website owner,

I noticed your website is not ranking on the first page of Google. Our SEO experts guarantee #1 rankings within 7 days, 10,000 backlinks and 300% more traffic.

Reply YES for a free audit. Special price this week only!

Best regards,
Kevin, SEO Specialist`,
    },
    {
      key: "spam-phishing",
      expected: "spam",
      minutesAgo: 1000,
      holdBack: true,
      from: "security@paymnt-verify.example",
      fromName: "Payment Security Team",
      to,
      subject: "Urgent: verify your payment account to avoid suspension",
      text: `Dear merchant,

We detected unusual activity on your payment account. To avoid permanent suspension you must verify your account within 12 hours by clicking the secure link below and confirming your password and card details.

Verify account now.

Payment Security Team`,
    },
  ];
}
