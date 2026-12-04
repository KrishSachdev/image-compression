# Photo hand-off: opening Media Toolbox with photos

This is the contract for the Photo Finder chat. Nothing in the toolbox needs to change for it to work.

## The link

```
<toolbox address>#open=<tool>&photo=<path>&photo=<path>...
```

For Photo Finder, the toolbox address is `http://127.0.0.1:8650/tools/image/`.

| Part | Meaning |
|---|---|
| `open=<tool>` | Optional. The tool to open, for example `effects`, `watermark`, `timelapse`, `crop`, `adjust`, `compress`. Leave it out to land on Home, which shows "N photos ready. Pick a tool." The photos then go to whichever tool is opened. |
| `photo=<path>` | One per photo, as many as needed, up to 500. URL-encode each value. |

It goes after the `#`, not after a `?`. The browser never sends that part to a server, and the service worker doesn't see it.

## Examples

One photo, straight into Effects:

```
http://127.0.0.1:8650/tools/image/#open=effects&photo=%2Ffull%2Fcamera%2F18342
```

Three photos, the user picks the tool:

```
http://127.0.0.1:8650/tools/image/#photo=%2Ffull%2Fcamera%2F1&photo=%2Ffull%2Fcamera%2F2&photo=%2Ffull%2Fcamera%2F3
```

A sequence into a timelapse:

```
http://127.0.0.1:8650/tools/image/#open=timelapse&photo=%2Ffull%2Fcamera%2F1&photo=%2Ffull%2Fcamera%2F2
```

In JavaScript:

```js
const paths = ids.map((id) => `/full/camera/${id}`);
const hash = ["open=effects", ...paths.map((p) => `photo=${encodeURIComponent(p)}`)].join("&");
window.open(`/tools/image/#${hash}`, "_blank");
```

## Rules the toolbox enforces

- **Same address only.** A path is resolved against the page. If the result isn't the same protocol, host and port as the page, it's refused and never requested. That covers `https://…`, `//other.host/…`, `data:` and `javascript:` values.
- **No redirects.** A redirect counts as a failed photo.
- **Images only.** The response must have an `image/*` content type.
- **Nothing is sent.** The toolbox only reads the photos with `GET`. All editing happens in the browser.
- **Saving.** Edits go through the browser's normal download, so they land in Downloads. The toolbox has no way to write to the NAS.
- **Failures are reported.** A message says how many were refused or failed; the rest still load.
- **No photo in the link.** The toolbox works exactly as it does without this feature.
- **Double-clicked `index.html`.** Links with photos are refused there, because a `file://` page has no address to match.

## What Photo Finder has to serve

1. **The toolbox files** at `/tools/image/`, from the Media Toolbox folder: `index.html`, `styles.css`, `sw.js`, `manifest.webmanifest`, `icons/`, `js/`.
   - Serve `.js` as `text/javascript` and `.webmanifest` as `application/manifest+json`.
2. **The full-size JPEGs** on the same address, for example `/full/<library>/<id>`.
   - Keep them **outside** `/tools/image/`.
   - Status 200 and `Content-Type: image/jpeg`.
   - Optional, and recommended: `Content-Disposition: inline; filename="DSC_1234.jpg"`. The toolbox uses that name for saved files (`DSC_1234-crt.png`). Without it, the last part of the path is used if it has an extension, otherwise `photo-1.jpg`.

RAW files need turning into JPEG first; browsers can't open them.

## Service worker

The toolbox registers its own worker with the scope `/tools/image/`. It caches only its own files, so photos are always fetched fresh. It won't touch Photo Finder's page.

After an update to the toolbox, an open tab says "Media Toolbox was updated. Reload the page to get the new version."
