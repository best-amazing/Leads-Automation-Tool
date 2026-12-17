# Keeping the site sign-ins working

Some deal sources and estimate lookups read sites as a signed-in user. Each one keeps its sign-in in a file or `.env` variable on the server; none of these are committed to git. When a sign-in runs out, the run says so (in its log and in the daily summary) and carries on without that site.

Always sign in to the site yourself in your own browser, then copy the value as described. Paste the values only into the script or into `.env` on the server, never into chat, docs or commits.

| Site | Used for | Where it is kept | Lasts | Refresh with |
|---|---|---|---|---|
| Oxylabs | every page fetched through Oxylabs | `.env`: `OXYLABS_USERNAME`, `OXYLABS_PASSWORD` | until the plan ends | the Oxylabs dashboard |
| InvestorLift | deals source `investorlift` | `investorlift-session.json` | about 30 days | `npm run session:investorlift` |
| Propwire | Propwire Est in `deals:lookup` | `propwire-session.json` | as long as the sign-in stays active | `npm run session:propwire` |
| Creativelisting | deals source `creativelisting`, Tool 1 source | `.env`: `CL_REFRESH_TOKEN` (also `CL_COGNITO_CLIENT_ID`, `CL_COGNITO_USERNAME`) | 30 days after the last sign-in | see below |
| New Western | deals source (not built yet: needs a signed-in session to switch markets) | — | — | — |
| Facebook | never scraped; posts are pasted into the post parser | — | — | — |

## InvestorLift

1. Sign in at investorlift.com.
2. Open Developer Tools (F12), go to the Network tab and reload the page.
3. Click a request to `investorlift.com` and copy the whole value of the `cookie` request header.
4. Run `npm run session:investorlift` and paste it.

The run reports "InvestorLift refused the session" when it has expired. The source never presses "Get address" (that notifies the seller and is limited to 5 a day).

## Propwire

1. Sign in at propwire.com.
2. Open Developer Tools (F12) → Application → Cookies → `https://propwire.com`, click `propwire_session` and copy its Value. (Or: Network tab → reload → the first request → Request Headers → the whole `cookie` value. The XHR requests' headers, such as `x-xsrf-token` and `x-user-id`, are not enough.)
3. Run `npm run session:propwire` and paste it into the terminal.

The server loads a Propwire page with this cookie to get a fresh 2-hour API token on each run, so only the cookie has to stay valid. `deals:lookup` says "Propwire session expired" when it needs replacing.

## Creativelisting

1. Sign in at creativelisting.com.
2. Open Developer Tools (F12) → Application → Local Storage → `https://www.creativelisting.com`.
3. Copy into `.env`:
   - `CL_REFRESH_TOKEN`: the value of the key ending in `.refreshToken`
   - `CL_COGNITO_CLIENT_ID`: the segment after `CognitoIdentityServiceProvider.` in those keys
   - `CL_COGNITO_USERNAME`: the value of the key ending in `.LastAuthUser`

The source refreshes its short-lived token from `CL_REFRESH_TOKEN` on every run. The run says "Cognito refresh rejected" when the refresh token itself has expired.

## On the server

The server can't have files uploaded, so the sign-in files and the Google key travel as env values:

1. Refresh whichever sign-in expired (sections above).
2. Run `npm run env:server`. It writes `.env.server` (git-ignored): every value in `.env`, plus the Google key, `investorlift-session.json` and `propwire-session.json` as base64 (`GOOGLE_SERVICE_ACCOUNT_KEY_B64`, `INVESTORLIFT_SESSION_B64`, `PROPWIRE_SESSION_B64`).
3. Paste it into the host's environment settings and restart. At start-up the server writes those files back out if they are missing.

After a refresh, only the changed value needs pasting again (for example `PROPWIRE_SESSION_B64`).

## Not needing a sign-in

OfferMarket, Craigslist, Deal Depot, BiggerPockets Pocket Listings and Classifieds, Zillow, Redfin and Realtor.com are read without an account (through Oxylabs where the site blocks the server). BiggerPockets Pocket Listings show the street and seller contact only to signed-in members, so those rows go to manual lookup with the listing link.
