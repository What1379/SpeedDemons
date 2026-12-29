# SPEED DEMONS: tap-to-sprint racing and training

Race 100m, 200m, 400m or 800m against bots or other players. Your stride comes from your fingers: alternate **A** and **D** (or ← →), or tap the screen, in a steady rhythm. Between races, train your athlete in the gym.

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

If you open `public/index.html` straight from your files, solo races and training work offline. For online play, enter the hosted server's address on the race screen.

## Files
- `server.js`: Express + Socket.IO server with matchmaking, rooms, server-side bots and results
- `public/js/sim.js`: running physics and bot AI, shared by browser and server
- `public/js/race.js`: race loop, track view and HUD
- `public/js/training.js`: gym mini-games
- `public/js/draw.js`: athlete figure (IK-posed), minimap
- `public/js/data.js`: skins, stations, economy, saved profile
- `public/js/main.js`: screens, shop, gym, sound
