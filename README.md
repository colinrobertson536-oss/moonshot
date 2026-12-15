# Moonshot

Compare multi-sport parlays, examine the same ticket across books and keep a paper record on your own device. Load provider odds, join a private room or import your own data. It never places bets.

## [Download the latest release](https://github.com/colinrobertson536-oss/moonshot/releases/latest)

| Platform | Download |
|---|---|
| Windows 10 or 11 · 64-bit | [Windows ZIP](https://github.com/colinrobertson536-oss/moonshot/releases/latest/download/Moonshot-Windows-x64.zip) |
| Apple silicon Mac · macOS 13 or later | [Mac ZIP for M-series chips](https://github.com/colinrobertson536-oss/moonshot/releases/latest/download/Moonshot-macOS-arm64.zip) |
| Intel Mac · macOS 13 or later | [Mac ZIP for Intel](https://github.com/colinrobertson536-oss/moonshot/releases/latest/download/Moonshot-macOS-x64.zip) |
| Standalone browser version | [Moonshot.html](https://github.com/colinrobertson536-oss/moonshot/releases/latest/download/Moonshot.html) |

On Windows, extract the full folder and launch **Moonshot.exe**. On Mac, check **About This Mac** for your chip, unzip the matching archive and move **Moonshot** into Applications. The Windows build is unsigned. Mac builds from Actions use local ad-hoc signatures without Apple notarization. The OS may warn or prevent launch. You can open the standalone HTML file instead. Checksums are in the release.

## Save leagues and load odds on startup

On Windows or Mac, open **Odds source**, enter your key, leave **Remember key securely on this computer** enabled and choose **Load leagues**. Select your leagues and region once per device. Choose **Get odds** to update the current board. Earlier releases did not store the league list.

League and region changes are saved as you make them. **Select favorites** selects college basketball, UFC / MMA, NFL and college football. On each launch, **Load fresh odds when Moonshot opens** checks the provider's active leagues and requests current pregame prices once for each active selection. Inactive leagues stay saved. The four favorites use up to four credits per launch with United States selected. Additional US books can double this. Switch off automatic loading in **Odds source** for manual requests.

Without a saved key or any selected leagues, startup makes no odds requests. If loading fails, the app keeps your choices and offers **Try again**. Stopping a load cancels queued requests. Requests already sent may still use credits. Only league IDs, region and the startup switch go into local odds preferences. Live prices and room invites are never restored from these settings. The standalone HTML remembers league choices where browser storage is available and requires a key each session.

## Invite your group

Use Moonshot 1.2.1 or later. Only the host needs a [The Odds API key](https://the-odds-api.com/). The [hosted room service](https://moonshot-rooms-536.elephantfoot123.chatgpt.site) keeps working with the host computer off.

1. Open **Odds source**. Enter the provider key, choose a region, and select **Load leagues**. Desktop builds can remember the key using [Electron secure storage](https://www.electronjs.org/docs/latest/api/safe-storage) on Windows and Mac. Use **Clear key** to remove the local copy.
2. **Select favorites** picks active college basketball, UFC / MMA, NFL and college football competitions. Adjust the selection to 1–8 leagues for a hosted room and select **Get odds**. The provider’s [MMA market](https://the-odds-api.com/sports/mma-ufc-odds.html) may include other promotions.
3. In **Group room**, select **Create hosted room**. Copy the MS2 invite and save the ADM management code separately before closing. Share only the invite, privately. Anyone with the invite can access the shared board and request an update.
4. Guests open **Group room**, paste the code and select **Join room**. **Refresh** requests new pregame prices. The first request can use credits. The room shares a five-minute cache and caps usage at 100 credits over seven days per room. Maximum cost per fresh request equals the number of leagues times the number of regions. Failed attempts also reserve that maximum. Separate rooms and direct API calls each use their own allowance against your provider plan.
5. **Leave room** disconnects your device. **Revoke a room** uses both codes to close it for everyone and delete the stored credential. Clearing a local key does not revoke hosted access.

**Host directly from this device** is the original peer-to-peer option for up to eight guests. Direct hosting requires an open host app and the host controls updates. Direct rooms expire after 30 minutes without fresh data. [PeerJS](https://peerjs.com/) and WebRTC may expose network addresses to peers and signaling services.

### Privacy and connectivity

Creating a hosted room explicitly sends the key over HTTPS to Moonshot’s service. It encrypts the provider key with AES-GCM using a server secret and the private invite, then uses the decrypted key for provider requests. It stores a shared, normalized pregame board and usage counters. Access ends after seven days. Expired records are removed on attempted access or swept as later requests reach the service following that UTC day. Revoke for immediate deletion. Protect invite and management codes as secrets. If both codes are lost, rotate the provider key to prevent further provider use.

Rooms share all loaded markets, even those outside personal filters. Screenshots, draft selections, paper tickets, personal stakes and settings stay on your device. Only share within the usage rights of your subscription. See [provider terms](https://the-odds-api.com/terms-and-conditions.html). This is an analysis tool and has no public feed of provider data.

## Try a comparison

- **Builder** puts college basketball, UFC / MMA, NFL and college football first. Each pick shows its best price and the potential profit on a single at your stake. **View prices** compares books. A favorite has the highest market estimate and can still lose. At +150 a $30 win earns $45 profit. At −150 it earns $20. Winning tickets also return the stake.
- Pick up to twelve events. The builder finds the best full ticket available at a single eligible book. Use **Refresh** to reprice the same picks on the current board. Missing matchups require review.
- **Slip reader** reads PNG, JPEG and WebP screenshots locally with Tesseract. Check the names, signs, full leg count and posted total before confirming. A posted total takes precedence over multiplied prices. Unmatched, incomplete or related picks cannot establish a joint win probability. Mark same-game and related picks explicitly.
- **Picks & hedges** compares a nightly single, a 75%+ screen and an illustrative 9–11× gross return over the next 24 hours. The 75% screen requires positive modeled value and support at the same price from at least two other books. No result is normal. The 10× search considers up to ten games per book and two to four legs. It can show negative expected value. A 10× gross payout breaks even at 10% before other costs.
- **Two-bet calculator** shows net outcomes after both stakes. If a $30 ticket loses, a second $30 bet needs +100 or better to cover it when it wins. An unrelated second bet can also lose, for a $60 total loss. An opposite pick on one parlay leg only covers failure of that leg.
- **Optimizer** ranks tickets by highest return at your chosen stake. Use the 1%–99% minimum estimated hit chance slider or a quick preset. It starts at 50%. Choose singles, parlays or both, then set the leg limit. You can switch to **Best chance** or **Best value** without changing eligibility. **Show more tickets** reveals additional results, up to 1,000 per ranking. Every row is a separate alternative using the full selected stake.
- **Tracker** shows win and loss counts, net, and final scores. Choose **Track ticket** in Builder or Optimizer. Tickets stay on this device and can be exported as JSON.
- **Weekend** uses upcoming games from Friday through Sunday in local time. Select days and choose **Generate 10** or **Shuffle**. A parlay combines two or three different games on one day at a common book. A shortage means too few eligible combinations, so the tab can show fewer than ten. Only **Track on paper** saves a pick. A board imported here stays separate from Builder. A timestamped odds board needs an ISO `timestamp` with time zone and a `data` array of pregame markets. Boards expire after 24 hours.
- **Strategies → Today** shows the four daily paper tickets and flags games shared across tickets. **Performance** compares 7, 30, 90 or 365 days by ticket save time. **History** lets you filter by strategy and status. Dates that have yet to settle do not count toward matched returns.
- **Morning results** on desktop are summarized in `strategy-brief.json` in Moonshot’s local profile. The app writes up to 365 local enrollment dates, strategy names, status and net cents, plus the paper stake and snapshot time. Use the timestamp to judge freshness. The snapshot updates while the app runs and cannot settle games by itself. The `--strategies` launch option (or `#strategies` in the standalone file) opens Strategies and skips automatic odds loads for that launch.
- **Strategy selection** compares low, medium and high loss risk. Low takes the highest estimated win probability at or above 50%. Medium uses 25% to under 50% and high uses 5% to under 25%. Each tier maximizes estimated win probability within its range. Ties favor higher expected value. The comparison uses the same first 24 eligible pregame events for all three tiers and a separate single favorite. Four $30 paper tickets put $120 at risk on an eligible date, or $40 per person. Only new dates get a single. The matched comparison uses dates where both the favorite and the low-risk parlay settled.
- **Independent strategy picks** use every book in the incoming live odds feed. Personal book filters, drafts, Tracker tickets, Weekend files and Builder imports have no role in choosing or excluding games. Each strategy ranks the same opportunities by its own rule, so the same team may appear on several tickets. Only Strategies history controls enrollment and performance.
- **Import strategy odds** loads an optional local JSON board into Strategies alone. Supply an ISO 8601 `timestamp` with time zone, an optional HTTPS `source` and `data` containing The Odds API v4 pregame events with two-sided head-to-head odds. Check the source and timestamp before importing. With automatic tracking on, an eligible file saves today's comparison immediately.
- **Track daily automatically** is off by default. With Moonshot open, it checks at launch, local midnight, every 15 minutes, when the window becomes visible, and when a board arrives. It uses odds already in the app, up to six hours old for live feeds and 24 hours for strategy imports. It never requests a paid refresh. Normal odds-loading preferences still apply. With the switch off, use **Preview today** to review a set manually.
- Only dates with all three tiers available count. Reopening or refreshing leaves enrolled prices fixed. Missing dates stay empty, with reasons recorded after opt-in. ROI divides profit on settled tickets by their stakes. Open exposure is reported separately. Results depend on actual final scores.
- On desktop, the earlier expected-value comparison is backed up as `Moonshot-retired-comparison-*.json` in Downloads. The app verifies the exact contents before clearing its old storage key. The archive includes every original ticket, price, date and result and is excluded from grading. Keep it separate from Tracker and the current three tiers.
- **New paper stakes** have a $30 minimum across the app. The split is $10 each at $30. Any extra cents are allocated so the three shares add up. Historical stakes stay as saved.
- **Replacing a batch** uses a `moonshot-weekend-v1` JSON object with `previous` and `replacements` arrays of ten tickets each and a timestamped `board`. Tracker verifies the originals and reprices the new parlays before showing a preview. Export and verify your backup before confirming. Undo restores the ten originals while the new batch remains unmodified and ungraded. The ten archived tickets and their results remain in your full export.
- **Tracker → Import JSON** previews a Moonshot Tracker export before saving anything. It adds missing paper tickets, skips duplicates and preserves existing results. Imported settled results stay manual until you resume automatic checks. Invalid files are rejected as a whole. Use **Odds source** for price snapshots.
- Launch the desktop app with `--tracker` to open Tracker without the usual live odds refresh. For the standalone HTML file, append `#tracker` to its address. This leaves your saved leagues and normal startup preference unchanged.

## Free Money · Paper simulation

This tab compares hypothetical single moneyline favorites from the board already loaded on this device. It requires at least three complete quotes per game, skips started events and caps the simulated total return at $20,000. Filter by sport, local date or the next 24 hours and choose a minimum estimated win chance from 75% to 95%. Each card shows the selected price, the full stake lost on a miss, the profit if it wins and the estimated average net. A high chance of winning can still produce an average loss.

**Implied** shows the break-even probability at the displayed price. The win estimate averages all complete books after removing each book’s margin. The loss estimate is its complement under the no-void assumption. The range shows differences between books. The **Positive modeled value only** filter requires positive average net and at least two other books that each put the win chance at 75% or higher and above break-even. Prices can move and books can share information.

Use **Track on paper** to save one simulated pick with its original estimate and odds in Tracker. Opening this tab makes no additional odds requests. No account connection or payment is involved.

## Checking results

**Auto-check results** starts on. Moonshot looks for final scores at startup and every 15 minutes while open for recently started games. It catches up after you reopen it. After the first day, checks slow to every six hours. After a week, use **Check now** for another attempt. Disable the switch to check manually. For tickets saved before 1.4, choose **Set dates** once where offered and verify each game’s Eastern date. Earlier releases saved the pick text without the game time.

The app requests [ESPN scoreboards](https://www.espn.com/) by league and day. Picks, stakes and odds credentials stay on your device during checks. No odds credits are used, including for room guests. Covered competitions are NFL, college football, men’s and women’s college basketball, UFC, NBA, WNBA, NHL and MLB. Coverage depends on the feed. The standalone HTML may be blocked from fetching scores by the browser or provider. Use the Windows or Mac download if that happens.

A loss on one verified leg settles the ticket as lost. Every leg needs a verified win for the ticket to win. The tracker checks the league, both names, timing and final winner. It leaves unresolved picks for review when matches are ambiguous, tied, unsupported or missing. Use **View selections** to check individual results, and the ticket menu to correct results or mark a void. Manual changes stay in place until **Resume auto-check**. Settled net adds gross returns from wins and subtracts stakes on wins and losses. Open and void tickets are excluded. These are paper results and can differ from sportsbook rules, including voided legs, postponed games and later corrections.

### See the upcoming UFC card

In **Builder**, open **UFC / MMA** or **UFC Dallas · Jan 16**. You can also use **View UFC Dallas** from **Optimizer**. The [January 16, 2027 UFC lineup](https://www.ufc.com/event/ufc-fight-night-january-16-2027) is shown separately from other MMA markets. Search for **UFC Dallas** or either fighter on the All sports or MMA board. The listing was checked on December 13, 2026 and can change.

The card counts only matched, eligible two-way quotes. **Awaiting odds** means no usable line for that fight is on the board. A direct feed can also flag an incomplete, old or unsupported market. **Book filtered out** means a price exists outside the current book selection. Use **Refresh** to check for new lines using your usual API allowance. Viewing the lineup itself uses no credits. Only priced fights can be selected or ranked.

### Mix sports and dates

**Same day only** in Optimizer or Builder keeps each parlay on one local calendar date using scheduled start times. Leave **All upcoming dates** selected to compare tickets across different days. Select **Today · local time** for the rest of today, or **Choose dates** for a custom range. The date under each sportsbook identifies the day of that ticket. The date filter does not change the provider request.

In Builder the first pick sets the date. Remove all picks to start on another day, or turn off **Same day only**. Turning it on for an existing multi-date ticket preserves the picks and suspends the quote until the dates match. The switch is shared between Builder and Optimizer during the session.

1. Load the leagues you want from **Odds source** or your room. Then open **Optimizer** and choose sports. **Include every selected sport** requires at least one pick from each on the same ticket at one book. Uncheck it to pool those leagues. The other app tabs keep the full board.
2. Pick all upcoming events, a rolling 24 hours or seven days, or an inclusive date range in your local time. **All imported dates** can also show past events in a saved file. Future games need posted moneylines. Refresh to see changes.
3. Load MMA and college basketball. **UFC Dallas + college hoops** matches listed fighter pairs on that card’s Dallas date with any upcoming college basketball game. Select **Jan 16 · Dallas time** to limit both sports to the same date. Check for substitutions or name changes.
4. **Closest to $15,000** sorts by distance above or below that total. A result can fall far short. Moving from $30 to a $15,000 gross return takes 500× odds and breaks even at 0.2%. The true likelihood is unknown. Only this ranking offers an optional 0.1% cutoff. Switching rankings restores your regular chance setting.

The maximum suggested return is **$20,000 including the stake**. The optimizer screens the best complete quote for each ticket across selected books. If it exceeds the cap, that ticket drops out. The builder and slip reader show full amounts and flag tickets above the cap so you can adjust the stake. The two-bet calculator shows actual combined amounts. Large slates may use approximate rankings and miss qualifying tickets.

## Data sources

- For upcoming odds, open **Odds source**, paste your personal [The Odds API key](https://the-odds-api.com/) and select a region. **Load leagues** lists active leagues with head-to-head markets. Pick up to 20 and choose **Get odds**. Check the estimated credit use before each manual refresh. A refresh replaces the slate. Coverage varies by sport and bookmaker. MMA can include promotions beyond the UFC.
- Direct requests use an API key header. The HTML version keeps the key in memory. Browsers can block direct API calls from a local file. Use the desktop app or import. No credentials are bundled.
- **Import JSON** reads an array from the [v4 odds endpoint](https://the-odds-api.com/liveapi/guides/v4/) or a historical response containing `data`. Use complete `h2h` markets with decimal or American prices and ISO or Unix start times. Imports can include completed events. Live requests filter out started events and prices explicitly updated more than six hours ago.
- **Tracker → Backtest** takes one top-ranked ticket per qualifying slate using the last applied stake, minimum estimated chance, ticket type and leg limit across all available sports and books. Pick a ranking and supply a JSON object containing a `slates` array. Each slate needs pregame `odds` and a `winners` mapping from unique event IDs to exact outcome names. Use different events across slates. No pushes or partial voids. Limits per file are 12 MB, 100 slates, 100 events per slate, 1,000 events and 10,000 bookmaker records in total.

## What the numbers mean

The optimizer multiplies decimal prices for one winner per distinct event, using one sportsbook for the whole ticket. It does not confirm parlay eligibility, boosted prices, rounding, void rules or maximum payouts at a sportsbook. Avoid feeding overlapping or correlated outcomes to the model. Same-game combinations, props, spreads, totals and futures are outside this version.

For each complete market, normalize inverse prices to sum to one. Average these probabilities across available books, sometimes just one, and multiply across legs assuming independence. Filtering books affects the eligible returns while retaining all books for estimates. An estimate can be wrong even when many books agree.

- **Return** is the stake times the combined decimal price.
- **Break-even chance** is the stake divided by the return. Small probabilities below 0.01% are shown as approximate frequencies. M means million and B means billion.
- **Average net** is estimated probability times gross return minus stake. The best result may still be negative.

Small searches enumerate every qualifying ticket. Large searches keep a bounded set of promising combinations at each leg count and may miss the highest return. The app marks approximate rankings. The probability filter always applies. All probabilities are market estimates. No ticket guarantees a profit.

## Build from source

Use Node.js 24 and npm. From a checkout, run

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run package -- win32-x64
npm run package -- darwin-arm64
npm run package -- darwin-x64
```

The standalone file is `dist/Moonshot.html`. Packages land in `releases/`. Packaging downloads the pinned Electron distribution and verifies it against the checksums in its locked npm package. Build Mac releases on macOS for ad-hoc signing and verification. For development with `npm start`, use `npm ci` with install scripts enabled and build first.

The release workflow builds on Windows and both Mac architectures, tests startup on matching hosts and publishes archives with SHA-256 checksums. A version change in `package.json` on main or a manual run starts the workflow. Use a new version for each release.

## Notices

The hosted HTTP handler is in [server/worker.mjs](server/worker.mjs). It requires a private R2-compatible storage binding named `BUCKET` and a random secret named `ROOM_SECRET`. Production bundles the shared odds and room schema before the handler. The download uses the published Moonshot address. The server tests use in-memory storage and a simulated provider with no live credentials.

The standalone app includes [Tesseract.js Core](https://github.com/naptha/tesseract.js-core), [English recognition data](https://github.com/naptha/tessdata), [Inter](src/assets/Inter-LICENSE.txt), [Lucide](src/assets/Lucide-LICENSE.txt) and [PeerJS](https://github.com/peers/peerjs). See **About Moonshot → Open source notices**. Electron and Chromium notices are packaged with desktop downloads.
