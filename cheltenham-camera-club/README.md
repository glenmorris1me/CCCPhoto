# Cheltenham Camera Club Website

A complete working Node.js/Express starter website for a members-only camera club.

## Features

- New member registration
- Member login/logout
- Annual dues flow for $40
- Stripe Checkout support for real payments
- Demo payment button for local testing
- Members-only gallery
- Photo upload and sharing
- Supports common image formats: JPEG, PNG, GIF, WebP, BMP, TIFF, HEIC/HEIF, SVG
- SQLite database
- Local uploaded-image storage

## Local setup

```bash
npm install
cp .env.example .env
npm run init-db
npm start
```

Open:

```text
http://localhost:3000
```

Default admin account after `npm run init-db`:

```text
email: admin@cheltenhamcameraclub.org
password: ChangeThisPassword123!
```

Change the admin password immediately before using this outside local testing.

## Stripe setup for $40 annual dues

1. Create a Stripe account.
2. Create a recurring yearly price for `$40/year`.
3. Put the Stripe price ID in `.env` as `STRIPE_PRICE_ID`.
4. Put your Stripe secret key in `.env` as `STRIPE_SECRET_KEY`.
5. Configure a webhook endpoint pointing to:

```text
https://your-domain.example/stripe-webhook
```

6. Add the webhook signing secret as `STRIPE_WEBHOOK_SECRET`.
7. Restart the app.

Without Stripe credentials, the app shows a demo payment button.

## Production notes

Before deployment:

- Set a long random `SESSION_SECRET`.
- Use HTTPS.
- Put uploaded files on durable storage such as S3, Backblaze B2, Cloudflare R2, or a persistent server volume.
- Put the SQLite database on persistent storage, or migrate to PostgreSQL.
- Add moderation rules if public member uploads require approval.
- Consider converting HEIC/TIFF uploads to web-friendly JPEG/WebP previews for universal browser display.

## Folder structure

```text
server.js
scripts/init-db.js
views/
public/css/styles.css
public/uploads/
data/
```
