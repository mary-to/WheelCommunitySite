# Google Sheets Sync — Setup

One-time setup (~15 minutes) to enable publishing posts from `post-generator.html`
to a Google Sheet, served by `setups.html` and `post.html`.

## 1. Create a Google Cloud service account

1. Go to https://console.cloud.google.com/ and create a new project (or reuse one).
2. Enable the **Google Sheets API** for the project (APIs & Services > Library).
3. Go to APIs & Services > Credentials > Create Credentials > Service Account.
4. Open the new service account > Keys > Add Key > Create new key > JSON.
   Download the JSON file — it contains `client_email` and `private_key`.

## 2. Create the Google Sheet

1. Create a new Google Sheet.
2. Rename the first tab to `Posts`. In row 1, add these headers (one per column, A–H):
   ```
   id  type  date  headline  marketContext  closingNote  createdAt  updatedAt
   ```
3. Add a second tab named `Setups`. In row 1, add these headers (A–R):
   ```
   id  postId  postDate  kind  ticker  price  optionType  strike  strike2  expiration  contracts  premium  premiumPct  ivRank  currentValue  action  isPick  note
   ```
4. Add a third tab named `ClosedTrades`. In row 1, add these headers (A–K):
   ```
   id  postId  postDate  ticker  optionType  contracts  strike  premiumCollected  closedPrice  pnl  outcome
   ```
5. Click **Share**, and share the sheet with the service account's `client_email`
   (from the downloaded JSON) as **Editor**.
6. Copy the Sheet ID from the URL: `https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit`.

## 3. Configure Vercel environment variables

In the Vercel project settings (Settings > Environment Variables), add:

| Name | Value |
|---|---|
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | `client_email` from the JSON key |
| `GOOGLE_PRIVATE_KEY` | `private_key` from the JSON key (keep the `\n` line breaks) |
| `SHEET_ID` | the Sheet ID from step 2.6 |
| `PUBLISH_KEY` | any password-like string you choose |

## 4. Enable publishing in `post-generator.html`

Open `post-generator.html` > Settings > paste the same value you used for
`PUBLISH_KEY` into the "Publish Key" field. It's saved in your browser's
`localStorage` and sent as the `X-Publish-Key` header on Publish/Update/Delete
requests.

That's it — posts published from `post-generator.html` will now appear on
`setups.html` and render at `post.html?id=...`.
