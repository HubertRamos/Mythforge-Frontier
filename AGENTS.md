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
2. For villages, towns, cities, neighborhoods, or settlement layouts, also read `.agents/skills/settlement-architect/SKILL.md` and its relevant references.
3. For a burgh or medieval fortified town, also read `.agents/skills/settlement-architect/references/burgh-design-patterns.md`.
4. Read only the supporting reference documents relevant to the task, as directed by the applicable skill.
5. Inspect the current building catalog, dimensions, socket definitions, model geometry, showcase blueprints, and—when relevant—the current settlement/world-generation implementation before proposing implementation changes.
6. Treat approved independent showcase houses as quality references. Do not degrade or overwrite them while improving a separate complex.
7. Plan architectural composition before assembly. Never enlarge a building by merely appending generic wall segments or repeating the same module.
8. Preserve standard piece dimensions and snap conventions unless the user explicitly requests a piece redesign.
9. Validate roof orientation, pivots, sockets, ridge/eave relationships, and visible surfaces before considering a roof assembly complete.
10. For settlements, make layout respond to actual terrain, routes, and site identity. Do not default to a walled rectangle, rigid grid, or one central plaza.
11. For visual changes, report what was actually inspected and what still requires manual visual review in the running game.

The architecture and settlement skills are project guidance, not permission to modify the game by themselves. Apply them only when relevant to the user's request.
