# Deploy Samadhan

## Existing Samadhan deployment

Push the tested release to `main` in the existing repository. Use the existing Vercel project serving [samadhan02.vercel.app](https://samadhan02.vercel.app) and existing Render service [samadhan-api-zecj](https://samadhan-api-zecj.onrender.com/api/health/ready). Avoid creating new projects. Keep Vercel rooted at `client`, using its own lockfile, `npm ci --include=dev`, `npm run build`, output `dist` and `VITE_API_URL=https://samadhan-api-zecj.onrender.com/api`. Remove any project override that changes to the parent directory. The checked-in Git rule enables builds only for main.

On Render use the existing service, branch `main`, root `server`, build `npm ci`, start `npm start`, health check `/api/health/ready`, and `CLIENT_URL=https://samadhan02.vercel.app`. The service uses the Render origin as its share base when unset. Confirm the commit in `/api/health` after deployment. Run the smoke command below against both existing origins.

Back up the database before maintenance. `node scripts/mark-legacy-samples.mjs` in server counts old fixture reports. After checking the count, adding `--apply` marks only qualifying pre-launch records, without changing bookings, wallets or users. Never run demo seeds on this service. Keep the operator account under your control and rotate its password before launch. The built-in preview users cannot sign in to production.

## Application services

Use Node.js 26 and a MongoDB replica set or sharded cluster. The client is a static Vite build and the API runs Express. Both public origins must use HTTPS. The included Render blueprint is an API starting point. Set all private values through your hosting platform.

1. Copy the variable names from [server/.env.example](../server/.env.example). Set `NODE_ENV=production`, `MONGO_URI`, a randomly generated `JWT_SECRET` of at least 32 characters, `CLIENT_URL` and `PUBLIC_SHARE_BASE_URL`. Use the web origin first in the comma-separated client allowlist. The share base is the API origin without `/api`. Set `TRUST_PROXY_HOPS` to the exact trusted proxy count, zero for direct connections. Keep all workers on the same database and secret.
2. Use a fresh database for the first release. Before upgrading an existing database, back it up and rehearse startup on a copy. Check duplicate provider slots, user phones, old settings and unpaid historical bookings. Run `npm run verify:data` in `server` against the copy. Resolve any conflicting indexes or integrity errors separately. Startup does not drop old indexes or migrate money.
3. In `server`, use `npm ci` and `npm start`. The API checks the topology, builds model indexes and initializes missing settings. Direct traffic to `GET /api/health/ready`. Use `GET /api/health` for liveness and restart failed processes. Disable sample seeds and demo mode for real use.
4. Run `npm run seed:admin` once with an unused `ADMIN_EMAIL`, a ten-digit `ADMIN_PHONE` and a strong `ADMIN_PASSWORD` of at least 12 characters. Remove those variables from the runtime. Rerunning with the same active admin identity rotates the password and invalidates prior sessions.
5. In `client`, set only `VITE_API_URL=https://your-api-host/api`, then run `npm ci` and `npm run build`. Serve `dist` with a history fallback to `index.html`. Keep all integration credentials on the server. Review the volume and terms of the configured map tile service before scaling.
6. Run `node server/scripts/smoke.mjs <api-origin> <web-origin>` from the root. Inspect the admin dashboard, settings, categories and queues. Set real coverage and target values. Confirm mail and channel configuration in staging with controlled accounts before enabling real recipients.

## Integrations

Keep the two messaging switches off while configuring services. Existing simulated entries remain previews. Changing a switch does not replay them.

| Capability | Configuration and delivery rules |
| --- | --- |
| Chat, report, review and social writing assistance | Set `GEMINI_API_KEY`, `GEMINI_MODEL` and `AI_DAILY_LIMIT`. Requests share a daily UTC budget, default 100. Set `AI_CHAT_DAILY_LIMIT` to limit the chat share of this budget (default 60). Zero disables hosted calls for the corresponding budget. Sanitized report text can reach the model. Explain this in the deployment's privacy notice. Avoid putting personal information in reports. |
| Photos | Set all three `CLOUDINARY_*` values. Uploads are optional and associated with the uploading account. |
| Account and member mail | Use `RESEND_API_KEY` with a verified sender in `SMTP_FROM` on Render. HTTPS takes priority over SMTP. Alternatively configure SMTP on a host that allows it. Set `ENABLE_MEMBER_EMAIL=true` after ending demo mode. Leave `DISPATCH_OVERRIDE_TO` empty. Verification and reset codes are sent on request. Activity email requires a verified address and consent. Members can turn it off in Profile. |
| Department email | Add active, non-fallback department contacts with valid addresses, city aliases and categories in Admin → Dispatch → Authorities. Verify each inbox against the institution’s own directory. Set `ENABLE_LIVE_OUTREACH=true` only after checking the social mode and recipients. Local reports need the support target. General complaints require a reporter request and manual assignment to a GENERAL contact, independent of votes. Both require an acknowledged or in-progress status and no open flags. Demo reports remain previews. |
| Social | The same live switch and review criteria apply. Choose `REVIEW` for human publishing or `AUTO` for eligible template posts under Admin → Social. Fresh settings default to `AUTO` with live delivery disabled. General complaints require consent, the support target and manual approval. Regenerated AI drafts require manual publication. WhatsApp is manual sharing. |
| X, Facebook, Instagram | Configure `BUFFER_API_KEY` and the corresponding `BUFFER_CHANNEL_X`, `BUFFER_CHANNEL_FB`, `BUFFER_CHANNEL_IG`. Instagram also requires an approved `BUFFER_IMAGE_ASSET_ID`. Use `BUFFER_POST_MODE=shareNow` or `addToQueue`. Submission is tracked separately from publication. |
| Telegram | Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` for a channel the bot may post to. |
| Reddit | Configure the approved app's client ID, client secret, refresh token, user agent and destination subreddit using the five `REDDIT_*` variables. |
| Optional webhook | Set `N8N_WEBHOOK_URL` and `N8N_WEBHOOK_SECRET` for a controlled HTTPS workflow. Check that the workflow does not also send the same email or social posts. |

`DISPATCH_OVERRIDE_TO` redirects department email only. Social channels and webhooks are independent. To test SMTP delivery in isolation, leave the other integrations unconfigured and disable member email.

## Launch checklist

1. Keep outreach off. In Admin → Social use REVIEW. In Admin → Dispatch → Authorities disable example inboxes and enter only real, verified contacts. General contacts are assigned manually and take no city aliases.
2. Enrol consenting providers. Verify each service and area. Confirm campus access separately before approving BIT Mesra coverage. An empty directory is valid.
3. Configure a sender and any owned social accounts. End demo mode in Admin settings when ready for genuine reports. Check member email using your own verified address. Review the first new campaign before enabling automatic publication. Existing demo reports stay previews.
4. Review [Render free service limits](https://render.com/docs/free) and [outbound port restrictions](https://render.com/docs/outbound-connections). Sleeping workers can delay jobs. Use an always-on service or arrange a reliable external scheduler before promising timely deliveries.

## Operations

With `ENABLE_CRON=true`, keep at least one worker awake. To schedule externally instead, disable embedded cron, set a private `CRON_SECRET` and submit authenticated POST requests with the `X-Cron-Secret` header.

| API route | Frequency | Work |
| --- | --- | --- |
| `/api/internal/jobs/activity` | Each minute | Resume campaigns, expire unanswered requests, check queued publications and deliver member updates |
| `/api/internal/jobs/dispatch-sweep` | Every ten minutes | Recover stalled delivery work |
| `/api/internal/jobs/autoclose` | Hourly | Close resolved issues after the configured window |

Monitor failed jobs, late campaigns and unconfirmed deliveries. Retry only confirmed failures. For uncertain results, check the provider's log before any manual follow-up. Confirm remote removals directly when a takedown needs review. Keep database backups, restore tests, queue monitoring, privacy and moderation procedures in place. Load-test your own deployment before increasing traffic.
