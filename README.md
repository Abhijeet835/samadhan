# Samadhan

Samadhan is an independent, bilingual community platform for India. Residents can report and support civic issues, track responses, discover verified providers and book local services.

- **Civic reporting** is free. The reporter counts as the first supporter. Other members get one vote each. Nearby duplicate detection offers to join an existing report.
- **Public outreach** requires a support target, moderator acknowledgement and no open flags. The team can review drafts and check delivery status. Only confirmed publications appear on public reports.
- **Local services** have no platform fee. Customers agree to a provider's displayed rate, request an available slot and pay the provider directly after service. The app collects no deposit. Previous wallet records remain available through the read-only API.
- **AI assistance** suggests edits, prepares a review brief and drafts bilingual social posts. People decide what to publish. Without a model key, local rules and templates keep the main flows working.

## Start a disposable preview

Use Node.js 26 and npm. Run these commands from the repository root in two PowerShell terminals. The first run needs network access for packages and the MongoDB test binary.

```powershell
Set-Location server
npm ci
npm run preview:local
```

```powershell
Set-Location client
npm ci
$env:VITE_API_URL = 'http://127.0.0.1:5000/api'
npm run dev -- --host 127.0.0.1 --strictPort
```

Open [the app](http://127.0.0.1:5173). The temporary replica set starts with 14 reports, 55 providers and six example departments. Restarting the preview resets it. The preview ignores project credentials, disables external messaging, uploads, hosted AI and scheduled jobs, and runs an integrity check at startup. The browser can still load map tiles.

| Preview role | Email |
| --- | --- |
| Resident | `consumer@samadhan.local` |
| Neighbours | `demo.neighbour1@samadhan.local`, `demo.neighbour2@samadhan.local` |
| Provider | `provider@samadhan.local` |
| Moderator | `demo.admin@samadhan.local` |

All temporary accounts use `Demo@12345`. Only use these accounts with the disposable preview.

## Verify changes

- In `server`, run `npm run verify`. Tests use temporary databases. The startup check exercises the production entry point, indexes, readiness, administrator creation, credential rotation and login.
- In `client`, run `npm test`, `npm run i18n:audit`, `npm run lint:a11y`, `npm run build`, then `npm run check-sw`.
- In `client`, run `npm run test:browser`. The six browser tests launch their own app and database on ports 5182 and 5102. Windows uses Edge. On Linux install Chromium with `npx playwright install --with-deps chromium`.
- With both preview terminals running, run `node server/scripts/smoke.mjs http://127.0.0.1:5000 http://127.0.0.1:5173` from the repository root.

See the [manual walkthrough](docs/DEMO.md), [API reference](docs/API.md) and [deployment guide](docs/DEPLOYMENT.md). Hosting, map tiles, photo storage, email, model calls and social accounts have their own quotas and potential charges.
