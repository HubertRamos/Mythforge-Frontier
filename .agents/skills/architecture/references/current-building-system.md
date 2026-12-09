# Current Building System — MYTHFORGE FRONTIER

This document records verified project facts from the repository snapshot used to create this skill. Re-check source files before relying on details because the implementation may evolve.

## Technology and architecture
- The game uses TypeScript, React, and Three.js.
- Modular building definitions are in `src/game/building/buildingTypes.ts`.
- Piece dimensions, materials, categories, sockets, and catalog metadata are in `src/game/building/buildingCatalog.ts`.
- Three.js geometry/material creation is in `src/game/building/buildingModels.ts`.
- Placement snapping is in `src/game/building/buildingSnap.ts`.
- Structural integrity is in `src/game/building/structuralIntegrity.ts`.
- Arena showcase blueprints are separated into:
  - `src/game/building/showcaseHouses.ts`
  - `src/game/building/showcaseCastle.ts`
  - `src/game/building/showcaseCommercial.ts`

## Verified dimensions and conventions
From `buildingTypes.ts`:
- `BUILDING_CELL_SIZE = 3.0` meters.
- Standard wall height: `2.6` m.
- Tall wall height: `3.6` m.
- Monumental wall height: `5.2` m.
- Foundation height: `0.65` m.
- Elevated foundation height: `1.3` m.
- Floor thickness: `0.22` m.
- Wall thickness: `0.28` m.
- Standard roof height: `1.45` m.
- Steep roof height: `2.15` m.
- Tall roof height: `2.2` m.
- Wide roof height: `2.4` m.
- Wide steep roof height: `3.2` m.
- Standard snap radius: `2.15` m.

These are current implementation facts, not suggestions to change. Preserve piece dimensions when enlarging a building; grow the architectural composition using additional meaningful modules and volumes.

## Existing modular vocabulary
The current `BuildingPieceId` catalog includes categories for:
- Foundations and structural bases, including octagonal foundations and bastion/plaza variants.
- Walls and facades, including plaster, timber, tall, gabled, storefront, lancet, and battlement variants.
- Doors, gates, windows, and facade openings.
- Roofs, including gable, steep, corner, hip-inner, ridge, eave, conical, pyramid, octagonal, dormer, spire, and cupola forms.
- Floors, stairs, ramps, bridges, balconies, railings, pillars, arches, buttresses, columns, cornices, facade ornaments, chimneys, banners, braziers, lanterns, gargoyles, market stalls, counters, awnings, fountains, and fireplaces.

The type catalog is larger than a fixed 72-piece target. Do not impose an artificial cap on the number of pieces. Reuse available pieces when they fit; add a new piece only when a real architectural need cannot be met by existing vocabulary.

## Snap and geometry rules
- A placed instance stores piece ID, material tier, position, yaw, connections, support metadata, and optional settlement ownership.
- Snap sockets have local positions, local yaw, accepted piece types, support behavior, and rotation mode.
- World placement transforms socket positions using the host piece yaw. Respect the existing local coordinate convention.
- Duplicate/overlap checks exist in the snap system. Do not bypass them to hide a poorly planned assembly.
- Geometry may be cached by piece/model builders. Avoid global geometry edits for a local showcase issue unless the shared model is truly defective and all uses have been considered.

## Showcase references
### Independent houses
`showcaseHouses.ts` contains three separate residential showcase blueprints:
- `casa_1_simples`: an expanded rural residence approximately 12 m × 9 m, with a real interior layout, porch, steps, windows, fireplace, roof, and chimney.
- The file also defines intermediate and sophisticated independent houses. Inspect their complete current blueprints before using them as examples.
- The house builder creates separate `BuildingInstance` records, applies material/accent options, and assigns a settlement/building identity.
- The houses are the approved quality reference when the user says the independent houses look especially detailed and well-crafted. Preserve them unless specifically asked to change them.

### Castle
`showcaseCastle.ts` builds the Royal Citadel as a separate showcase composition using standard-scale modular pieces. Its documented composition includes a gatehouse, curtain walls, towers/bastions, courtyard, cloister/gallery connections, keep/great hall, chapel, stairs, and a multi-tier donjon.
- It is intentionally a large complex assembled from normal-size pieces.
- A complex may be large without turning every adjacent building into one continuous mega-mass. Preserve the distinction between one integrated castle complex and nearby independent buildings.

### Commercial district
`showcaseCommercial.ts` defines a commercial plaza/district with streets, fountain square, multiple establishments, and a covered market pavilion.
- It includes separate functional establishments (bakery/empório, tavern/inn, smithy/armory, merchant guild, arcane apothecary) and a covered market pavilion.
- Preserve independent building identity and circulation between storefronts, market spaces, and public routes.

## What this document does not guarantee
- It does not certify that every current blueprint renders correctly.
- It does not prove roof orientation or stall canopy correctness in the live scene.
- It does not replace inspecting current geometry, sockets, transforms, and the running WebGL scene before making a fix.
- If source code has changed since this document was written, the current source is authoritative.
