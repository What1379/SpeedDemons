# SPEED DEMONS: open-world sprint racing and training

A 3D third-person world (Three.js). Walk around town, then train at the gym or race 100m to 800m in the stadium against bots or other players. On the track, your stride comes from your fingers: alternate **A** and **D** (or ← →), or tap the screen, in a steady rhythm.

## The world
- **Moving around:** WASD or arrows to move, **Shift** to sprint (uses stamina; trained top speed, acceleration and endurance all count), **E** to interact. Drag to turn the camera, scroll to zoom. On phones and tablets: a joystick on the left half, drag on the right to look, plus SPRINT and GO buttons.
- **Stadium** (north of the plaza): a full-size 400m track with stands. The glowing spot at the entrance opens the race menu, and races are run on this track.
- **Gym** (west): six machines. Walk onto a machine's coloured pad to train or upgrade it. The treadmill can also be left on an **AFK run**: no energy cost, 12 Stamina XP a minute times the treadmill tier, and it keeps counting with the tab in the background or the game closed (up to 8 hours a session). Move to stop.
- **Shop** (east): skins and equipment, with premium kits on display outside.
- **Time trials:** *Park Loop* (south) and *City Dash* (around the stadium). Run through the rings for gold, silver or bronze coins.
- **Coins** are scattered around town (+5 each, and they respawn). Joggers do laps of the plaza, park and track.
- **Other players:** when you play on the hosted server, everyone else in town walks around with you in real time.

## Running
- **Faster beat = more speed**, up to 7 steps a second for full top speed. Stepping faster than that adds no speed and burns stamina.
- **Even rhythm matters**: smooth, regular steps run faster and use less stamina than choppy ones.
- **Same key twice = stumble**, and you lose speed.
- **Stamina** drains faster the quicker you tap. Below 25% you start to fade. The HUD estimates how long it lasts at your current pace, so the 400m and 800m need pacing.

The HUD shows your place, time and distance on the left, and in the top-right a minimap of the track with your Acceleration, Strength (top speed), Endurance and remaining stamina.

## Training
| Station | Trains | Mini-game |
|---|---|---|
| 🏃 Treadmill | Stamina | Keep your cadence in a drifting green zone |
| 🚴 Exercise Bike | Stamina | Interval cadence zones that jump every 3.5s |
| 🏋️ Squat Rack | Acceleration | Press when the marker is in the green |
| 🤸 Pull-up Bar | Acceleration | Tap fast to finish reps before gravity wins |
| 💪 Weights | Top Speed | Press when the marker is in the green |
| 🛷 Sprint Sled | Top Speed | Tap fast to drive the sled |

Each session costs 15 ⚡ energy. Energy comes back by racing (+25 per race) and slowly over time (+1 every 20s, even with the game closed), so you need to balance training and racing. Upgrading equipment (Basic → Club → Pro → Elite → Olympic) multiplies the XP you earn at that station, up to ×3.

## Coins & shop
Races pay coins by distance and finishing place, ×1.5 online, plus a bonus for a personal best. Spend them on kits (some glow or leave flame, ice or gold trails) and gym equipment.

Progress is saved in the browser (localStorage).

## Online play
- **Quick match**: joins a race at your chosen distance. It starts 12 seconds after the first runner joins, or as soon as 6 lanes are full. Empty lanes get bots matched to the players' level.
- **Private room**: share the 5-letter code. The host presses START.

The server runs the bots and decides the finishing order.

## Running the server
```
npm install
npm start          # http://localhost:3000
```
Needs Node 18+. `PORT` sets the port. `/health` reports rooms and connections.

If you open `public/index.html` straight from your files, the world, solo races and training work offline (Three.js is in `public/vendor/`). For online play, enter the hosted server's address in the stadium's race menu.

## Files
- `server.js`: Express + Socket.IO server with town presence, matchmaking, rooms, server-side bots and results
- `public/js/sim.js`: running physics and bot AI, shared by browser and server
- `public/js/world.js`: the 3D world (buildings, stadium, collisions, camera, coins, trials, joggers, other players, minimap)
- `public/js/athlete3d.js`: jointed 3D athlete with procedural animation and skins
- `public/js/race.js`: races on the 3D track, chase camera and HUD
- `public/js/training.js`: gym mini-games
- `public/js/draw.js`: track geometry, 2D race minimap, 2D athlete (shop previews, mini-games)
- `public/js/data.js`: skins, stations, economy, saved profile
- `public/js/main.js`: app flow, panels, shop, sound
