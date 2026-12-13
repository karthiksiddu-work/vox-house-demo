# VOX House: a walk-through 3D experience centre (concept demo)

A house you can stand inside in the browser. Look around in 360°, tap a wall, floor, ceiling or facade, and change the product, profile and colour while the lighting stays true to the room.

> **This is an independent concept demo, not an official VOX website.** It is not affiliated with, commissioned by or endorsed by VOX. Product names and data come from the public VOX catalogues and are shown for demonstration only.

### [Open the live demo](https://karthiksiddu-work.github.io/vox-house-demo/)

[![Watch the demo film, 1 min 47 s](media/film_poster.jpg)](https://karthiksiddu-work.github.io/vox-house-demo/film.html)

**[Watch the demo film](https://karthiksiddu-work.github.io/vox-house-demo/film.html)** (1 min 47 s, with narration and music). The file itself is [media/vox_house_demo.mp4](media/vox_house_demo.mp4).

![Day, evening and LED glow on the exterior](media/preview.gif)

## Screenshots

| Living room, evening | Bedroom, LED glow |
|---|---|
| ![Living room in the evening mood with the finish picker](media/screen_living.jpg) | ![Bedroom in the LED glow mood](media/screen_bedroom.jpg) |

![Exterior at night with the LED glow mood and the facade picker](media/screen_exterior.jpg)

## What it does

- **Three spaces:** exterior, living room and bedroom, each with several standing points and a full 360° view.
- **Swappable surfaces:** Linerio slat wall panels, Infratop and Welo ceilings, Primerra SPC flooring (plank and herringbone), Max-3 and Fronto facades.
- **Three lighting moods:** day, evening and LED glow. The light is computed in advance with a physically based renderer (Blender Cycles), one set of lightmaps per mood.
- **Estimate and quote:** quantities per surface from editable sizes, a printable spec sheet, a WhatsApp message with the selection, and a share link that reopens the same design.
- **Installation view:** a step-by-step build-up of each product.
- **Try on my wall:** place a finish on a photo of your own wall.
- **Phones, desktops and touchscreens:** one page, no install. Each room is downloaded once (10 to 21 MB) and kept by the browser; on desktops the whole house is saved and then also works offline.

## Limits of the demo

- The callback form stores the request in the visitor's own browser only. Nothing is sent anywhere.
- No prices are shown. Quantities are estimates.
- Several product values are approximations taken from catalogue pages: some colours, slat widths and textures.
- The baked light does not change with the colour of the chosen finish.

## Run it locally

The site is static and has no build step. Serve this folder with any web server and open `index.html`, for example:

```
npx serve .
```

## Credits

- [three.js](https://threejs.org), MIT licence (see `vendor/three/LICENSE`).
- Furniture, plants, fabrics and sky images from [Poly Haven](https://polyhaven.com), CC0.
- Rooms modelled and lit with [Blender](https://www.blender.org).
