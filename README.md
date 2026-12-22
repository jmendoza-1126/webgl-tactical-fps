# Sandline Tactical (WebGL Tactical FPS)

An incomplete 3D browser-based 5v5 tactical FPS built with **Vite**, **TypeScript**, and **Three.js**. This repository is **source code only** and does not include any third-party 3D `.glb` assets.

## Engineering Highlights
- **Integrated-GPU Performance Budget:** Caps `devicePixelRatio` (`<= 1.25`), disables runtime shadow maps and expensive post-processing, shares geometries/materials across entities, and uses zero-GC object pools (`ObjectPools.ts`) for tracers, shell casings, impact decals, and puffs.
- **GLTF Loading & Normalization Pipeline:** Reads `public/models/manifest.json` to load external map, character, and weapon `.glb` assets with automatic bounding-box scaling/grounding, mipmapped anisotropic textures, and procedural fallback meshes when weapon `.glb` files are absent.
- **Triangle-Mesh Raycast Physics:** Spatial-hash triangle-mesh collision (`Physics.ts`) with a 5-point foot ray bundle, 3-height radial wall sliding, and slope-aligned ground normals (`0.45m` step-up).
- **1-to-1 Top-Down Radar Projection:** Generates the circular radar minimap directly from an orthographic top-down projection of the loaded map geometry (`RadarRenderer.ts`).
- **Procedural Web Audio:** Synthesizes layered weapon fire, suppressed fire, shell clinks, multi-variant surface footsteps (`sand`, `flagstone`, `tunnel`, `wood`, `metal`) with 3D attenuation/panning, radio chirps, and breach-charge ticks (`SoundEngine.ts`).
- **Match Loop & UI:** Includes round-start freeze time, an equipment buy menu (`B`), team selection (`M`), scoreboard (`Tab`), radio feed/commands (`Z`/`X`/`C`), and multi-mode spectator camera (`LMB`/`RMB`/`Space`).

## Current Status (Work in Progress)
This project is **incomplete**. Ongoing work focuses on:
- Fixing robotic bot AI pacing, pathfinding/navigation smoothness across tight doorways and ramps, and team coordination (`NavGraph.ts`, `BotController.ts`, `TacticalDirector.ts`).
- Refining articulated character limb animations and third-person weapon rigging (`CharacterRig.ts`).
- Polishing first-person weapon deploy, reload, and recoil animations (`ViewmodelBuilder.ts`).

## Local Setup
1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the local dev server (binds strictly to `127.0.0.1:5173`; no external ports or backend server):
   ```bash
   npm run dev
   ```
3. **Supplying Local 3D Assets (Optional / Required for GLTF Map & Characters):**
   Copy `public/models/manifest.example.json` to `public/models/manifest.json` and place your own original or CC0 `.glb` files in `public/models/` matching the filenames and node keys in `manifest.json`:
   ```json
   {
     "map": "map.glb",
     "characters": "characters.glb",
     "characterNodes": {
       "DEFENDER_01": "defender_01",
       "DEFENDER_02": "defender_02",
       "DEFENDER_03": "defender_03",
       "DEFENDER_04": "defender_04",
       "ATTACKER_01": "attacker_01",
       "ATTACKER_02": "attacker_02",
       "ATTACKER_03": "attacker_03",
       "ATTACKER_04": "attacker_04"
     },
     "weapons": []
   }
   ```
4. Build for production:
   ```bash
   npm run build
   ```
