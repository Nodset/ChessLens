# <img src="assets/ninthfile.png" width="44" alt="" /> NinthFile

*See beyond the board.*

**ChatGPT built NinthFile for me. It’s 100% vibe coded.**

I wanted to watch Magnus play in the World Rapid & Blitz Championship and be able to glance at a board alongside the broadcast and see what Stockfish would play next.

That was the entire plan. A live board and a green arrow.

![NinthFile showing live clocks, Stockfish arrows, the evaluation bar and the move tracker](docs/analysis.webp)

I described what I wanted, tested each version on my Windows PC while watching the games, and kept coming back with “one more thing”. ChatGPT wrote all the code. Somewhere along the way, that one green arrow turned into two arrows, live clocks, an evaluation bar and a move tracker. 😅

If you’ve ever wanted something like this too, that’s why I’m sharing it. I want everyone to be able to download NinthFile, enjoy it, change it and share their own versions for free. My one ask is that you don’t make money from the software or anything you build from its code. You can even uncheck **Follow Magnus Carlsen**, although I can’t imagine why you’d want to.

NinthFile is a read-only Windows viewer for [Lichess Broadcasts](https://lichess.org/broadcast). The moves come from the broadcast and the analysis runs on your own computer. You can't play moves through NinthFile.

## Install on Windows (x64)

Open [GitHub Releases](https://github.com/Nodset/NinthFile/releases) and download the **NinthFile-Setup** executable. Close NinthFile and run setup. The installer is unsigned and includes the app runtime. Open NinthFile from the Start menu or the optional desktop shortcut.

Starting with 0.4.0, NinthFile checks GitHub Releases at launch. Under **Settings**, you can disable automatic checks, check manually or read release notes. **Remind me later** hides the reminder for that version for 24 hours. **Update now** downloads the Windows installer, verifies its SHA-256 against a Sigstore attestation from this repository’s Windows release workflow on main, then closes and restarts the viewer. This verification is separate from Windows publisher signing. Source checkouts stay manual. Users on 0.3.1 or earlier need to install 0.4.0 manually once.

For analysis, [download Stockfish](https://stockfishchess.org/download/), extract it and use **Select Stockfish** to choose the executable. You can reuse your existing Stockfish installation.

## Run from source

1. Install [Node.js](https://nodejs.org/en/download) 24.15+ (24.x) or 26+ with npm.
2. Download and extract [Stockfish](https://stockfishchess.org/download/) for your CPU.
3. Choose **Code → Download ZIP** on GitHub and extract the archive, or clone this repository.
4. Double-click **NinthFile.cmd**. The first launch needs internet access to install dependencies and download Electron.
5. Click **Select Stockfish** and choose the extracted Stockfish executable. NinthFile remembers the path for next time.

Try **Offline sample** between rounds. Once the green arrow appears, you're ready. Press **B** to hide the controls.

Double-click **Create Desktop Shortcut.cmd** after setup to create the Windows shortcut or refresh its icon. If a pinned taskbar shortcut still shows Electron, unpin it and pin the new NinthFile shortcut. Keep the project folder in place so the shortcut keeps working.

## Watch

**Settings** lets you choose Slow, Normal, Fast or Off. Normal slides take 260 ms with a 90 ms pause between moves. Slow gives each piece 400 ms and pauses for 140 ms. Bursts speed up to finish within 850 ms on Normal or 1.3 seconds on Slow. After a long gap only the latest five moves animate. Clocks and Stockfish stay live. Arrows appear when the board catches up. Joining a game, flipping the board or receiving a correction shows the current position immediately. Turn off animation effects in Windows accessibility settings to skip the slides.

* Click **Live games** in the header to browse standard games already in progress across the latest 60 Lichess broadcasts. Search by player, tournament or opening. Click a pairing to watch it and turn off **Follow Magnus Carlsen**, or press **Esc** to keep watching your current board. Search filters loaded games locally on every keystroke. Typing does not trigger or postpone background lookups. Clearing the field resets the filter immediately. The browser spaces discovery requests at least one second apart and reuses round snapshots for up to one minute. **Refresh** bypasses this cache. Delayed broadcasts may show games that have already ended.
* **Offline sample** shows a Ruy Lopez position for checking the engine between rounds. A green arrow and rising search depth indicate that it works. **Refresh** returns to broadcasts.
* The viewer prefers the 2026 World Rapid & Blitz Open top boards. Choose a broadcast and round, or paste a Lichess round or game link and click **Watch**. Example round ID for a completed game is `nY5Oc6z5`. A tournament overview link alone is insufficient.
* **Follow Magnus Carlsen** looks for his FIDE ID within the selected board group and checks for round changes every two minutes in the tournament picker. Switch groups manually if he moves outside that group or changes events. A pasted link stays on its specified round. Selecting a game manually disables following.
* **Settings → Report an issue** saves a JSON log and opens a draft to contact@lisethsolutions.com. Describe what happened, review the saved file and attach it manually before sending. If no email app opens, use webmail. **Save diagnostic log** skips the email step.
* Logs stay in memory until exported. They include the selected game's PGN snapshots (including names and public game links), stream read times, clock estimates reaching zero, playback queue counts, HTTP status codes, retries and engine error markers. Times are local observations in Unix milliseconds, not server send times. The buffer keeps at most 30 minutes, 2,000 events or 2 MiB of event data, and resets on game or round changes. Export before moving on. Saved copies stay where you put them.
* Open **Settings → Broadcast timing** to see how often one game update contains several moves, separate updates finish in the same stream read, or moves arrive during animation. These counts can overlap. Local processing covers the time from reading the final chunk of an update to handling it in the viewer. It excludes animation and cannot measure upstream latency. Counters stay in memory and reset when switching games. Initial positions, takebacks and clock-only corrections do not count.
* The active clock counts down locally between moves. Each new move or clock correction resynchronizes the estimate. A delayed feed or joining mid-turn can make it inaccurate. When the estimate reaches zero, an amber **Awaiting confirmation** clock shows the last reported time. It can also take a while for the result to arrive after the final move. Only the feed confirms a result. When disconnected or finished the viewer shows the last reported times. Waiting for games means the round has not delivered any named boards yet. Lichess rate limits can require a minute before retrying.
* The engine uses two threads and 128 MiB of hash. Scores are from White's perspective, in pawns or signed mate distance. Analysis stops when the game ends. Close the app to stop the engine.

## Broadcast mode

Use **Broadcast mode** or press **B** to hide the sidebar. **Show controls**, **B** or **Esc** returns to the detailed view. **F** flips the board. Keyboard shortcuts are inactive while editing or selecting a broadcast.

![Broadcast mode with the board between two player panels showing clocks and recent move grades](docs/broadcast.webp)

White always fills from the left and Black from the right. The bar uses a nonlinear scale with a fixed centre marker. The number is Stockfish's evaluation in pawns from White's perspective. Positive favours White and negative favours Black. M3 means the indicated side can force mate in three. A dash means no current evaluation. Once the game ends the bar shows the result.

Player cards show the broadcast rating beside each name when available. The badge beside each player describes their latest move. Changes are in pawns from that player's perspective, so a negative number means the player lost ground. Exact matches and mate scores omit the change. While waiting for a grade, the badge shows the move itself. The strips show up to 24 moves per player, read left to right and then top to bottom. On wide screens the expanded layout places both players on the left and controls on the right. Broadcast mode puts White on the left and Black on the right, matching the evaluation bar even after flipping. The running clock turns red under 30 seconds. Hover a segment for the move, grade, engine pick and evaluation. Dark grey segments are ungraded.

## Reading the arrows

The solid green arrow updates immediately with Stockfish's first choice. The dotted blue arrow keeps the most recent confirmed second choice for this position while Stockfish searches deeper. It clears when the position changes or that move becomes the first choice. When the paths coincide the dotted arrow shifts slightly within its squares. The second arrow is hidden until the engine supplies an alternative. Hover over **Second** for its evaluation and search depth. Only the first choice counts as a live match in the tracker.

The live engine uses MultiPV 2. Searching two lines can reduce depth in a given time. Background move review still uses one line.

## Move tracker

The latest move appears first. Collapse **Broadcast** for more space. Each row shows the played move, Stockfish's pick in the same notation and a grade. Hover for evaluations from White's perspective.

* **●** marks the last live arrow before the move. **○** marks a later engine review, including moves played before you opened the game. An exact match earns **Best**. A dash means there isn't enough information yet.
* Alternatives receive an estimate from **Excellent** through **Good**, **Inaccuracy**, **Mistake** and **Blunder**. A separate Stockfish process reviews positions newest first with one thread, 32 MiB of hash and a limit of depth 13 or 500 ms per position, whichever comes first. It can finish reviewing after play ends.
* For a White evaluation of x pawns the review uses a 0–100 scale of 100 / (1 + exp(−0.4x)), with forced mates at either extreme. Loss for the moving side is graded at 2, 5, 10 and 20 points. This softens differences in already decisive positions. These are NinthFile estimates. Deeper analysis may disagree.
* Switching games resets the review. The tracker is held in memory. No extra dependencies or online analysis service are required.

## Development

To build the x64 installer on Linux, install Node.js 24, NSIS, curl and unzip. Run `npm ci --ignore-scripts`, `npm ci --prefix packaging --ignore-scripts`, `npm test` and `node packaging/build.mjs` from the project root. The installer and SHA256SUMS.txt appear in `dist/`. The release workflow runs when `packaging/release.md` changes on main or when manually dispatched. It tests installation, launch, upgrade, relaunch and removal on Windows before publishing a new version.

Run `npm.cmd test` for offline tests. The Electron main process handles the Lichess stream and UCI subprocess. The sandboxed renderer receives game summaries, the selected position and engine updates via the preload bridge. The board draws its own SVG pieces from `pieces.js`. [chess.js](https://github.com/jhlywa/chess.js) parses PGNs and generates move histories.

For manual setup, open PowerShell in the project folder and run

```powershell
npm.cmd ci
npm.cmd start
```

## Licence

[NinthFile Free Sharing Licence 1.0](LICENSE) · Liseth Solutions

You can download NinthFile for free, watch games privately, change the code and share your own versions for free under the same terms. You can also show it in free, non-monetised streams and videos.

You need written permission from Liseth Solutions to make money from NinthFile or a derivative, or to use it in a monetised broadcast or recording. That includes ad-supported videos where you earn revenue, sponsored commentary and subscriber-only streams, even if you only use NinthFile for analysis behind the scenes.

Watching a paid broadcast while using NinthFile privately is fine. See [Third-party notices](THIRD_PARTY_NOTICES.md) for dependency licences and external services. Earlier releases remain subject to the terms under which they were distributed.
