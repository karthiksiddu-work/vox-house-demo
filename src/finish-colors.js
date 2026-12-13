// Representative colour per finish, measured from the VOX catalogues. Key: "<productId>/<itemId>".
// Wood decors with a texture in texture-manifest.js use that tile's mean colour; solid colours are the
// mean of the swatch faces (groove shadows and highlights excluded). Infratop swatches (CMYK) were converted
// with the PDF's own SWOP profile and exposure-normalised so its White swatch reads #f0f0f0.
// Printed-catalogue colours: treat as a good approximation, not a RAL-accurate reference.
export default {
  // linerio
  'linerio/natural':                 '#d7b994', // measured: slat faces of the NATURAL chips, pp. 8/14/22 (= texture avg)
  'linerio/natural-black':           '#d7b994', // measured: same slat colour as Natural; the base between slats is black (#242521)
  'linerio/mocca':                   '#86644b', // measured: MOCCA chips, pp. 8/14/22
  'linerio/chocolate':               '#583a2a', // measured: CHOCOLATE chips, pp. 14/22
  'linerio/white':                   '#f7f5f5', // measured: WHITE chips, pp. 7/15/21
  'linerio/grey':                    '#9e9e99', // measured: GREY chips, pp. 7/21
  'linerio/anthracite':              '#565759', // measured: ANTHRACITE chips, pp. 7/15/21
  'linerio/black':                   '#242521', // measured: BLACK chips, pp. 7/15
  // infratop
  'infratop/golden-oak':             '#ad6c44', // measured: p29 product shot + Welo/Fronto Golden Oak swatches; NOT the p16 swatch (#63452d as printed), which contradicts the p13 GOLDEN OAK photo
  'infratop/oak':                    '#c0ab8a', // measured: p16 swatch faces, exposure-normalised (= texture avg)
  'infratop/winchester-oak':         '#a67952', // measured: p16 swatch faces, exposure-normalised (= texture avg)
  'infratop/polar-oak':              '#9c968a', // measured: p15 swatch faces, exposure-normalised (= texture avg)
  'infratop/balance-oak':            '#ecc5a2', // measured: p17 swatch faces, exposure-normalised (= texture avg)
  'infratop/basalt-oak':             '#7e7871', // measured: p15 swatch faces, exposure-normalised (= texture avg)
  'infratop/classic-chestnut':       '#926746', // measured: p18 swatch (= texture avg)
  'infratop/walnut':                 '#4d3422', // measured: p17 swatch faces, exposure-normalised (= texture avg)
  'infratop/rosewood':               '#533229', // measured: p17 swatch faces, exposure-normalised (= texture avg)
  'infratop/dark-mahogany':          '#60462f', // measured: p15 swatch faces, exposure-normalised (= texture avg)
  'infratop/tyrol-pine':             '#987861', // measured: p18 panel photo (no texture: photo too soft, bold knots repeat)
  'infratop/burma-teak':             '#b7947c', // measured: p18 panel photo (no texture: glare left blotchy patches)
  'infratop/white':                  '#f0f1f0', // measured: p19 swatch faces, exposure-normalised
  'infratop/buttercream':            '#dfd7bb', // measured: p19 swatch faces, exposure-normalised
  'infratop/light-olive':            '#c9c9b5', // measured: p19 swatch faces, exposure-normalised
  'infratop/brown':                  '#1f120e', // measured: p20 swatch faces, exposure-normalised
  'infratop/graphite':               '#2b343a', // measured: p20 swatch faces, exposure-normalised
  'infratop/black':                  '#141a1b', // measured: p20 swatch faces, exposure-normalised
  'infratop/light-oak':              '#e6c5a6', // estimated: not an Infratop colour in the brochure table; value from the Fronto LIGHT OAK V-BLACK swatch
  'infratop/honey-oak':              '#b49370', // estimated: not an Infratop colour in the brochure table; value from the Fronto / Max-3 HONEY OAK swatches
  'infratop/anthracite-grey':        '#404b4c', // estimated: not an Infratop colour in the brochure table; value from the Fronto ANTHRACITE GREY swatches (close to RAL 7016)
  // welo
  'welo/polar-oak':                  '#aca69a', // measured: Welo p6 swatch faces
  'welo/balance-oak':                '#debf9a', // measured: Welo p6 swatch faces
  'welo/winchester-oak':             '#b07a4d', // measured: Welo p6 swatch faces
  'welo/golden-oak':                 '#ac6339', // measured: Welo p6 swatch faces
  'welo/walnut':                     '#855738', // measured: Welo p6 swatch faces
  'welo/dark-mahogany':              '#684a30', // measured: Welo p6 swatch faces
  'welo/buttercream':                '#dad5bd', // measured: Welo p7 swatch faces
  'welo/light-olive':                '#c2c0ae', // measured: Welo p7 swatch faces
  'welo/graphite':                   '#424d4e', // measured: Welo p7 swatch faces
  // fronto
  'fronto/oak':                      '#c8b693', // measured: Fronto pp. 12/16 swatch faces (regular + asymmetric)
  'fronto/honey-oak':                '#b0906e', // measured: Fronto pp. 12/16 swatch faces (regular + asymmetric)
  'fronto/winchester-oak':           '#ae794c', // measured: Fronto pp. 12/16 swatch faces (regular + asymmetric)
  'fronto/golden-oak':               '#ab663c', // measured: Fronto pp. 12/16 swatch faces (regular + asymmetric)
  'fronto/walnut':                   '#865638', // measured: Fronto pp. 12/16 swatch faces (regular + asymmetric)
  'fronto/polar-oak':                '#a49e92', // measured: Fronto pp. 12/16 swatch faces (regular + asymmetric)
  'fronto/buttercream':              '#d8d2ba', // measured: Fronto pp. 13/17 swatch faces
  'fronto/light-olive':              '#c2bfac', // measured: Fronto pp. 13/17 swatch faces
  'fronto/anthracite-grey':          '#404b4c', // measured: Fronto pp. 13/17 swatch faces
  'fronto/oak-v-black':              '#cab693', // measured: Fronto p14 swatch faces (groove is black)
  'fronto/light-oak-v-black':        '#e6c5a6', // measured: Fronto p14 swatch faces (groove is black)
  'fronto/golden-oak-v-black':       '#ab663c', // estimated: same film as fronto/golden-oak (the p14 swatch reads darker, #945937, because of its black grooves)
  'fronto/walnut-v-black':           '#865638', // estimated: same film as fronto/walnut (the p14 swatch reads #6e452e)
  // max3
  'max3/oak':                        '#b1946d', // measured: Max-3 p9 swatch faces (= texture avg)
  'max3/beech':                      '#b7a488', // measured: Max-3 p9 swatch faces (= texture avg)
  'max3/ash':                        '#b6b0ad', // measured: Max-3 p9 swatch faces (= texture avg)
  'max3/golden-oak':                 '#874d2e', // measured: Max-3 p9 swatch faces (= texture avg)
  'max3/honey-oak':                  '#b19069', // measured: Max-3 p10 swatch faces (= texture avg)
  'max3/winchester-oak':             '#9f6f43', // measured: Max-3 p10 swatch faces (= texture avg)
  // primerra
  'primerra/oak-mist':               '#989384', // measured: mean of the catalogue decor photo
  'primerra/golden-oak':             '#6e4a2e', // measured: mean of the catalogue decor photo
  'primerra/imperial-oak':           '#7a6248', // measured: mean of the catalogue decor photo
  'primerra/western-oak':            '#7a6144', // measured: mean of the catalogue decor photo
  'primerra/nordic-oak':             '#7e7d71', // measured: mean of the catalogue decor photo
  'primerra/walnut-oak':             '#7a6854', // measured: mean of the catalogue decor photo
  'primerra/cherry-oak':             '#865e49', // measured: mean of the catalogue decor photo
  'primerra/oak-ebony':              '#596061', // measured: mean of the catalogue decor photo
  'primerra/malt-oak':               '#775c44', // measured: mean of the catalogue decor photo
  'primerra/caramel-oak':            '#90734b', // measured: mean of the catalogue decor photo
  'primerra/nature-oak':             '#8e734b', // measured: mean of the catalogue decor photo
  'primerra/concrete-oak':           '#686b6d', // measured: mean of the catalogue decor photo
};
