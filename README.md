# Dogleg

Interactive golf course maps. This is a static site with no build step: open `index.html` through any web server, for example `python3 -m http.server`.

GitHub Pages publishes the root of `main`, so everything merged to `main` goes live.

- `courses/<id>.json`: one file per course, with its holes, yardages and photo bounds, and its tees with their length, rating and place on every hole. This is the file to edit.
- `states/<state>.json`: the short list the page opens with. `node tools/build.mjs` makes it from `courses/`, and the site checks fail if it is out of date.
- `geo/`, `topo/`: course shapes and contour data
- `img/`, `scene/`: aerial photos (NAIP, August to October 2023, 60 cm) and data for the rendered view
- `topo/<id>-sample.json`, `scene/<id>-sample.png`: the terrain around the course's three `sample` holes, for people without Pro. `tools/build.mjs` makes these too. The app uses them once the `pro` switch is on.
- `brand/`: the Dogleg logo, icons and link preview picture. The colors are at the top of the styles in `index.html`: emerald `#00573f`, orange `#de7348` ink `#06231a` and dusty blue `#3c5697`, then sand `#f0b83c` for cautions, favorites and the matching club, stake red `#d42f43` for trouble, sky `#bfcdf2` for the other clubs, and putting green `#3fbf7f`. The font is Archivo, wide and heavy for headings and distances.
- `render.js`: draws a hole; `tilt.js`: the tilted 3D view, which lays that drawing over the raised ground and stands the trees up
- `account.js`: sign-in and accounts, through [Clerk](https://clerk.com)
- `limits.js`: what guests, free accounts and Pro get, and the switches that turn it on
- `tiers.js`, `tiers.css`: the locks, limit windows, sign-up notes, the Pro window and the Account page
- `cloud.js`: the app's side of the server, used only on Cloudflare
- `server/`: the server, and how it gets to Cloudflare
- `sync.js`: keeps clubs, plans, settings and favorites in the player's account
- `sw.js`, `offline.js`, `manifest.webmanifest`: saving a course on the device, so that it opens without a signal. Only people who save a course get `sw.js`
- `rounds.js`, `shots.js`, `handicap.js`, `roundsync.js`, `rounds.css`: My rounds, the scorecards of rounds played and their shots on the map, kept in the browser's own database and, where the site has a server, in the account of whoever is signed in. A round can be hole by hole or just a total, also on a course that is not here. They load when the window is first opened
- `live.js`: a round while it is being played. The plan of the hole stays on the map and can be changed, and once a shot is marked or Distance is pressed it starts from there. That copy is only for the round: the saved plan stays as it is. The location is read only when a button is pressed, or all the time when shots are found automatically. A practice round has every planning feature. In a round by the Rules of Golf, slopes, heights, the rendered view and club suggestions are off (Rule 4.3a)
- `detect.js`: finds the shots of a round from where the player stopped. A plain function without a map or a clock, so a saved track (Save track on the scorecard of a round being played) can be run through it again with `golfLive.feed`
- `stats.js`: the averages over all rounds and how far each club goes, for Pro. Shots that were found automatically only count once the player has said they are right
- `vendor/maplibre-gl-4.7.1/`: the map library, unchanged from npm, so the map does not depend on another site to start

## Accounts

Sign-in is optional, and the map works the same without it. The account row at the bottom of the course list appears once `CLERK_KEY` in `account.js` holds a Clerk publishable key.

1. Create an application at [dashboard.clerk.com](https://dashboard.clerk.com) and turn on email and Google.
2. Copy the **publishable key** (`pk_test_…`) from [API keys](https://dashboard.clerk.com/~/api-keys) into `CLERK_KEY`. This key is meant to be public. The secret key (`sk_…`) must never go in this repository, and the site checks fail if one does.
3. Look up, ban or delete people under **Users** in the dashboard.

A `pk_test_` key works on the github.io address, but it is for testing: it allows 100 users and shows a "Development mode" label. A real launch needs a `pk_live_` key, which Clerk only issues for [a domain you own](https://clerk.com/docs/guides/development/deployment/production), with its DNS records and your own Google sign-in credentials set up. Accounts made with the test key don't carry over by themselves.

Clubs, saved plans, layer settings and favorites are always kept in the browser. Changes to a plan that aren't saved yet are kept there too, as `drafts`, and stay on that device. For someone signed in, `sync.js` also keeps them in their Clerk account (as `unsafeMetadata`), so they follow them to other devices.

Clerk holds 8 KB per person: about 60 saved plans if every note uses all 80 characters, and more with shorter notes. When an account is full the player is told, and the rest stays in the browser. To outgrow that, give `sync.js` a different `store` (`read` and `patch`) backed by a database, and copy the items across.

## Free, account and Pro

Everything about limits is **off**, so every visitor gets everything. The switches are in `limits.js`:

| Switch | Turns on | When |
| --- | --- | --- |
| `limits` | 3 saved plans for a guest, 18 for a free account | Real accounts |
| `prompts` | Small notes that suggest an account: after a first plan or a favorite, and on coming back | Real accounts |
| `data` | The Account page, and a question about what to keep after signing out | Real accounts |
| `rounds` | My rounds: 1 round for a guest, 5 for a free account. On in staging while it is being built | Once it has been tried on a course |
| `estimate` | A handicap worked out from the rounds, always called an estimate. On in staging only, not in trial runs | Once a lawyer has said that it may be public |
| `auto` | Finding shots automatically while playing, for Pro. On in staging only, not in trial runs | Once it has been right often enough on real courses |
| `pro` | Terrain and saved clubs for Pro only (everyone sees the club arcs, at usual distances), and one course at a time for everyone else | Paid launch |

To try them, open the site with `?try=guest`, `?try=free` or `?try=pro`. A trial run uses pretend data and a pretend account that stay in the tab. It stops working once `pro` is on.

Without Pro, shots show their distance and no club. Clubs someone saved earlier are kept, and come back with Pro.

These checks run in the browser, so they steer people but don't protect anything. The server has to check account limits and Pro files too. To give someone Pro by hand, set `{"pro": true}` in their **public** metadata in the Clerk dashboard.

## Free and paid files

This is ready for a paid tier, but nothing is locked: everything here is public.

| File | Holds | Will be |
| --- | --- | --- |
| `courses/`, `states/`, `geo/` | Holes and shapes from OpenStreetMap, tees from OpenGolfAPI | Free, as their license requires |
| `scene/<id>.json` | Water, paths, buildings and trees, partly from OpenStreetMap | Free |
| `img/` | Aerial photos | Free |
| `*-sample` files | Terrain around the sample holes, and only the broad shape of the land elsewhere | Free |
| `topo/<id>.json`, `scene/<id>.png` | Contours and heights, from government lidar only | Pro |

The site checks fail if anything else gets into the Pro files. The contours are cut off along an outline based on the course's OpenStreetMap shape. Ask the lawyer about that before charging.

## Cloudflare

GitHub Pages serves the public site and has no server. The same app also runs on Cloudflare, with the server in `server/`:

| Copy | Address starts with | Gets a new version | Switches |
| --- | --- | --- | --- |
| Staging | `dogleg-staging` | By itself, after every merge | All on, with a pretend payment until it has a Stripe test key, and an End Pro button on the Account page |
| Production | `dogleg` | By hand, until a domain points at it | Those in `limits.js` |

- `index.js` checks who is signed in, hands out the map files, keeps saved items in a database and enforces the limits. Payments wait for the Stripe keys: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE` (yearly) and `STRIPE_PRICE_MONTH`, all saved as secrets of the Worker, because a deployment clears plain variables. Staging refuses a live key. Stripe Tax has to be on, or the payment page doesn't open. The webhook is `/api/stripe-webhook`, with the events `customer.subscription.created`, `.updated`, `.deleted` and `charge.refunded`: a full refund of the latest payment ends the subscription and Pro. Stripe sends players back to `/?pro=welcome` or `/?pro=cancelled`, and `cloud.js` then opens the hole they left.
- `office.js` and `office.html` are the private dashboard: money, players, gifts of Pro and deadlines. It is a Worker of its own (`dogleg-staging-office`) with the same database, and it refuses everyone until **Cloudflare Access** is switched on for it, under Workers & Pages > the Worker > Access. Its optional secrets are `STRIPE_READ_KEY`, a Stripe key that can only read subscriptions, customers, invoices, balance transactions and disputes, and `CLERK_SECRET_KEY`, to find players by email. Refunds are made in Stripe. Keep deadlines and customer data out of this repository.
- `deploy.mjs` makes the database and storage the first time, uploads the map files that changed, publishes, and checks what a visitor gets. If that fails it goes back to the version before.
- `migrations/` holds the database tables. Only ever add to them, because an older version of the app may run against them.

The one secret deploying needs is `CLOUDFLARE_API_TOKEN`, under Settings > Secrets and variables > Actions. Make it from Cloudflare's **Edit Cloudflare Workers** template plus **D1: Edit**. Without it, nothing is deployed.

To publish production or go back a version, use **Actions > Cloudflare > Run workflow**.

A player's first visit to a copy with a server brings over what Clerk held for them. Staging and production keep separate databases.

```
npm ci --prefix server
node server/test.mjs      # the server alone
node server/office-test.mjs        # the dashboard. With "show" after it, it stays open with made-up players
node server/browser.mjs   # the app and the server in Chrome
```

## Making a change

`washelli-test-course` is a made-up course in a Seattle cemetery, for trying scoring and GPS on foot. Its holes are invented; the ground, trees and paths are real.

After changing anything in `courses/`, `topo/` or `scene/`, run `node tools/build.mjs` and commit what it writes.

Put each change on its own branch and open a pull request into `main` with auto-merge on. It merges once the **Site checks** job passes. To run the same checks locally (Node 22 or later, and Chrome):

```
node .github/checks/files.mjs
npm ci --prefix .github/checks
node .github/checks/browser.mjs   # set CHROME_PATH if Chrome isn't at /usr/bin/google-chrome
node .github/checks/browser.mjs tilted   # just one part: desktop, phone, account, tiers, safety, ease or tilted
```

## Data credits

Imagery: USGS / USDA NAIP. Elevation: USGS 3DEP lidar, and Puget Sound Lidar Consortium lidar through NOAA for a few courses the USGS data misses. Course data: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), Overture Maps Foundation. Tee names, lengths and ratings: [OpenGolfAPI](https://opengolfapi.org/attribution) (ODbL 1.0). Keep these credits visible on the map.
