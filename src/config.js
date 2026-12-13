// App-level settings for the VOX House demo.

export const MOODS = [
  { id: 'day', label: 'Day' },
  { id: 'evening', label: 'Evening' },
  { id: 'led', label: 'LED glow' },
];

// Public sales WhatsApp number shown on voxindia.co/Contact. Blank it to hide the WhatsApp button.
export const CONTACT = { whatsapp: '916366844251' };

// Where models and textures live, relative to index.html.
export const BASE = './public/';

// Spaces, products and features the shell tries to load; missing files are skipped.
export const SPACE_IDS = ['exterior', 'living', 'bedroom'];
export const PRODUCT_IDS = ['linerio', 'primerra', 'primerra-herringbone', 'infratop', 'welo', 'max3', 'fronto'];

export const DEFAULT_SPACE = 'living';
