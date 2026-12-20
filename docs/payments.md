# Paid grants

Payments only move a held name to granted. Stripe and BTCPay can run together
or alone.

## Stripe

Set `GLYPHSIG_STRIPE_SECRET_KEY`, `GLYPHSIG_STRIPE_WEBHOOK_SECRET` and
`GLYPHSIG_STRIPE_PRICE_ID` (a recurring price, e.g. $12/year) to charge for
grants. Claiming a name and signing stay free; a held name gets a
**Get granted** button that opens Stripe Checkout.

- In Stripe, create the product and yearly price, then a webhook endpoint at
  `https://<your-domain>/api/billing/webhook` for
  `checkout.session.completed`, `customer.subscription.created`,
  `customer.subscription.updated` and `customer.subscription.deleted`. Turn on
  the customer portal so people can update cards and cancel.
- Checkout turns on Stripe Tax (`automatic_tax`) and asks only for the address
  parts tax needs (country, plus ZIP/postal code where required), so set up
  Stripe Tax (head office, registrations, product tax code) before going live.
  Make the price tax-inclusive or tax-exclusive in Stripe.
- Or set `GLYPHSIG_STRIPE_MANAGED_PAYMENTS=1` to use Stripe Managed Payments:
  Stripe becomes the merchant of record and handles sales tax/VAT, fraud and
  buyer support, so you need no tax registrations. The product needs an eligible
  digital tax code. Checkout then uses a preview API version; other calls don't.

## Crypto (BTCPay Server)

Set `GLYPHSIG_BTCPAY_URL`, `GLYPHSIG_BTCPAY_STORE_ID`, `GLYPHSIG_BTCPAY_API_KEY`
and `GLYPHSIG_BTCPAY_WEBHOOK_SECRET` to add a **Pay with crypto** button
(Bitcoin, Lightning, Monero, or whatever your BTCPay store accepts). It works
alongside Stripe or on its own.

- Crypto grants are prepaid: each settled invoice grants the name for
  `GLYPHSIG_CRYPTO_PERIOD_DAYS` (365). Paying again adds a period on top of the
  paid-through date. Wallets can't be charged automatically, so there is no
  subscription; the holder clicks **Add a year** to renew.
- A lapsed crypto grant stays granted for `GLYPHSIG_CRYPTO_GRACE_DAYS` (14),
  then returns to `held`.
- In BTCPay: create a store, enable the wallets you want (the Monero plugin for
  XMR), create a Greenfield API key with `btcpay.store.cancreateinvoice` and
  `btcpay.store.canviewinvoices`, and add a webhook to
  `https://<your-domain>/api/billing/crypto/webhook` for **An invoice has been
  settled**. Its secret is `GLYPHSIG_BTCPAY_WEBHOOK_SECRET`.
- Webhooks are signature-checked (`BTCPay-Sig`), the invoice is re-read from
  BTCPay before granting, and each invoice is applied once.
- Price defaults to `GLYPHSIG_CRYPTO_PRICE` 12.00 `GLYPHSIG_CRYPTO_CURRENCY` USD;
  BTCPay converts it to the coin at checkout. No tax is calculated on crypto
  payments; account for it yourself if you're registered.

## How grants and billing interact

- Payment grants the name. A canceled or unpaid subscription returns it to
  `held`; `past_due` keeps the grant while Stripe retries the card.
- Grants made by `npm run admin -- grant` are free and never touched by billing.
  `revoke` takes any grant back.
- Billing overrides `GLYPHSIG_AUTO_GRANT`. Set `GLYPHSIG_PUBLIC_URL` so Stripe
  returns buyers to the right host. `GLYPHSIG_PRICE_LABEL` is the text on the button.
- Webhooks are signature-checked, deduplicated by event id, and retried by
  Stripe if processing fails.
