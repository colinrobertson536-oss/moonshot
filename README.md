# Moonshot

Compare multi-sport parlays, examine the same ticket across books and keep a paper record on your own device. Moonshot starts with fictional fights and games. It never places bets.

## [Download the latest release](https://github.com/colinrobertson536-oss/moonshot/releases/latest)

| Platform | Download |
|---|---|
| Windows 10 or 11 · 64-bit | [Windows ZIP](https://github.com/colinrobertson536-oss/moonshot/releases/latest/download/Moonshot-Windows-x64.zip) |
| Apple silicon Mac · macOS 13 or later | [Mac ZIP for M-series chips](https://github.com/colinrobertson536-oss/moonshot/releases/latest/download/Moonshot-macOS-arm64.zip) |
| Intel Mac · macOS 13 or later | [Mac ZIP for Intel](https://github.com/colinrobertson536-oss/moonshot/releases/latest/download/Moonshot-macOS-x64.zip) |
| Standalone browser version | [Moonshot.html](https://github.com/colinrobertson536-oss/moonshot/releases/latest/download/Moonshot.html) |

On Windows, extract the full folder and launch **Moonshot.exe**. On Mac, check **About This Mac** for your chip, unzip the matching archive and move **Moonshot** into Applications. The Windows build is unsigned. Mac builds from Actions use local ad-hoc signatures without Apple notarization. The OS may warn or prevent launch. You can open the standalone HTML file instead. Checksums are in the release.

## Invite your group

Only the host needs a [The Odds API key](https://the-odds-api.com/). Everyone should use version 1.1 or later. The desktop app handles provider requests without browser cross-origin restrictions.

1. **Host** — Open **Demo data**, enter your key, select a region and choose **Load leagues**. Pick the competitions you want and click **Get odds**. Select **Group room → Host live room**.
2. **Invite** — Use **Copy invite code** and send the code privately. Keep the host app open and online. Anyone with the code can join, up to eight simultaneous guests. To change the code, end the room and create a new one.
3. **Guests** — Open **Group room**, paste the code and select **Join room**. You can change your stake, target, sports and books without changing anyone else's settings. Paper tickets stay local.
4. **Updates** — Only **Refresh group** on the host uses provider credits. Or turn on the optional five-minute timer in **Room details** for up to six refreshes. The app shows a credit estimate before you start. Each update refreshes the entire group at once. A failed refresh stops the timer and retains the timestamp of the last good board. Rooms expire after 30 minutes without fresh data. End the room before changing the source.

To try it without a key, select **Group room → Host demo** on one device and join on another. Demo rooms always use fictional lines. Live rooms share upcoming games only, with no in-play markets.

### Privacy and connectivity

The provider key stays in host memory and goes only to The Odds API. Guests cannot trigger a provider request or control the host. Rooms share all loaded events, participants, start times, and prices for analysis, including those outside the host's current filters. The app excludes provider credentials, original event IDs, saved tickets, stakes and settings. Only share with people you trust. Recipients can retain information they have already seen.

Each room uses a fresh random 128-bit invite code. The app derives a public room identifier separately from its AES-GCM encryption key. [PeerJS](https://peerjs.com/) handles signaling and WebRTC connections. PeerJS and ICE services can see network metadata and peers may learn one another's IP address. Restrictive firewalls can prevent connections. Try a different network or ask the host for a new code. Hosting requires no always-on Moonshot server.

## Try a comparison

1. Set a stake, minimum total return including stake, and a maximum of 2–12 legs. Select **Find parlays**. Set the minimum to zero to see results without a threshold.
2. Choose **Best chance**, **Highest payout** or **Best value**. Each row is a unique ticket. Select it to inspect all picks and compare estimated returns across books offering the entire ticket.
3. Use **Filters** to change sports, books or the odds display. Check the **Odds board** for underlying prices.
4. Select **Track ticket** to save a local snapshot. Use **Paper tracker** to mark the ticket won, lost or void or to export records as JSON. Open and void tickets do not count toward net results. Saved records do not sync between devices or browsers.

## Data sources

- **Demo data** starts offline. All examples are fictional.
- For upcoming odds, open **Demo data**, paste your personal [The Odds API key](https://the-odds-api.com/) and select a region. **Load leagues** lists active leagues with head-to-head markets. Pick up to 20 and choose **Get odds**. Check the estimated credit use before each manual refresh. A refresh replaces the slate. Coverage varies by sport and bookmaker. MMA can include promotions beyond the UFC.
- The app sends the key to the provider via a request header. It keeps the key in memory for this session. Clear it in the data dialog or quit the app. No credentials are bundled. Browsers can block direct API calls from a local file. Use the desktop app or import.
- **Import JSON** reads an array from the [v4 odds endpoint](https://the-odds-api.com/liveapi/guides/v4/) or a historical response containing `data`. Use complete `h2h` markets with decimal or American prices and ISO or Unix start times. Imports can include completed events. Live requests filter out started events and prices explicitly updated more than six hours ago.
- **Paper tracker → Backtest** takes one top-ranked ticket per qualifying slate using the last applied stake, target and maximum legs across all available sports and books. Pick a ranking and load [an example results file](examples/history.json) or download the template in the app. Each slate needs pregame `odds` and a `winners` mapping from unique event IDs to exact outcome names. Use different events across slates. No pushes or partial voids. Limits per file are 12 MB, 100 slates, 100 events per slate, 1,000 events and 10,000 bookmaker records in total.

## What the numbers mean

The optimizer multiplies decimal prices for one winner per distinct event, using one sportsbook for the whole ticket. It does not confirm parlay eligibility, boosted prices, rounding, void rules or maximum payouts at a sportsbook. Avoid feeding overlapping or correlated outcomes to the model. Same-game combinations, props, spreads, totals and futures are outside this version.

For each complete market, normalize inverse prices to sum to one. Average these probabilities across available books, sometimes just one, and multiply across legs assuming independence. Filtering books affects the eligible returns while retaining all books for estimates. An estimate can be wrong even when many books agree.

- **Return** is the stake times the combined decimal price.
- **Break-even chance** is the stake divided by the return.
- **Average net** is estimated probability times gross return minus stake. The best result may still be negative.

Small searches enumerate every ticket. Large searches preserve the top ten payouts per leg count and retain a bounded sample of other candidates by probability, value and return range. Maximum payouts are exact under these rules. The UI marks approximate rankings for chance and value. Comparison counts include repeated pricing across books.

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

The standalone app includes [Inter](src/assets/Inter-LICENSE.txt), [Lucide](src/assets/Lucide-LICENSE.txt) and [PeerJS](https://github.com/peers/peerjs). See **About Moonshot → Open source notices**. Electron and Chromium notices are packaged with desktop downloads.
