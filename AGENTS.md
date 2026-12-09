# MYTHFORGE FRONTIER — Agent Instructions

## Project-wide rules
- Preserve the existing game architecture, systems, assets, data, controls, and player-facing behavior unless the task explicitly asks to change them.
- Before changing code, inspect the relevant implementation and its callers. Prefer focused changes over rewrites.
- Follow the project's established TypeScript, React, and Three.js patterns. Do not introduce a parallel system when an existing one can be extended safely.
- Do not claim that gameplay, WebGL rendering, visual quality, or browser behavior was validated unless it was actually run and observed. Distinguish static tests/build/type checks from manual in-browser validation.
- Keep work scoped to the user's current request. Do not add adjacent gameplay systems or speculative features.
- The voxel terrain is editable, but player construction uses modular 3D building pieces; do not turn building into Minecraft-style block placement.

## Architecture and construction tasks
When a task involves designing, generating, assembling, enlarging, refining, or debugging buildings, roofs, market stalls, castles, settlements, or urban layouts:
1. Read `.agents/skills/architecture/SKILL.md` before planning or editing.
2. Read only the supporting reference documents relevant to the task, as directed by that skill.
3. Inspect the current building catalog, dimensions, socket definitions, model geometry, and showcase blueprints before proposing implementation changes.
4. Treat approved independent showcase houses as quality references. Do not degrade or overwrite them while improving a separate complex.
5. Plan architectural composition before assembly. Never enlarge a building by merely appending generic wall segments or repeating the same module.
6. Preserve standard piece dimensions and snap conventions unless the user explicitly requests a piece redesign.
7. Validate roof orientation, pivots, sockets, ridge/eave relationships, and visible surfaces before considering a roof assembly complete.
8. For visual changes, report what was actually inspected and what still requires manual visual review in the running game.

The architecture skill is project guidance, not permission to modify the game. Apply it only when relevant to the user's request.
