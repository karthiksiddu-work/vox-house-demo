// Product registry. Each descriptor is its own file; missing or broken ones are skipped.
import { PRODUCT_IDS } from '../config.js';

const products = {};
await Promise.all(PRODUCT_IDS.map(async (id) => {
  try {
    const d = (await import(`./${id}.js`)).default;
    if (d && d.id === id && Array.isArray(d.options)) products[id] = d;
    else console.warn(`[products] ${id}.js does not export a valid descriptor`);
  } catch (err) {
    console.info(`[skip] product ${id}: ${err.message}`);
  }
}));
export default products;
