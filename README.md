# Cannon Cove

An original Caribbean pirate naval battle for 2–4 captains. Hide your fleet among reef islands, then take turns firing cannonballs, broadsides and spyglasses at rival seas. Last hull afloat takes the treasure.

- **3D sea** built with three.js, its waves and foam sculpted in 3D Builds, with live reflections: ships, islands, cannon fire, splashes, explosions, fires and sinking wrecks.
- **Sound and music**: cannon booms, whistles, splashes, wood cracks, ocean ambience, steel‑drum jingles and an original orchestral soundtrack. Toggle both from the header, or from the menu button during a game.
- **Online lobbies, no login**: host a cove (listed or invite‑only), share the link or 5‑letter code, and anyone can join. Practice against AI captains offline.
- **Made for phones first**: the board fills the screen and the few controls sit around it, upright or on its side, on phones, foldables (it follows the screen when you fold it), tablets and computers. Drag ships with a finger, slide to aim, tap to fire. Added to the home screen it opens without the browser's bars.
- **Built for 60 frames per second**: the sea is drawn in a few batches, and its sharpness adjusts by itself to what each device can keep up with. Add `?fps` to the address for a small meter, or `?q=0` (sharpest) to `?q=4` (lightest) to fix the level.
- Falls back to a 2D board when WebGL isn't available. Every cell stays reachable by keyboard and screen reader.

## How online play works

There is no game server. Each browser connects to two free public MQTT‑over‑WebSocket brokers (EMQX and HiveMQ) at once and keeps them in sync. Lobbies and moves are shared under the `cannoncove-v1/` topic prefix, and each client replays the battle from the shared shot lists, so every client agrees on the result.

Public brokers have no uptime guarantee, and anyone technical could read the traffic (including fleet positions). It's fine for casual games with friends.

To use your own broker, set `window.CC_BROKERS = ['wss://your-broker:8884/mqtt']` before the main script.

## Run locally

Any static file server works:

```bash
python3 -m http.server 8080
```

Then open http://localhost:8080.

## Files

| Path | What |
| --- | --- |
| `index.html` | Game, UI, rules, AI captains, networking, audio |
| `sea3d.js` | 3D sea (three.js bundle) |
| `models/` | Blender ships and rowboat (`fleet.js`, `rowboat.js`), kraken and fort (`extras.js`), islands and props (`cove.js`): glTF packs stored as base64 so any host serves them |
| `sfx/`, `music/` | Sound effects and music (MP3) |
| `video/` | Home-page animation, rendered in Blender |
| `tools/` | Blender scripts that build the boats (`boats.py`), export the game models (`gameships.py`) and make the kraken, fort and chest (`extras.py`). `sea/` holds the sea tile as 3D Builds parts and bakes it into `art/sea-*.webp`. `music/` holds the score: `samples.py` and `choir.py` index the instruments, `score.py` plays and mixes it |
| `art/` | 2D sprites for the no‑WebGL fallback, the water textures and the app icons (`manifest.webmanifest`) |
| `src/` | Source of `sea3d.js`. Rebuild with `npm install && npm run build` in `src/` |

## Credits

Third‑party assets are CC0 (public domain) unless noted:

- 3D props and island pieces: Kenney, *Pirate Kit* (kenney.nl).
- Sound effects: OpenGameArt packs *Battle at Sea*, *Cannon Fire*, *Ocean Splash*, *Explosion Somewhere Far*, *Sea and River Wave Sounds*, *Fire Crackling*, *Coin Splash*, *Pleasing Bell*, *qubodup Impact*, wooden crack hits and seagull ambience. Kenney's *Interface Sounds*, *RPG Audio* and *Music Jingles* (steel drums).
- Music: an original theme in G minor for orchestra, choir and drums, written for Cannon Cove in `tools/music/`. Instruments: *VSCO 2 Community Edition* by Versilian Studios (CC0). Choir: *Fluid R3* sound font, © 2000–2002, 2008 Frank Wen (MIT licence).

Ships, the sea, the game design and all code are original to Cannon Cove.
