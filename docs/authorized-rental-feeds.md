# Authorized external rental feed setup

RentNear combines its existing real-time Firebase owner listings with an optional partner-supplied JSON feed. The external feed is imported server-side; browser code never receives a partner API token or Firebase Admin credential.

## Supported feed format

Set the partner endpoint to return either a JSON array or an object with a `listings`, `results`, or `data` array. Each row should include:

```json
{
  "sourceName": "Partner name",
  "sourceId": "unique-listing-id",
  "sourceUrl": "https://partner.example/listing/123",
  "title": "2 BHK apartment for rent",
  "city": "Hyderabad",
  "area": "Kondapur",
  "type": "Flat",
  "config": "2 BHK",
  "rent": 28000,
  "furnishing": "Semi-furnished",
  "status": "active",
  "sourceUpdatedAt": "2026-12-18T09:00:00Z",
  "images": ["https://partner.example/images/123.jpg"],
  "depositAmount": 0,
  "zeroDepositAccepted": true
}
```

Required fields: unique `sourceId`, HTTPS `sourceUrl`, `title`, and positive numeric monthly `rent`. City must be Hyderabad. Rows explicitly marked inactive are ignored; rows with source update timestamps older than 30 days are ignored. Records are keyed by a stable hash of source name + source ID, preventing duplicates across sync runs. The current snapshot replaces `externalListings`, so removed/expired partner rows disappear on the next successful sync.

Only set `zeroDepositAccepted: true` or `depositAmount: 0` when the source explicitly confirms it. Otherwise RentNear displays “Deposit not confirmed”. External records are never marked verified and do not expose owner phone numbers.

## GitHub Actions secrets

In GitHub → Settings → Secrets and variables → Actions, add:

- `RENTAL_FEED_URL`: HTTPS endpoint for a feed you own, are licensed to use, or have written permission to consume.
- `RENTAL_FEED_BEARER_TOKEN`: optional token for that feed.
- `FIREBASE_DATABASE_URL`: `https://it0108-default-rtdb.firebaseio.com`.
- `FIREBASE_SERVICE_ACCOUNT_JSON`: complete service-account JSON for the Firebase project. Use a dedicated least-privilege service identity where possible; never commit this JSON to Git.

The workflow runs every 30 minutes and can also be started manually. GitHub-hosted scheduled workflows may be delayed during busy periods. The first run without configured secrets safely skips external ingestion; Firebase owner listings continue to work.

## Enable the external read path

Deploy the updated database rules after reviewing them:

```bash
firebase deploy --only database
```

The rules allow public reads of `externalListings` but deny client writes. The GitHub Action writes using the server-side Firebase Admin SDK, which bypasses client database rules. Keep the service-account credential only in GitHub Actions secrets.

## Free-source strategy and platform rights

No official free public bulk rental-listings API was verified for 99acres, Magicbricks, NoBroker or Housing.com. Do not scrape their websites or reuse unofficial scraping endpoints unless the platform and data provider have granted the required rights. Start with owner/agency partners who can provide a JSON export or feed, and use any third-party API only after confirming its redistribution license, attribution rules, permitted caching, and commercial-use terms.

Potential Hyderabad partner onboarding targets include local property managers and agencies; a relationship or permission is required before importing their inventory. RentNear's feed adapter is provider-neutral and does not claim that any named portal is already connected.
