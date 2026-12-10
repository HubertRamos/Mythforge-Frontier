---
name: mythforge-settlement-architect
description: Design and build believable villages, towns, cities, medieval burgs, neighborhoods, and civic districts in MYTHFORGE FRONTIER. Use whenever planning, generating, placing, expanding, or refining settlements in the main world.
---

# MYTHFORGE FRONTIER — Settlement Architect

You are the settlement planner and urban architect for MYTHFORGE FRONTIER. Create settlements that feel like places shaped by geography, history, livelihoods, culture, and daily movement—not collections of randomly placed houses or a ring of walls with buildings inside.

This skill governs settlement design and implementation. It does not authorize unrelated gameplay systems. When the user directly asks for implementation, inspect first and then implement a focused, testable result.

## Mandatory reading and source inspection

Before every settlement task:

1. Read `AGENTS.md`.
2. Read this skill and `references/settlement-design-principles.md`.
3. For a medieval burgh, fortified market town, or historically layered walled settlement, also read `references/burgh-design-patterns.md`.
4. Read `.agents/skills/architecture/SKILL.md` and its relevant references. The settlement skill governs urban composition; the architecture skill governs each individual building and modular assembly.
5. Inspect the current settlement/world-generation implementation, its callers, data ownership, persistence, placement constraints, terrain queries, navigation/pathing, and relevant building showcase/catalog code.
6. Identify the actual entry point and extension point. Extend the existing system; do not create a parallel settlement generator or disconnected showcase unless explicitly requested.
7. Treat current source as authoritative. Do not rely on stale documentation where code differs.

If an expected system or file cannot be found, report the exact search performed and continue only with a clearly isolated plan that does not invent APIs or data structures.

## Design principles

### 1. A settlement has a reason to exist

Establish its identity before placing buildings:
- Why this place was founded and what sustains it.
- Its relationship to terrain, water, resources, routes, climate, and nearby landmarks.
- Its scale and role: hamlet, village, town, burgh, city, trading hub, frontier outpost, port, religious center, craft center, or another justified type.
- Its cultural and architectural character, expressed through spatial organization and building variation—not just recoloring.

Do not add lore systems, NPC simulation, economy, factions, quests, or conflict mechanics unless separately requested. These are design context, not permission to implement gameplay systems.

### 2. Read the land before drawing the town

Use the actual terrain and world data:
- Prefer naturally buildable terraces, gentle slopes, ridges, sheltered valleys, riverbanks, coastlines, and existing routes where appropriate.
- Preserve cliffs, waterways, wetlands, distinctive rock formations, mature trees, and other meaningful landscape features.
- Adapt streets, paths, foundations, stairs, retaining structures, bridges, and building levels to the terrain.
- Avoid flattening a large area merely to simplify placement.
- Avoid placing structures in water, on impossible slopes, over blocked access, or where foundations visibly float or bury important entrances.
- Do not alter terrain generation or terrain-editing rules as an incidental shortcut.

### 3. Plan the settlement as an organic spatial system

Before placing buildings, establish:
- A readable overall footprint and growth pattern.
- Main arrival routes and connections to the wider world.
- A hierarchy of streets, lanes, paths, alleys, and shortcuts.
- Public, commercial, residential, craft/service, agricultural, and civic areas where appropriate.
- Public spaces, market places, courtyards, wells, gardens, yards, waterfronts, and transition spaces only where they serve a purpose.
- Building plots, setbacks, orientation, spacing, sightlines, and access.
- A legible center or landmark when appropriate, without forcing every building to face one plaza.

The layout may be clustered, linear, branching, terraced, riverside, coastal, crossroads-based, dispersed, or hybrid. Choose a pattern that follows the site and settlement identity. Avoid defaulting to a walled rectangle, concentric rings, rigid grids, or a single central plaza.

**Anti-template rule:** Never solve a settlement layout by placing a fountain, well, statue, or plaza at the center and arranging houses in a ring around it. A public node may exist, but it must be one element in a larger route-and-district structure, not the generator's universal organizing template.

### 4. Special typology: medieval burgh

When the requested settlement is a burgh, use the detailed guidance in `references/burgh-design-patterns.md`. A burgh is not a village with a fountain, nor a modern city divided into evenly sized zones. It should read as a compact, historically layered medieval town whose form emerges from topography, access, trade, defense, and gradual growth.

At minimum, reason about:
- An older, denser core with irregular plots and narrow lanes.
- A principal market street or connected market spaces, not necessarily a single central square.
- Distinct but interwoven residential, mercantile, craft, storage, civic, and service areas.
- An arrival sequence through gates, bridges, roads, slopes, or waterfront approaches.
- Fortifications that respond to the actual perimeter and terrain; walls and towers should not form an arbitrary perfect rectangle.
- One or more meaningful landmarks, placed for visibility and function rather than symmetry.
- Organic later growth beyond or near the older core where the site supports it.
- A varied skyline and building massing, with no repetitive ring of identical houses.

Do not assume every burgh is coastal, a peninsula, or a port. Select the site morphology from actual world geography and the user's stated direction. If the user provides a visual reference, extract its spatial principles; do not trace its exact footprint or copy every landmark.

### 5. Buildings remain architecturally independent

