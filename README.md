# Tron:3D v0.12

**[Play Tron 3D free in your browser](https://tron-3d.pages.dev)**

Race a light bike across a city, trap your rivals in a bowl or shove them out of a shrinking safe zone. Choose from ten modes and sixteen maps. Play alone, against bots or with up to seven friends in a WebGL 2 browser. A Node.js server and an offline edition are included.

**For Death Race**, select **Mode → Death Race → Play**. Skybreak is selected automatically. Under **Rivals**, select **2 v 2 bots** for four bikes on the starting line. To race friends on the same course, choose Skybreak and then **Play with friends**.

## Get started

- **Play offline** by running `npm run portable` and opening the HTML file it creates in a WebGL 2 browser. All ten modes work.
- **Develop** with Node 24 and the commands in [Run](#run).
- **Test rooms** using two separate browser profiles on the local server. Friends on other computers need a server they can reach. See [Deploy](#deploy).

## First ride

Choose **Play** to start a three-life duel on a fresh setup. For a safe introduction choose **Learn to ride**. Move, turn, brake and boost at your own pace, then carry on practising or try a Rookie match. The lesson waits for input. Regular Free Ride still has a lethal trail. Choose **Mode** first. The map picker only shows compatible tracks. Open **How to play** for the current objective. A cue on screen says how to ride until you move off, then what to aim for.

On a touchscreen, hold **Go**, tap either steering arrow, hold **Brake** to stop, and tap **Boost** for extra speed. Use the camera button for first or third person. In Settings, a steady camera is available and follows the reduced motion preference by default.

Drag the bike to rotate it in the garage. Tap it for a closer look. Open **Records** for the next milestone and your best result in each mode. Records are local to the browser profile. Online scores follow your seat for a match, including any temporary bot cover.

Hold **W** or **Go** to accelerate up to 250 km/h. Release it to coast to a stop. Hold **S** or **Brake** for a quicker stop. To drift, brake while steering at speed and countersteer as you release the brake. Use **Steady camera** to reduce camera motion and peripheral speed effects.

Bikes have weight. The faster one gives up speed and shoves the slower one along, a side hit skids the victim until its tyres grip, and a head-on stops the slower rider or drives it backwards. In 3 Lives and Elimination, staying parked for eight seconds costs a life. The screen counts down the last five.

## Play with friends

1. Open the game with a keyboard or touchscreen. Select a competitive mode and **Play with friends**.
2. Choose the match size. Use **1v1** for two players. Choose **Copy invite link** and send that link to the other riders. The home page address alone opens the game without joining a room.
3. Everyone selects **Ready up**. Fill unused slots with bots if needed. Keep the tab open while waiting. Anyone with the invitation can claim a free seat.
4. Use **WASD** or arrow keys to ride, **Shift** to boost and **C** to change camera. Touch controls work in the same matches.

**Rider name** is optional. Pick an alias up to 16 characters long, or generate one. A number distinguishes duplicate names. In a private lobby you can still edit the name before launch. A name change clears your ready check. The display name stays fixed during the match and replays. Turn on **Hide other riders’ names** for generic labels on this device. Keep invite links and personal details private.

Use the system share sheet or paste a whole invite link or code into the private room form. A private room holds a disconnected rider's seat for 90 seconds before the match. Public queues and active matches allow 20 seconds.

## Run

Use Node.js 24 and npm. From the project folder, run

```sh
npm ci
npm run build
npm start
```

Visit [the local game](http://localhost:3000). Set `PORT` to change the listening port. The server binds to 127.0.0.1 by default. Use `HOST` to change the address. Behind a TLS proxy set `PUBLIC_ORIGIN` to the game's public HTTPS origin and forward WebSocket upgrades at `/play`. Restart the server after a build because it caches static files in memory. For development, keep the server on port 3000 and run `npm run dev:node` in another terminal. Vite forwards `/play` to the game server.

### Single-file edition

Run `npm run portable` to create `Tron-3D-v012-offline.html`. Download the HTML and open it in a WebGL 2 browser. It includes the fonts, graphics, sound effects, replays, local games and benchmark. Online modes require the hosted version. To verify the single-file bundle, run `PORTABLE=1 python3 tests/render.py`. The check supplies only that HTML to a network-disabled Chromium test page.

## Choose a match

The game has nine competitive modes and solo Free Ride. Open **Rivals** to choose your opponents. Choose **1 bot** for a duel or **2 v 2 bots** or **4 v 4 bots** for team practice. **Free Ride** is solo. For human riders, choose **Online players** or **Friends**. Select a mode and map before choosing opponents. Sumo has its own team setup.

| Mode | Goal | Trail rule |
|---|---|---|
| Tron:GP | Finish in the top 3 of eight riders to open the next track | No trails |
| Blade Run | Run the bridge or cut it off. Six rounds, swapping sides | Only a defender's light is lethal, and only to runners |
| Parkour | Clear the jumps and finish first for your team | Own and enemy trails become lethal after two seconds |
| Death Race | Get any teammate across Skybreak’s finish line first | Lethal after a two-second start, with friendly trails safe |
| Three Lives | Outlast the other side with three lives per rider | Own and enemy trails are lethal |
| Elimination | Win three single-life rounds | Own and enemy trails are lethal |
| Free Ride | Practise launches and wall rides | Your trail is lethal |
| Sumo | Stay inside each moving dome at zero | All trails are harmless |
| Capture the Flag | Bring the enemy flag home three times, or lead at three minutes | Own and enemy trails are lethal |
| Circuit Rush | Get one teammate across the finish first | Own and enemy trails are lethal |

## Tron:GP

Eight bikes race on closed circuits. There are no trails and no knockouts. Bots fill every seat without a player. Finish in the top 3 to open the next track. Bots get quicker and corners get tighter as you go.

| Track | Character | Laps |
|---|---|---:|
| Redline | Long straights and seven corners | 3 |
| Seabreak | Fast sweepers and one hairpin | 3 |
| Northlight | A chain of left and right turns | 2 |
| Sunhill | Chicanes over rolling hills | 2 |
| Starfall | A hairpin climb, esses and a huge straight | 2 |
| Plunge | Sixteen tight corners and a blind drop | 2 |

Brake in a straight line before a bend, then accelerate out of it. The top of the screen calls the next corner, and boards count down from 150 m. Running wide onto the gravel or into the barrier only costs speed. Once the winner is home, everyone else has 25 seconds to finish.

Unlocked tracks and your best time on each one are saved in the browser. Online and in friends rooms, every rider needs to have unlocked the track themselves.

## Blade Run on Bastion

A match is six rounds with one life each. The first role is random and teams swap every round. Three rounds each is a tie.

- **Runners** race across the bridge at 80 km/h. Watch the ramps and brake for walls of light. Four safe points shield both sides. If you fall off, you can ride a ramp back up.
- **Defenders** ride underneath at 120 km/h. A runner who has crossed gets the same speed. Jump over the bridge from a ramp to leave a wall of light across it for up to four seconds. Your light also stops runners on the lower level.
- **Every runner who gets across** has unlimited guided missiles. Drop to the lower level, point the bike at a defender for two seconds to lock on, then press **Space** or **F**, click, or tap **Fire**. One missile takes out one bike.
- Defenders win a round by stopping every runner or running out the clock. Teammates cannot hurt each other.

## Parkour

Skyrail has high and low sky bridges, switchbacks and two long jumps. Magma Run has moving crushers, a narrow causeway and three jumps. Approach yellow launch strips straight with the throttle open. Mistakes send you back to a checkpoint. The first finisher wins for the team.

## Death Race on Skybreak

Both teams launch abreast. The first bike over the line at 1,600 m wins for its team. Opposing finishers on the same tick draw. After a crash you return to your last checkpoint in three seconds with one second of protection. Your own trail and enemy trails last four seconds.

1. **Speed tunnel** — Accelerate through the tunnel. Pick a lane before the road separates.
2. **Wall ride or lower road** — Carry speed high on the left bank or take the longer, lower right line.
3. **Crossing** — Look for rivals as the two routes join. Get ahead before cutting across.
4. **Moving gates** — Aim for where each gap will be when you arrive. Both openings slide across the road.
5. **Jump or bypass** — Accelerate before the left ramp to clear the 30 m gap. If you have lost speed, take the right bypass.
6. **Combat arena** — Use the extra width and four pillars to set up an overtake.
7. **Final sprint** — Save a boost for the narrowing road to the finish.

## Maps

Select a mode first. Multi-map modes show a choice with course diagrams. Single-map modes select their track automatically.

| Map | What changes |
|---|---|
| Helix Bowl | A 430 m bowl for combat, flag runs and Free Ride. Sumo uses its flat deck. |
| Foundry | Thread the stacks or reach 27 m/s on a mint launch pad to jump a trail. |
| Rift | Vault the centre wall or take the gaps between spires. |
| Undertow | Spinning bumpers push bikes sideways. Use them to change direction near the Sumo deadline. |
| Switchyard | Rail gaps reward lining up early. Going around gives more room to ram. |
| Halo Circuit | Three laps of staggered barriers with an inside and outside line. |
| Skyrail | Parkour above a city, with high and low crossings. |
| Magma Run | Parkour across molten channels and moving crushers. |
| Bastion | Blade Run with a long bridge, ten jump ramps and a lower pursuit deck. |
| Skybreak | Point-to-point team racing with two route choices and a shared crossing. |

## Choose your bike colour

Select a swatch under the bike on the home screen. The preview and **View Bike** show your choice immediately. The browser remembers it for every match against bots and for **Free Ride**. Local teammates share your colour. The opposing team gets a contrasting colour. The helmet, suit, bike, trail, lights, crash fragments, radar, flag bases, standings and replay all use the same team colours.

Online matches and rooms with friends lock team colours. The first team is Blue and the second is Red. This includes invite links, rematches and bot substitutes in an online room. For Sumo with three to eight teams, each extra team has a distinct colour. Switch back to a local mode to restore your saved colour.

## Capture the Flag

Take the opposing flag from the lit ring on the far side of the arena. Ride through the ring on the ground. Jumping over the flag leaves it in place. The flag attaches to the carrier’s bike. Bring it to your base while your own flag is home to score. If both flags are out, intercept the opposing carrier or cover your own carrier until your flag returns.

A crash drops the flag. An attacker can pick it up again, a defender can return it by touching it, and an unattended flag returns after 12 seconds. The arrow shows the next target and distance. The first team to three captures wins. At three minutes, the higher score wins and a tie ends in a draw. The final tick counts.

## Circuit Rush

Both teams start side by side on a 65 m wide circular track. Light trails switch on after four seconds. Bikes and barriers are solid immediately. Aim for the green gate and choose a gap between the striped barriers. An inside line saves distance. A wider turn can give you room to accelerate, cross in front of a rival and cut off their exit.

Clear eight gates in order on each of three laps. Backtracking or skipping a gate earns no progress. The top counters show the fastest rider’s gate count for each team. Your own lap, next gate and position appear beneath them. The first rider to clear 24 gates wins for their team. Opposing finishers on the same simulation tick draw.

Capture the Flag and Circuit Rush support 1v1, 2v2 and 4v4. Trail hits resolve before gate credit and flag deliveries on the same tick. A crash costs three seconds. You rejoin at your base in Capture the Flag or at the last gate in Circuit Rush, with one second of protection from trails and bike contact. You leave no trail during protection. Flags require an unprotected rider, and striped barriers stay solid. Hold **Tab** for individual captures or gates.

## Play Sumo

Choose **Sumo → Play → Start Sumo** on the home screen. The default follows your **Rivals** choice. Use the selector to choose from two to eight teams with equal sizes and up to eight riders. For human opponents, choose **Online players** or **Friends** before setting up Sumo. Private hosts can fill vacant seats with bots.

Teams start on different sides of a 320 m flat deck. Ride into the translucent blue dome and push rivals out. **The centre of your bike must be on or inside the ring when the countdown reaches zero.** Entering early gives no protection. Getting knocked out is recoverable right up to the last simulation tick. Every light trail is cosmetic in Sumo.

- Watch for chevrons to either side or behind your bike. They point toward the approaching rival and turn from amber to red as contact gets closer. The estimate assumes both riders hold their current velocity. A turn or boost can change the outcome. You can disable these in **Settings → Sumo collision warnings**.
- Contact throws brief sparks. Nearby riders cast reflections on the flat deck in High and at higher Adaptive resolutions. Performance uses a lighter player model and skips the reflection pass.

- W accelerates and A / D steer. Release the throttle to coast to a stop. S brakes to a complete stop. Release S and press it again to reverse. W + S holds the brake. Shift boosts for a harder ram.
- The arrow points toward the centre. The distance shows how far you have to travel outside, or how much room you have inside. The radar zooms in as you approach. The boundary pulses red and a warning sounds in the last three seconds.
- At zero, everyone outside shatters simultaneously. Each rider has one life. An opposing rider who pushed someone out in the last two seconds receives a knockout. Use R to switch surviving riders after elimination.
- While at least two teams survive, the safe zone moves to a new location. The last team standing wins. If everyone is outside at zero, the bike closest to the dome wins for its team.

| Dome | Diameter | Countdown |
|---|---:|---:|
| 1 | 80 m | 20 s |
| 2 | 65 m | 18 s |
| 3 | 50 m | 16 s |
| 4 | 35 m | 14 s |
| 5 | 22 m | 12 s |
| 6 | 12 m | 10 s |
| 7 | 6 m | 8 s |
| 8 and later | 1 m smaller each time, down to 2 m | 8 s |

## Trail combat and Free Ride

Use **Settings → Arena light** to switch between Dusk and Midnight. Choose **Free Ride** from the mode menu. Hold W straight up the wall for a long launch. Steer across the bank before the top for a wall ride. For a shorter jump, accelerate across the lower deck and press Shift as you climb its exit ramp. Approach straight and fast. You can jump an enemy trail or ride under one in the air.

| Key | Action |
|---|---|
| W / S | Accelerate / brake. In flight, dive / raise the nose for more clearance. |
| A / D | Steer, including in the air. Braking tightens a turn. |
| Shift | Boost for 0.8 s. Recharge takes 5 s. |
| C | Switch between chase and helmet cameras. |
| Q / E, Space | Hold to glance left, right or behind. |
| Tab | Hold for knockouts, falls and top speeds. The bottom row shows match time and your wall and air time. |
| R | When out of lives, follow the next surviving rider. |
| Space, F or click | Fire a missile in Blade Run. |
| Enter | Once you are out of a local round, skip to its result. |
| P | Toggle frame times, render width and online round-trip time. |
| Esc | Pause a local match or open the menu in an online match. |

In trail combat, your own trail and all enemy trails are lethal for four seconds. Teammates have an arrow above them and leave a safe dashed trail. Bike bodies bounce on contact. A rider can still score a knockout from a trail after crashing.

- **3 Lives** is the default. Each rider starts with three lives. A crash costs one life. Return after three seconds with one second of protection. Protected riders pass through bikes and trails and draw no new trail. The counters show team lives. Three bars show your own. The last team with lives wins.
- **Elimination** gives each rider one life per round. Win three rounds to win the match.
- **Free Ride** gives you unlimited restarts. Bots adjust by themselves in each mode. The first two matches are against Rookies. After that, two wins in a row bring harder bots and two losses bring easier ones. In Tron:GP the track decides.

**Watch replay** in a local pause menu or on a results screen plays up to ten seconds of the current round since joining. Use the slider to seek, Space for play or pause, C to change view, R to follow a different rider and the speed button for half speed. Esc returns to the menu. A replay stores motion, trails, flag states and gate progress locally until the next round, rematch, reconnect or exit. The game recreates particle effects during playback.

## Online matches

**Online players** pairs riders by team count, size and rules. Each Sumo layout and each combination of mode and team size has its own queue. **Play with friends** lets the host pick a Sumo layout or a room for two, four or eight in any competitive mode. Copy the room link or use the eight-character code. Riders can switch teams, then ready up. The host can fill empty seats with bots. If everyone is ready, that starts the match. Otherwise it clears ready checks.

The simulation uses 60 physics ticks per second. The hosted game requests updates up to 18 times per second, depending on latency. The WebSocket server sends 20 updates per second. The browser predicts motion. In Sumo the client uses half the smoothed round trip and time since the last update to estimate the match clock. It predicts paired impacts at the same time for both bikes. Prediction stops after 200 ms or at the next deadline, whichever comes first. If the clock reaches zero while the result is in flight, the browser waits for the server. The server decides hits and scores. Online matches continue while a menu is open or a tab loses focus.

If a connection drops in an active match, a bot rides for the missing player. The server reserves the seat for 20 seconds and the same tab retries automatically. A reload can also restore it. Lives can still be lost. The reconnect frame includes all active trails. Choosing **Leave match** gives up the seat immediately. After expiry or departure, a bot can finish the match with the remaining players. In the hosted edition you can also reload the lobby in the same tab to recover a reserved seat. Self-hosted Node.js rooms and reservations end when that server restarts.

## Measure performance on an M1

1. Start from the main menu. Under **Settings**, choose Adaptive and choose **Run all four tests** for a two-minute sequence, or run any one 30-second test. **4v4 combat** crosses the lower deck, boosts up a bank and launches. **Sumo · 8 riders** follows a Standard bot through a fixed match with four teams of two. **Capture the Flag** and **Circuit Rush** each follow a Standard bot in a 4v4 match. Keep the window focused and use Esc to cancel.
2. The graph shows mean frame intervals in 60 equal time slices. Its dashed line marks 16.7 ms. Orange ticks mark peaks above 20 ms. The graph clips at 33.3 ms. The download includes the full measured intervals.
3. Open **Settings** from the report, choose Performance, then run the same test. The report shows the previous average and 1% low when the scene, lighting, window size and pixel ratio match within the same page session. Compare High as well. Repeat these steps in both Chrome and Safari.
4. Choose **Save frame times** in the report. After a complete match it appears when **Show performance stats** is on. Esc also gives access to the export in a live match. The JSON stays on the device. It includes mode, browser family, viewport, pixel ratio, lighting, preset, render widths, frame times, phase transitions, crashes, gate crossings, flag state changes, Sumo dome moves and impacts. Online reports include round-trip measurements in milliseconds, including the median, 95th percentile and peak. The report contains no room code or seat token. Keep the device name and browser version with each result.

The report uses animation frame intervals during live play and excludes the start countdown. Event indexes start at zero. It keeps up to 65,536 recent frame intervals. The 1% low is 1000 divided by the mean duration of the slowest 1% of frames in milliseconds. Adaptive changes render resolution while physics stays at 60 Hz. Headless tests use software rendering or virtual time and cannot confirm device FPS.

## Credits

The garage uses a CC0 panorama by Sergej Majboroda. The interface uses Anton from Fontsource and a selection of Lucide icons. Licenses and credits are in [NOTICE.txt](public/NOTICE.txt).

## Verification

- `npm test` checks physics, trail lifetimes, game formats, replay, bots, frame reporting and synchronization.
- `node tests/skybreak-pace.ts` runs 72 Death Races and reports team wins, times and route use.
- `python3 tests/colours.py` exercises the picker, showroom, browser storage, online menu, local team names, replays and an eight-team Sumo lineup. Set `PORTABLE=1` to check local features in the offline build. `python3 tests/objective-invite.py` checks two separate clients with different saved paints, including restoration of the guest’s local colour on exit.
- `node tests/objectives-pace.ts` runs 18 bot matches covering the three difficulties and three team sizes in Capture the Flag and Circuit Rush.
- With the production server running, use `node tests/objective-rooms.ts` for WebSocket queues, private rooms, seat recovery, full matches and rematch starts. Use `python3 tests/objective-invite.py` to join invites from a second Chromium context and verify the live HUD for each mode. The online tests use localhost by default. Override the addresses with `WS_URL` and `GAME_URL` respectively.
- `python3 tests/objectives.py` checks both modes and replays with recorded inputs. Add `PORTABLE=1` for the offline edition. Browser checks use Python Playwright and Chromium.
- `python3 tests/benchmark.py` exercises the Sumo, Capture the Flag and Circuit Rush tests, visual warnings, downloads and cancellation using virtual time. `python3 tests/formats.py` covers the combat benchmark and respawns. `python3 tests/load.py` checks the production server from a cold Chromium context and compares the bundled notices with installed runtime licences.
- `python3 tests/invite.py` opens the generated private invite in an isolated guest browser context. An ordered relay adds 35–160 ms one-way delay on both directions of the guest connection. The script checks both riders see the same survivor count after the first deadline.
- `python3 tests/firefox.py` needs a display and a Playwright Firefox install with WebGL 2. `python3 tests/impact-clip.py` records two excerpts from the Sumo test as a 10-second, 24 FPS silent MP4. It uses virtual time and the pilot's recorded controls.
- With Vite running, `python3 tests/sumo-render.py` compares draw calls and submitted triangles on High and Performance at nine exact simulation ticks. Use `DEV_URL` for a different Vite address and `RENDER_DIR` to save a separate capture. Use `python3 scripts/package.py` to generate and verify the source ZIP.
- `node tests/sumo-pace.ts` simulates 100 Sumo matches across five layouts. With the server running, `node tests/sumo-rooms.ts` checks queue separation, team selection, reconnect, simultaneous eliminations and rematches.
- `python3 tests/sumo.py` checks Sumo in Chromium. `python3 tests/sumo-online.py` checks an online private room with bots. `python3 tests/sumo-clip.py` captures a silent ten-second clip with FFmpeg at fixed time steps.
- `node tests/pace3.ts` compares both trail combat formats over five scripts per team size. Each run is capped at three minutes. `node tests/pace.ts` runs the older Elimination pacing check.
- With a separate test server, `node tests/rooms.ts` plays six simultaneous matches with 28 clients and checks rematches. `node tests/rejoin.ts` checks host control, seat recovery, ticket rotation, bot substitution, synchronized trail recovery and voluntary exit. Override the socket URL with `WS_URL`.
- Python checks need Playwright and Chromium. Use `CHROMIUM_PATH` to select a browser and `GAME_URL` to choose a running production server. `python3 tests/render.py` saves showroom, chase and cockpit screenshots. Set `LIGHTING=night` for Midnight. `python3 tests/formats.py` exercises protected returns and the performance report. `python3 tests/browser4.py` checks controls, replay, reconnect and reload.
- With Vite running, `python3 tests/arena.py` checks both cameras on the bank, in flight and at landing. It renders eight active trails followed by a synthetic simultaneous crash. `python3 tests/highlights.py` also requires FFmpeg and exports a silent 10-second gameplay clip under `scratch/footage`. Override the development URL with `DEV_URL`.

## Deploy

**Render** is the quickest route. Create a new Blueprint from this repository and it reads [render.yaml](render.yaml). The game is then live at the service's `onrender.com` address. The free plan sleeps after 15 idle minutes and takes about a minute to wake.

Rooms live in the memory of one process, so run exactly one instance. If you add a custom domain, set `PUBLIC_ORIGIN` to it, for example `https://play.example.com`. The server refuses WebSocket connections from any other origin.

**Cloudflare Pages for the site, Render for rooms.** The site and bot matches then open at once while the server sleeps. Create a Pages project from this repository with the build command `npm run build:pages` and the output folder `dist`. In a fork, change `VITE_ROOMS` in [package.json](package.json) to your server's address, and the site address in `site/` and [guide.html](guide.html). On the server set `SITE_ORIGIN` to the Pages address, and it sends visitors there. Deploy both from the same commit, because they share the game rules.

**Any other Node.js host** works with the commands above. Set `HOST=0.0.0.0` and `PUBLIC_ORIGIN`, and allow WebSocket upgrades at `/play`.

**Cloudflare Worker edition.** `npm run build:site` builds a Worker that serves the game and a polling `/play` endpoint. Bind D1 as `DB` with the migration under `drizzle/`. Run `npm run dev` with Node 24 to try it locally with temporary SQLite storage.
