# AS Bookings user manual

- `AS-Bookings-Manual-v1.0.0.pdf` is the manual to share.
- `manual.html` is the source. Edit the text there. `manual.css` is the A4 layout.
- `images/` holds the screenshots. They use made-up sample data only, never real bookings.

## Updating it

1. Edit `manual.html`. For a new app version, also add a row to the Versions table and change the version on the cover.
2. If screens changed, retake the screenshots:
   ```sh
   (cd app && python3 -m http.server 8766) &
   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new \
     --remote-debugging-port=9333 --user-data-dir="$(mktemp -d)" about:blank &
   cd docs/manual/tools && node screenshots.mjs ../../../api /tmp/shots
   for f in /tmp/shots/*.png; do sips -s format jpeg -s formatOptions 70 -Z 1000 "$f" --out "../images/$(basename "$f" .png).jpg"; done
   ```
   `tools/gas-harness.js` stands in for the Google Sheet, so nothing real is touched.
3. Build the PDF (serve the repo root, with Chrome still running):
   ```sh
   python3 -m http.server 8767 &   # from the repo root
   cd docs/manual/tools && node build-pdf.mjs ../AS-Bookings-Manual-v1.0.X.pdf
   ```
