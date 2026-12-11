# Vendored third-party files (served from our own origin – no CDN)

| Files | Project | Version | Licence (as declared in the npm package / shipped LICENSE file) |
|---|---|---|---|
| `tesseract/tesseract.min.js`, `tesseract/worker.min.js` | tesseract.js | 7.0.0 | Apache-2.0 |
| `tesseract/tesseract-core-*lstm.wasm.js` | tesseract.js-core (Tesseract OCR compiled to WebAssembly) | 7.0.0 | Apache-2.0 (`LICENSE-tesseract-core.txt`) |
| `tesseract/eng.traineddata.gz` | @tesseract.js-data/eng (`4.0.0_best_int`, English LSTM model) | 1.0.0 | package.json says MIT; the upstream Tesseract model data is Apache-2.0 – confirm before launch |
| `zxing/zxing.min.js` | @zxing/library | 0.21.3 | package.json says MIT; the shipped LICENSE file is Apache-2.0 (`zxing/LICENSE`) – both permissive, confirm before launch |

Update procedure: `npm i tesseract.js @tesseract.js-data/eng @zxing/library` in a scratch folder, copy the files above, re-run `npm run test:e2e`.
Sizes: tesseract core ≈ 3.9 MB per variant (SIMD + non-SIMD fallback), language model ≈ 3.0 MB, ZXing ≈ 0.34 MB. They are downloaded **only** when a user opens the label-photo / barcode flow and are cached by the browser.
Licence information here was read from the packages, not from a lawyer – have it confirmed with the rest of the third-party review.