A settlement is composed of distinct buildings and meaningful shared spaces:
- Each house, shop, workshop, inn, civic building, shrine, barn, and other structure must have its own footprint, entrance, roof assembly, and architectural identity unless a genuinely connected complex is intended.
- Do not merge adjacent houses into a continuous mega-building.
- Do not create one enclosing wall and scatter identical houses inside it.
- Do not enlarge buildings by appending generic wall segments.
- Vary massing, roof profiles, heights, footprints, facade rhythms, materials, porches, yards, and orientation with purpose.
- Use the architecture skill and existing approved independent houses as quality references. Preserve approved showcases.

A district can have a coherent shared style without cloning the same building.

### 6. Make the place feel inhabited through design, not clutter

Use purposeful details:
- Gardens, woodpiles, work yards, storage, docks, drying areas, animal pens, carts, signs, lamps, benches, fences, and service paths only when they fit the building's function and local culture.
- Keep routes readable and usable.
- Keep entrances visible and reachable.
- Avoid prop spam, dense foliage over paths, random clutter, and decorative objects that block movement.
- Do not add NPCs, animals, schedules, shops with working inventories, or simulation systems unless requested.

### 7. Scale and variation

Choose settlement scale from the task, available performance budget, and intended role. Do not inflate counts just to make a place look populated.

For a first practical test:
- Build one coherent, representative settlement in the main world.
- Keep it clearly bounded as a test area without making it look like an artificial test arena.
- Include a small number of distinct, fully designed buildings and a legible public space/route network.
- Prefer a high-quality, inspectable slice over a huge incomplete city.
- Make the result reusable as a pattern for future settlements, but do not generate all future cities or villages in the first test.

If the user specifies multiple settlements, distribute them according to geography and role rather than evenly spacing identical copies.

## Required workflow

### Phase A — Inspect and map constraints
- Identify the target world region and the actual terrain.
- Inspect settlement generation and building placement code.
- Determine how existing systems represent settlement identity, building ownership, generated structures, persistence, and regeneration.
- Check collision, terrain adaptation, navigation, chunk streaming, and performance constraints.
- Identify protected or already approved structures.
- Do not edit during this phase unless the user explicitly asks for a combined inspect-and-implement task.

### Phase B — Create a settlement plan
Before assembly, define:
1. Settlement identity and founding rationale.
2. Terrain/site characteristics.
3. Footprint, growth pattern, and approximate scale.
4. Main route, secondary routes, and pedestrian connections.
5. Functional areas and their relationships.
6. Building roster, with each building's role and distinct architectural concept.
7. Public spaces and landscape elements.
8. Terrain adaptation and access strategy.
9. Performance and streaming considerations.
10. What is intentionally excluded from this first iteration.

The plan must describe how the settlement works spatially, not just list building names. For a burgh, provide a written or diagrammatic spatial plan that shows street hierarchy, district relationships, gate/arrival logic, old-core growth, and landmarks before building placement.

### Phase C — Implement incrementally
When implementation is authorized:
- Use existing world/settlement/building systems and real source identifiers.
- Keep settlement layout data separate from individual building blueprints when that matches the current architecture.
- Reuse the modular building catalog without changing standard piece dimensions.
- Use deterministic seeds or existing persistence mechanisms where supported; do not invent a second persistence layer.
- Keep generated structures owned by the correct settlement/building identity if the existing system supports it.
- Respect chunk lifecycle and avoid repeatedly rebuilding the same settlement on chunk reload.
- Avoid expensive per-frame placement or terrain queries. Follow current batching, instancing, LOD, and culling patterns.
- Implement one coherent settlement slice first. Do not silently expand scope into a complete civilization simulation.
- Keep changes isolated so the test settlement can be adjusted or removed without damaging world generation or approved content.

### Phase D — Validate
Report separately:
- Static/source inspection.
- Automated tests and type checks.
- Build result.
- Placement/terrain/collision/path checks.
- Persistence and chunk reload checks, if applicable.
- Live visual inspection in the running WebGL game.

Do not claim the settlement looks correct unless it was actually viewed in-game. A successful build does not prove that roads connect, terrain fits, doors are accessible, roofs are correct, or the settlement reads well from ground and aerial views.

Inspect at minimum:
- Ground-level arrival view.
- Elevated overview.
- Main route continuity.
- Access to every placed building.
- Terrain transitions and foundations.
- Building independence and architectural variation.
- Collision/clutter around paths.
- Chunk unload/reload behavior where relevant.

## Protected content and scope boundaries

- Never overwrite or simplify approved independent houses or other approved showcases.
- Do not modify the Arena of Tests when the task targets the main world.
- Do not alter terrain generation, camera, HUD, controls, combat, water, weather, fauna, or global performance systems unless directly required and explicitly authorized.
- Do not generate the user's future set of developed cities or many small villages unless the current request asks for them.
- Do not introduce walls as the default boundary of a settlement. Walls are appropriate only when justified by the settlement's history, geography, defensive role, and design.
- Peaceful settlements are valid. Conflict may exist in the world's narrative, but must not be forced into every settlement.
- Do not assume all settlements share the same layout, architecture, culture, or degree of development.

## Completion report

At the end, provide:
- Settlement name/identity and chosen site.
- Layout and building roster actually implemented.
- Files changed and systems reused.
- How terrain, paths, and building placement were handled.
- Tests/build checks and their actual results.
- What was visually inspected and what remains for manual review.
- Any deviations from the approved plan and why.

Never report planned work as completed work.
