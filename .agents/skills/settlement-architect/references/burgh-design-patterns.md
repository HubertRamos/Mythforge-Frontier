# Medieval Burgh Design Patterns — MYTHFORGE FRONTIER

This reference is used with `.agents/skills/settlement-architect/SKILL.md` and `settlement-design-principles.md`. It defines a design grammar for a medieval burgh: a compact, layered town whose street pattern, plots, landmarks, defenses, and districts express its site and accumulated history.

This is not a fixed blueprint. Do not reproduce the same town plan at every location.

## 1. What makes it a burgh

A burgh should read as a substantial medieval town with a recognizable civic and mercantile life, not merely a hamlet with a palisade or a collection of houses around a fountain.

Its identity comes from the relationship between:
- An older, denser urban core.
- A connected but irregular street and lane network.
- Market activity and specialist trades.
- Residential plots of different sizes and status.
- Civic, religious, administrative, or communal landmarks appropriate to its culture.
- Defensible approaches and fortifications when justified.
- Later accretions and peripheral growth.

A burgh may be inland, riverside, coastal, on a peninsula, at a crossing, on a slope, or beside a strategic route. Never assume a harbor or peninsula unless the selected world site supports it.

## 2. Read the site and its constraints first

Before drawing the plan, map:
- Natural barriers and buildable ground.
- Water access, if any, including safe landing and working shoreline.
- Existing roads, bridges, passes, river crossings, and approaches.
- Elevation changes, terraces, ridges, cliffs, and drainage.
- Views and defensive high points.
- Nearby resources and the likely reason the settlement formed there.

Choose a site because it explains the town's existence and gives it a coherent spatial structure. Do not choose a location solely because it is flat or convenient for the generator.

## 3. Build the urban plan from movement and growth

Design the route network before distributing building footprints.

A plausible burgh may include:
- One principal approach road leading to a gate, bridge, landing, or market street.
- A main street that bends or changes width in response to terrain and older plots.
- Secondary lanes connecting residential clusters, yards, workshops, and civic spaces.
- Short alleys and passages that connect blocks without making a rigid grid.
- Small widened junctions and market pockets rather than one oversized central plaza.
- Service routes to storage, workshops, stables, yards, docks, or outer fields.

Avoid radial plans where every route converges on a single fountain or circular plaza. Avoid evenly spaced rings, uniform blocks, and identical plots.

The route structure should be legible from an elevated view but feel organic at ground level.

## 4. Layer the town into interrelated areas

Use functional areas as overlapping tendencies, not isolated modern zoning districts. Their placement should follow streets, access, terrain, and the town's history.

Possible areas:
- **Old core:** tight, irregular plots, narrow lanes, older and sometimes rebuilt structures, small courtyards, mixed uses.
- **Market street / market pockets:** shops, stalls, inns, workshops, storage, and public frontage near important movement routes.
- **Residential lanes:** varied homes, modest yards, shared passages, and occasional small greens.
- **Craft and service edge:** noisier or hazardous workshops, timber/stone yards, storehouses, stables, and practical access.
- **Civic or landmark precinct:** a hall, keep, chapel, guild building, tower, or other culturally appropriate structure with a meaningful position.
- **Gate and defensive edge:** gatehouses, towers, wall walks, and controlled approaches fitted to terrain.
- **Later growth:** buildings outside or near the original enclosure, along roads, slopes, waterfronts, or usable terraces, where the settlement's history supports it.

Do not force every category into a small test burgh. Select only what the scale and site can support.

## 5. Fortifications must explain the perimeter

If the burgh is fortified:
- Trace defenses around defensible terrain and the actual developed footprint.
- Use topography, water, cliffs, ridges, and existing barriers where appropriate.
- Vary wall direction and elevation to follow the site; avoid a perfect rectangle unless the geography and history specifically justify it.
- Place gates where roads and terrain naturally bring people to the town.
- Give towers a defensive or visual purpose: corners, bends, gates, vulnerable approaches, or commanding points.
- Keep gates connected to real streets; do not let walls sever the town's movement network.
- Include believable transitions between dense buildings and the defensive edge.
- Do not place a wall around every district or use fortifications as a substitute for urban structure.

