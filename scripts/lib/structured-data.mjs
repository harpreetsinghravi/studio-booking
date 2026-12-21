#!/usr/bin/env node
// Structured-data check for consumer sites (product pages): fetches each URL, extracts JSON-LD and validates
// Product markup against Google's merchant-listing requirements (Google Search Central, "Merchant listing
// structured data", accessed 2026-12-21): required name, image, offers (Offer, not AggregateOffer) with price > 0
// and an ISO 4217 priceCurrency; recommended fields reported as warnings. Exit 0 only without errors.
//   node scripts/lib/structured-data.mjs <url>...
const RECOMMENDED = ['description', 'brand', 'sku', 'material'];
const OFFER_RECOMMENDED = ['availability', 'url', 'itemCondition', 'hasMerchantReturnPolicy', 'shippingDetails'];

export function extractJsonLd(html) {
  const blocks = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(
    (m) => m[1],
  );
  const items = [];
  for (const block of blocks) {
    const data = JSON.parse(block);
    const list = Array.isArray(data) ? data : (data['@graph'] ?? [data]);
    items.push(...list);
  }
  return items;
}

const types = (item) => [].concat(item?.['@type'] ?? []);

export function validateProduct(product) {
  const errors = [];
  const warnings = [];
  if (!product.name) errors.push('Product.name is required');
  if (!product.image || (Array.isArray(product.image) && !product.image.length))
    errors.push('Product.image is required');
  const offers = [].concat(product.offers ?? []);
  if (!offers.length) errors.push('Product.offers is required');
  for (const offer of offers) {
    if (types(offer).includes('AggregateOffer'))
      errors.push('offers must be an Offer (the merchant is the seller), not AggregateOffer');
    const price = Number(offer.price ?? offer.priceSpecification?.price);
    if (!(price > 0))
      errors.push(`Offer.price must be greater than 0 (got ${offer.price ?? offer.priceSpecification?.price})`);
    const currency = offer.priceCurrency ?? offer.priceSpecification?.priceCurrency;
    if (!/^[A-Z]{3}$/.test(currency ?? '')) errors.push(`Offer.priceCurrency must be ISO 4217 (got ${currency})`);
    for (const key of OFFER_RECOMMENDED) if (offer[key] === undefined) warnings.push(`Offer.${key} recommended`);
  }
  for (const key of RECOMMENDED) if (product[key] === undefined) warnings.push(`Product.${key} recommended`);
  return { errors, warnings };
}

export function validatePage(html) {
  const products = extractJsonLd(html).filter(
    (item) => types(item).includes('Product') || types(item).includes('ProductGroup'),
  );
  if (!products.length) return { errors: ['no Product JSON-LD found'], warnings: [] };
  return products
    .map(validateProduct)
    .reduce((acc, r) => ({ errors: [...acc.errors, ...r.errors], warnings: [...acc.warnings, ...r.warnings] }), {
      errors: [],
      warnings: [],
    });
}

async function cli(urls) {
  let failed = false;
  for (const url of urls) {
    const response = await fetch(url);
    const { errors, warnings } = validatePage(await response.text());
    console.log(`${errors.length ? 'FAIL' : 'PASS'} ${url}`);
    for (const e of errors) console.log(`  error: ${e}`);
    for (const w of warnings) console.log(`  warning: ${w}`);
    failed ||= errors.length > 0;
  }
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) cli(process.argv.slice(2));
