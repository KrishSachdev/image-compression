# Media Toolbox

Media Toolbox is a private photo toolbox that runs entirely in your browser. It started as an image compressor and now has 21 tools, including 34 photo effects, a live 3D dot picture and an MP4 timelapse maker. Your images are never uploaded: everything happens on your device, and the app works offline once it has loaded.

Current version: Version 6 (Media Toolbox)

## Tools

**Shrink & convert**
- Compress & convert: WebP, JPEG, PNG and PNG palette, with a side-by-side compare, target file size and batch mode
- Resize: by width and height, percent, or to fit inside a box
- Convert format: change the file type of one image or many
- PDF to images: turn the pages of a PDF into PNG, JPEG or WebP pictures

**Combine & split**
- Images to PDF: many images into one PDF (A4, Letter or fit-to-image)
- Split image: cut a picture into equal pieces, e.g. 3 across for a carousel
- Stitch images: side by side, stacked or in a grid
- Collage: 2 to 9 photos in a grid or featured layout
- GIF maker: turn several photos into an animated GIF, or an animated WebP (full colour and a smaller file; plays in browsers, WhatsApp and most apps)
- Timelapse: turn several photos into an MP4, in date order, with speed, frame shape, smooth blend and steady brightness

**Edit**
- Effects: 34 photo effects, including datamosh, blob tracking, flash light, receipt ticket, CRT, 1-bit dither, pink phosphor, ASCII, halftone, VHS, pixel sort and photo fire. Save a photo, or a moving clip as MP4 or GIF
- Dot picture: one photo as a live 3D cloud of about 500,000 points. Drag to turn it and scroll to zoom
- Crop: aspect presets for posts, stories and video, plus rotate and flip
- Adjust & filters: brightness, contrast, saturation, warmth; black & white, sepia, invert
- Frame & border: fit a whole photo into a square, 4:5 or story canvas without cropping
- Watermark: your name, your logo PNG, or both side by side, dragged into place or repeated across the picture. The logo and every setting (text, spot, size, opacity) are remembered on this device, so next time you just drop a batch and press Download all. Tick "Save as soon as dropped" and the ZIP is saved the moment the photos land
- Remove background: AI cut-out finds the person or object in any photo and removes the rest (a 46 MB model, downloaded once and run on your device). Plain backgrounds can still be removed by colour

**Privacy**
- Hide details: cover faces, names or numbers with a solid box, pixelation or blur
- Remove metadata: see what a photo gives away (location, phone, date) and remove it without re-compressing

**Colour & make**
- Colour picker & palette: pick colours and pull out a picture's main colours
- QR code maker: links, text, Wi-Fi logins or contact cards, as PNG or SVG

## How To Use

1. Open the app. It starts on Home.
2. Pick a tool from the list, the left rail, or search with Ctrl+K.
3. Drop, paste or choose your image (or PDF for PDF to images).
4. Adjust the settings.
5. Download the result, or send it to Compress to make it smaller.

## Run Locally

Option 1: Open directly

Open `index.html` in a browser. Most features work this way.

Option 2: Local server (needed for installing it as an app and for offline use)

```
python -m http.server 8000
```

Then open http://localhost:8000

## Privacy

All processing happens in your browser. Images and PDFs are never uploaded to a server.

## Credits

PDF to images uses [pdf.js](https://mozilla.github.io/pdf.js/) by Mozilla (Apache License 2.0), included in `js/vendor/pdfjs/` with its licence.

## Opening with photos

A link can pass photos from the same address: `#open=effects&photo=/path/to/photo.jpg`. See `PHOTO_HANDOFF.md`.

## Libraries

All of these ship inside the app and load only when a tool needs them:
- pdf.js by Mozilla (Apache-2.0), for PDF to images
- MediaPipe Tasks Vision and its Selfie Segmenter model by Google (Apache-2.0), to find the person for Flash light and Receipt ticket
- ONNX Runtime Web by Microsoft (MIT) with Depth Anything V2 Small (Apache-2.0), for the depth of the dot picture
- IS-Net general use from DIS by Xuebin Qin et al. (Apache-2.0), shrunk to 8-bit, for the AI cut-out in Remove background