A fortified burgh can have an older inner defensive line and later outer growth, but only introduce multiple rings if the scale and story support them.

## 6. Landmarks and public space

A burgh needs recognizable landmarks, but not one compulsory center.

Possible landmarks include:
- Market cross, modest market square, guildhall, town hall, keep, gatehouse, watchtower, chapel, shrine, bridge, harbor crane, or fountain.
- Several smaller public nodes along the street network.
- A prominent building on a rise, at a gate, beside a bridge, or overlooking a market route.

Rules:
- A fountain or well is optional, never the automatic organizing center.
- Do not place every house facing one landmark.
- Do not arrange houses in a circular ring around a monument.
- Public spaces should emerge at route junctions, market frontages, landings, or civic thresholds.
- Keep landmarks proportionate; one dominant structure and several secondary markers usually read better than many competing monuments.

## 7. Building plots and architecture

Create a varied plot structure:
- Narrow frontages and deeper plots along important streets.
- Larger compounds for inns, guilds, civic buildings, storehouses, or wealthy residences.
- Small irregular plots in the older core.
- More generous yards toward the edge or near craft/service uses.
- Buildings that meet or nearly meet along selected street frontages, interspersed with passages, courtyards, and setbacks.

Each building remains a deliberately designed architectural object:
- Distinct footprint, entrance, roof, volume composition, and function.
- Variation in height, age, condition, roofline, facade rhythm, and materials.
- Connected buildings only when a genuine row, courtyard complex, or shared structure is architecturally intended.
- No mass cloning with only color changes.
- No generic wall stuffing to simulate density.

Density should come from plot relationships and street frontage, not from indiscriminately shrinking gaps or stacking houses.

## 8. Waterfronts, if the site has water

When a burgh is genuinely coastal or riverside:
- Treat the water edge as a working interface, not a decorative moat.
- Place landing stages, piers, ramps, quays, warehouses, workshops, and market access where boats and carts can reach them.
- Connect waterfront work areas to storage and trade routes.
- Vary the shoreline and preserve natural coves, rocks, and shallow areas.
- Do not put every building directly on the water.
- Avoid a perfectly continuous quay if the natural shore is irregular.

If the site has no useful water access, do not invent a harbor.

## 9. Visual composition and silhouette

From an elevated view, the burgh should have:
- A readable footprint shaped by the terrain.
- A varied roofscape rather than a uniform carpet of identical roofs.
- A clear hierarchy between landmark buildings, merchant structures, houses, workshops, and service buildings.
- Distinct street corridors and small open spaces.
- A coherent defensive silhouette if fortified.
- Natural transitions to the surrounding landscape.

From ground level, it should have:
- Streets that bend, narrow, widen, and reveal spaces progressively.
- Visible entrances and purposeful frontages.
- A sense of enclosure in some lanes and openness at selected nodes.
- Buildings with believable scale and distinct character.

## 10. First burgh implementation test

For the first test, prioritize a coherent, inspectable portion of the burgh rather than maximizing the building count.

Before implementation, produce a spatial plan that identifies:
1. The actual site and why it suits the burgh.
2. The founding/functional premise.
3. The older core and its approximate footprint.
4. The main approach and street hierarchy.
5. Market location(s) and how they connect to routes.
6. Residential and craft/service clusters.
7. Landmark placement and purpose.
8. Defensive perimeter, gates, and towers if justified.
9. Building roster with distinct architectural concepts.
10. Areas intentionally left open for future expansion.

Only after this plan is coherent should individual building blueprints and placement be implemented.

## 11. Explicit anti-patterns

Reject these outcomes:
- Every house arranged around one central fountain, well, statue, or plaza.
- A circular or radial house ring used as the default layout.
- A walled rectangle with identical buildings scattered inside.
- A rigid grid imposed without regard to terrain or history.
- A city made dense only by shrinking every gap.
- Repeated house prefabs with recolored materials.
- A landmark placed at the exact geometric center merely to make the layout symmetrical.
- Roads that terminate at buildings, walls, or inaccessible terrain.
- Waterfront props without functional street and storage connections.

If a generated layout exhibits one of these patterns, revise the urban plan rather than decorating the same flawed arrangement.
