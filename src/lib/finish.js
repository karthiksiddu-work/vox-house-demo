// Colour lookup for a finish: a colour measured from the catalogue wins over the descriptor's estimate.
import finishColors from '../finish-colors.js';

const asHex = (v) => (typeof v === 'string' ? v : v?.hex ?? v?.color ?? null);

export function finishHex(productId, item) {
  return asHex(finishColors[`${productId}/${item.id}`]) ?? item.hex ?? '#888888';
}
