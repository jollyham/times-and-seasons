# Times and Seasons

Track renewals and deadlines (passport, license, registration, insurance, and so on) with reminders that start early enough to act.

An installable web app for iPhone, hosted on GitHub Pages. There's no build step: just `index.html`, `styles.css`, and `app.js`.

## How it works

- Each item has a **due date**, a **repeat** interval, and a **remind me** lead time (for example, a passport: every 10 years, remind 9 months ahead).
- Statuses: **Overdue** (past due), **Act now** (inside the reminder window), **Soon** (the window opens within 60 days), **All set**.
- **Mark as renewed** logs the completion (with an optional cost) and moves the due date to the next cycle.
- **Sync:** items are stored as `items.json` in a separate private repo (`times-and-seasons-data`) through the GitHub API, so every connected device sees the same list. If two devices edit at once, the edits are merged item by item and the most recent change wins.

## Setup

1. **Hosting:** in this repo, go to Settings → Pages → Deploy from a branch → `main` / root.
2. **Data repo:** create a **private** repo named `times-and-seasons-data`. It can start empty.
3. **Token:** GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token.
   - Repository access: *Only select repositories* → `times-and-seasons-data`
   - Permissions → Repository → **Contents: Read and write**
4. **iPhone:** open the Pages URL in Safari → Share → **Add to Home Screen**. Open the app from the Home Screen, then go to Settings → enter your username, `times-and-seasons-data`, and the token → Connect.

The token is saved only in the app's storage on that device. To revoke access, delete the token on GitHub.

## Roadmap

- [x] Items, statuses, renew and roll forward, history, starter list
- [x] GitHub sync across devices
- [x] Push notifications (daily GitHub Action in the data repo + Web Push)
- [x] Scan a passport (MRZ) or driver's license (PDF417 barcode) to fill in the date

## Scanning

Tap **+** → **Scan passport** or **Scan license**, or use **Scan the new passport / license** in *Mark as renewed*. Scanning runs entirely on the phone, and photos are never saved or uploaded.

- **Passport:** reads the two machine-readable `<<<` lines with [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache-2.0). The expiry is accepted only if its ICAO check digit passes. The document number is filled in only if its own check digit passes.
- **Driver's license:** decodes the PDF417 barcode on the back with [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (MIT) and parses the AAMVA fields: expiry, number, issuing state, and the renewal interval from the issue date.

The libraries are stored in `vendor/` with their licenses. They load only the first time you scan, which is about 7 MB.

