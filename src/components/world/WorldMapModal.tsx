import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StarterQuestHudView, WorldQuestMapMarker } from '../../game/core/types';
import { WORLD_HALF_SIZE, WORLD_SIZE } from '../../game/world/worldConfig';
import {
  MAP_CELL_SIZE,
  MAP_GRID_DIM,
  MAP_MARKER_CATEGORIES,
  MAP_MARKER_CATEGORY_BY_ID,
  MapExplorationStats,
  MapLayerMode,
  MapMarker,
  MapMarkerCategory,
  MapPlayerTelemetry,
  SURFACE_CARTOGRAPHY_RES,
  WorldMapSystem,
} from '../../game/world/worldMapSystem';

export interface WorldMapModalProps {
  open: boolean;
  mapSystem: WorldMapSystem | null;
  telemetry: MapPlayerTelemetry;
  stats: MapExplorationStats;
  markers: readonly MapMarker[];
  questMarkers?: readonly WorldQuestMapMarker[];
  starterQuest?: StarterQuestHudView | null;
  initialLayer?: MapLayerMode;
  onClose: () => void;
  onCreateMarker: (input: {
    name: string;
    category: MapMarkerCategory;
    layer: MapLayerMode;
    x: number;
    y: number;
    z: number;
  }) => void;
  onRenameMarker: (id: string, name: string) => void;
  onUpdateMarkerCategory: (id: string, category: MapMarkerCategory) => void;
  onDeleteMarker: (id: string) => void;
}

const LAYER_COLORS: Record<string, string> = {
  superficial: '#d97706',
  intermediaria: '#60a5fa',
  profunda: '#22d3ee',
  abissal: '#a78bfa',
};

export const WorldMapModal: React.FC<WorldMapModalProps> = ({
  open,
  mapSystem,
  telemetry,
  stats,
  markers,
  questMarkers = [],
  starterQuest = null,
  initialLayer,
  onClose,
  onCreateMarker,
  onRenameMarker,
  onUpdateMarkerCategory,
  onDeleteMarker,
}) => {
  const [layer, setLayer] = useState<MapLayerMode>(
    initialLayer ?? (telemetry.isUnderground ? 'subterranean' : 'surface'),
  );
  const [viewCenter, setViewCenter] = useState<{ x: number; z: number }>({
    x: 0,
    z: 0,
  });
  const [zoom, setZoom] = useState<number>(1.0); // 1.0 = whole 8192m square world fits 1:1
  const [canvasLayoutRev, setCanvasLayoutRev] = useState(0);
  const [hoverWorld, setHoverWorld] = useState<{ x: number; z: number } | null>(null);
  const [targetCoords, setTargetCoords] = useState<{ x: number; y: number; z: number }>({
    x: Math.round(telemetry.x),
    y: Math.round(telemetry.y),
    z: Math.round(telemetry.z),
  });
  const [markerName, setMarkerName] = useState('');
  const [markerCategory, setMarkerCategory] = useState<MapMarkerCategory>('exploration');
  const [editingMarkerId, setEditingMarkerId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenSurfaceRef = useRef<{
    seed: string;
    canvas: HTMLCanvasElement;
  } | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
  }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
  });

  // Keep canvas square backing resolution synced cleanly on window/layout resize
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(() => {
      setCanvasLayoutRev((v) => v + 1);
    });
    obs.observe(canvas);
    return () => obs.disconnect();
  }, [open]);

  // Sync default layer & 1:1 full-world framing when modal transitions from closed -> open
  const prevOpenRef = useRef(false);
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      const nextLayer: MapLayerMode =
        initialLayer ?? (telemetry.isUnderground ? 'subterranean' : 'surface');
      setLayer(nextLayer);
      if (nextLayer === 'subterranean') {
        setViewCenter({ x: telemetry.x, z: telemetry.z });
        setZoom(4.5);
      } else {
        setViewCenter({ x: 0, z: 0 });
        setZoom(1.0);
      }
      setTargetCoords({
        x: Math.round(telemetry.x),
        y: Math.round(telemetry.y),
        z: Math.round(telemetry.z),
      });
      setEditingMarkerId(null);
      setSelectedMarkerId(null);
    }
    prevOpenRef.current = open;
  }, [open, initialLayer, telemetry.isUnderground, telemetry.x, telemetry.y, telemetry.z]);

  const discoveredSub = useMemo(() => {
    if (!open || !mapSystem) return null;
    void stats; // triggers refresh when exploration grows
    return mapSystem.getDiscoveredSubterraneanSnapshot();
  }, [open, mapSystem, stats]);

  const discoveredSurfaceEntrances = useMemo(() => {
    if (!open || !mapSystem) return [];
    void stats;
    return mapSystem.getDiscoveredEntrancesForSurface();
  }, [open, mapSystem, stats]);

  const discoveredCivs = useMemo(() => {
    if (!open || !mapSystem) return null;
    void stats;
    return mapSystem.getDiscoveredCivilizationSnapshot();
  }, [open, mapSystem, stats]);

  const getSurfaceCanvas = useCallback((): HTMLCanvasElement | null => {
    if (!mapSystem) return null;
    const seed = mapSystem.world.getSeed();
    if (offscreenSurfaceRef.current && offscreenSurfaceRef.current.seed === seed) {
      return offscreenSurfaceRef.current.canvas;
    }
    const rgba = mapSystem.getSurfaceCartographyBuffer();
    const off = document.createElement('canvas');
    off.width = SURFACE_CARTOGRAPHY_RES;
    off.height = SURFACE_CARTOGRAPHY_RES;
    const ctx = off.getContext('2d');
    if (ctx) {
      const img = ctx.createImageData(SURFACE_CARTOGRAPHY_RES, SURFACE_CARTOGRAPHY_RES);
      img.data.set(rgba);
      ctx.putImageData(img, 0, 0);
    }
    offscreenSurfaceRef.current = { seed, canvas: off };
    return off;
  }, [mapSystem]);

  const worldToScreen = useCallback(
    (wx: number, wz: number, width: number, height: number) => {
      const baseScale = Math.min(width, height) / WORLD_SIZE;
      const pxPerMeter = baseScale * zoom;
      return {
        sx: width * 0.5 + (wx - viewCenter.x) * pxPerMeter,
        sy: height * 0.5 + (wz - viewCenter.z) * pxPerMeter,
        pxPerMeter,
      };
    },
    [viewCenter.x, viewCenter.z, zoom],
  );

  const screenToWorld = useCallback(
    (sx: number, sy: number, width: number, height: number) => {
      const baseScale = Math.min(width, height) / WORLD_SIZE;
      const pxPerMeter = baseScale * zoom;
      return {
        wx: viewCenter.x + (sx - width * 0.5) / pxPerMeter,
        wz: viewCenter.z + (sy - height * 0.5) / pxPerMeter,
      };
    },
    [viewCenter.x, viewCenter.z, zoom],
  );

  // Main cartographic canvas render
  useEffect(() => {
    if (!open || !mapSystem) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const side = Math.max(240, Math.round(Math.min(rect.width, rect.height)));
    const cssW = side;
    const cssH = side;
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Background
    ctx.fillStyle = layer === 'surface' ? '#070b12' : '#06090f';
    ctx.fillRect(0, 0, cssW, cssH);

    const origin = worldToScreen(-WORLD_HALF_SIZE, -WORLD_HALF_SIZE, cssW, cssH);
    const worldPx = WORLD_SIZE * origin.pxPerMeter;
    const cellPx = MAP_CELL_SIZE * origin.pxPerMeter;

    // 2. Base cartographic terrain or subterranean slate
    if (layer === 'surface') {
      const surfCanvas = getSurfaceCanvas();
      if (surfCanvas) {
        ctx.imageSmoothingEnabled = zoom < 4;
        ctx.drawImage(surfCanvas, origin.sx, origin.sy, worldPx, worldPx);
      }

      // Draw progressive Fog of War over unexplored cells
      const minVisCx = Math.max(
        0,
        WorldMapSystem.worldToCell(
          viewCenter.x - (cssW * 0.5) / origin.pxPerMeter - MAP_CELL_SIZE,
        ),
      );
      const maxVisCx = Math.min(
        MAP_GRID_DIM - 1,
        WorldMapSystem.worldToCell(
          viewCenter.x + (cssW * 0.5) / origin.pxPerMeter + MAP_CELL_SIZE,
        ),
      );
      const minVisCz = Math.max(
        0,
        WorldMapSystem.worldToCell(
          viewCenter.z - (cssH * 0.5) / origin.pxPerMeter - MAP_CELL_SIZE,
        ),
      );
      const maxVisCz = Math.min(
        MAP_GRID_DIM - 1,
        WorldMapSystem.worldToCell(
          viewCenter.z + (cssH * 0.5) / origin.pxPerMeter + MAP_CELL_SIZE,
        ),
      );

      ctx.fillStyle = '#070b11';
      for (let cz = minVisCz; cz <= maxVisCz; cz++) {
        const y0 = origin.sy + cz * cellPx;
        let runStart = -1;
        for (let cx = minVisCx; cx <= maxVisCx + 1; cx++) {
          const unexplored = cx <= maxVisCx && !mapSystem.isSurfaceCellExplored(cx, cz);
          if (unexplored && runStart === -1) {
            runStart = cx;
          } else if (!unexplored && runStart !== -1) {
            const x0 = origin.sx + runStart * cellPx;
            const w = (cx - runStart) * cellPx + 0.6;
            ctx.fillRect(x0, y0, w, cellPx + 0.6);
            runStart = -1;
          }
        }
      }

      // Draw continent names only when their center or explored cells are visible
      ctx.font = '700 12px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const cont of mapSystem.world.getContinents()) {
        if (!mapSystem.isSurfacePointExplored(cont.centerX, cont.centerZ)) continue;
        const pt = worldToScreen(cont.centerX, cont.centerZ, cssW, cssH);
        ctx.fillStyle = 'rgba(8, 12, 18, 0.72)';
        ctx.fillText(cont.name.toUpperCase(), pt.sx + 1, pt.sy + 1);
        ctx.fillStyle = '#f4d799';
        ctx.fillText(cont.name.toUpperCase(), pt.sx, pt.sy);
      }

      // Draw discovered organic civilization territories & settlements (strictly gated by fog-of-war)
      if (discoveredCivs && discoveredCivs.territories.length > 0) {
        const societyColor = new Map<string, string>();
        for (const s of discoveredCivs.societies) {
          societyColor.set(s.id, s.culturalIdentity.mapColorHex);
        }

        for (const ter of discoveredCivs.territories) {
          const hex = societyColor.get(ter.ownerSocietyId) ?? '#eab308';
          const sectors = ter.sectorRadii;
          if (sectors.length === 0) continue;

          ctx.save();
          ctx.beginPath();
          for (let i = 0; i < sectors.length; i++) {
            const ang = (i / sectors.length) * Math.PI * 2;
            const wx = ter.anchorX + Math.cos(ang) * sectors[i];
            const wz = ter.anchorZ + Math.sin(ang) * sectors[i];
            const pt = worldToScreen(wx, wz, cssW, cssH);
            if (i === 0) ctx.moveTo(pt.sx, pt.sy);
            else ctx.lineTo(pt.sx, pt.sy);
          }
          ctx.closePath();

          ctx.fillStyle = `${hex}22`;
          ctx.fill();
          ctx.strokeStyle = ter.occupationType === 'contested' ? '#f87171' : `${hex}aa`;
          ctx.lineWidth = ter.occupationType === 'core' ? 1.8 : 1.4;
          if (ter.occupationType === 'contested' || ter.occupationType === 'temporary_presence') {
            ctx.setLineDash([5, 4]);
          }
          ctx.stroke();
          ctx.restore();
        }

        for (const st of discoveredCivs.settlements) {
          if (!mapSystem.isSurfacePointExplored(st.x, st.z)) continue;
          const pt = worldToScreen(st.x, st.z, cssW, cssH);
          const hex = societyColor.get(st.societyId) ?? '#f4d799';

          ctx.save();
          ctx.fillStyle = '#0b1119';
          ctx.strokeStyle = hex;
          ctx.lineWidth = 2;
          if (st.scale === 'city' || st.scale === 'administrative_center') {
            ctx.fillRect(pt.sx - 5.5, pt.sy - 5.5, 11, 11);
            ctx.strokeRect(pt.sx - 5.5, pt.sy - 5.5, 11, 11);
          } else if (st.scale === 'fortress') {
            ctx.beginPath();
            ctx.moveTo(pt.sx, pt.sy - 6.5);
            ctx.lineTo(pt.sx + 6.5, pt.sy);
            ctx.lineTo(pt.sx, pt.sy + 6.5);
            ctx.lineTo(pt.sx - 6.5, pt.sy);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.beginPath();
            ctx.arc(pt.sx, pt.sy, st.scale === 'camp' ? 3.5 : 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }

          ctx.font = '600 10px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillStyle = 'rgba(8, 12, 18, 0.88)';
          ctx.fillText(st.name, pt.sx + 1, pt.sy - 8);
          ctx.fillStyle = '#f8fafc';
          ctx.fillText(st.name, pt.sx, pt.sy - 9);
          ctx.restore();
        }
      }

      // Draw discovered cave entrances on surface map
      for (const ent of discoveredSurfaceEntrances) {
        const pt = worldToScreen(ent.mouthX, ent.mouthZ, cssW, cssH);
        ctx.fillStyle = '#0b1119';
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, 5.5, Math.PI, 0);
        ctx.lineTo(pt.sx + 5.5, pt.sy + 4);
        ctx.lineTo(pt.sx - 5.5, pt.sy + 4);
        ctx.closePath();
        ctx.stroke();
      }
    } else {
      // Subterranean Layer
      ctx.fillStyle = '#090d14';
      ctx.fillRect(origin.sx, origin.sy, worldPx, worldPx);

      // Highlight explored subterranean cells with subtle rock strata backdrop
      const minVisCx = Math.max(
        0,
        WorldMapSystem.worldToCell(
          viewCenter.x - (cssW * 0.5) / origin.pxPerMeter - MAP_CELL_SIZE,
        ),
      );
      const maxVisCx = Math.min(
        MAP_GRID_DIM - 1,
        WorldMapSystem.worldToCell(
          viewCenter.x + (cssW * 0.5) / origin.pxPerMeter + MAP_CELL_SIZE,
        ),
      );
      const minVisCz = Math.max(
        0,
        WorldMapSystem.worldToCell(
          viewCenter.z - (cssH * 0.5) / origin.pxPerMeter - MAP_CELL_SIZE,
        ),
      );
      const maxVisCz = Math.min(
        MAP_GRID_DIM - 1,
        WorldMapSystem.worldToCell(
          viewCenter.z + (cssH * 0.5) / origin.pxPerMeter + MAP_CELL_SIZE,
        ),
      );

      ctx.fillStyle = '#141e2b';
      for (let cz = minVisCz; cz <= maxVisCz; cz++) {
        const y0 = origin.sy + cz * cellPx;
        for (let cx = minVisCx; cx <= maxVisCx; cx++) {
          if (mapSystem.isSubterraneanCellExplored(cx, cz)) {
            ctx.fillRect(origin.sx + cx * cellPx, y0, cellPx + 0.6, cellPx + 0.6);
          }
        }
      }

      if (discoveredSub) {
        // 1. Discovered tunnels (quadratic Bezier splines colored by depth layer)
        ctx.lineCap = 'round';
        for (const tun of discoveredSub.tunnels) {
          const p0 = worldToScreen(tun.x0, tun.z0, cssW, cssH);
          const pc = worldToScreen(tun.cx, tun.cz, cssW, cssH);
          const p1 = worldToScreen(tun.x1, tun.z1, cssW, cssH);
          const widthPx = Math.max(2.5, tun.radiusXZ * 2 * origin.pxPerMeter);

          // Dark rock border
          ctx.strokeStyle = '#070b11';
          ctx.lineWidth = widthPx + 2.5;
          ctx.beginPath();
          ctx.moveTo(p0.sx, p0.sy);
          ctx.quadraticCurveTo(pc.sx, pc.sy, p1.sx, p1.sy);
          ctx.stroke();

          // Depth-colored interior gallery
          ctx.strokeStyle = LAYER_COLORS[tun.layer] ?? '#94a3b8';
          ctx.lineWidth = widthPx;
          ctx.beginPath();
          ctx.moveTo(p0.sx, p0.sy);
          ctx.quadraticCurveTo(pc.sx, pc.sy, p1.sx, p1.sy);
          ctx.stroke();
        }

        // 2. Discovered Grand Halls
        for (const hall of discoveredSub.halls) {
          const c = worldToScreen(hall.centerX, hall.centerZ, cssW, cssH);
          const radPx = Math.max(7, hall.radiusXZ * origin.pxPerMeter);
          const col = LAYER_COLORS[hall.layer] ?? '#22d3ee';
          ctx.fillStyle = `${col}33`;
          ctx.strokeStyle = col;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(c.sx, c.sy, radPx, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          if (hall.abyssFissure) {
            const af = hall.abyssFissure;
            const fa = worldToScreen(
              af.x - af.dirX * af.halfLen,
              af.z - af.dirZ * af.halfLen,
              cssW,
              cssH,
            );
            const fb = worldToScreen(
              af.x + af.dirX * af.halfLen,
              af.z + af.dirZ * af.halfLen,
              cssW,
              cssH,
            );
            ctx.strokeStyle = '#38bdf8';
            ctx.lineWidth = Math.max(2, af.halfWidth * 1.4 * origin.pxPerMeter);
            ctx.beginPath();
            ctx.moveTo(fa.sx, fa.sy);
            ctx.lineTo(fb.sx, fb.sy);
            ctx.stroke();
          }
        }

        // 3. Discovered Tectonic Rifts
        for (const rift of discoveredSub.rifts) {
          const r0 = worldToScreen(rift.x0, rift.z0, cssW, cssH);
          const r1 = worldToScreen(rift.x1, rift.z1, cssW, cssH);
          ctx.strokeStyle = '#c084fc';
          ctx.lineWidth = Math.max(2.5, rift.halfWidth * 1.4 * origin.pxPerMeter);
          ctx.beginPath();
          ctx.moveTo(r0.sx, r0.sy);
          ctx.lineTo(r1.sx, r1.sy);
          ctx.stroke();
        }

        // 4. Discovered Vertical Spiral Shafts
        for (const shaft of discoveredSub.shafts) {
          const s = worldToScreen(shaft.centerX, shaft.centerZ, cssW, cssH);
          const sr = Math.max(6, shaft.radius * origin.pxPerMeter);
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(s.sx, s.sy, sr, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(s.sx, s.sy, sr * 0.5, 0, Math.PI * 1.5);
          ctx.stroke();
        }

        // 5. Mask unexplored subterranean cells with opaque fog-of-war so long tunnels never spoil unvisited routes
        ctx.fillStyle = '#06090f';
        for (let cz = minVisCz; cz <= maxVisCz; cz++) {
          const y0 = origin.sy + cz * cellPx;
          let runStart = -1;
          for (let cx = minVisCx; cx <= maxVisCx + 1; cx++) {
            const unexplored = cx <= maxVisCx && !mapSystem.isSubterraneanCellExplored(cx, cz);
            if (unexplored && runStart === -1) {
              runStart = cx;
            } else if (!unexplored && runStart !== -1) {
              const x0 = origin.sx + runStart * cellPx;
              const w = (cx - runStart) * cellPx + 0.6;
              ctx.fillRect(x0, y0, w, cellPx + 0.6);
              runStart = -1;
            }
          }
        }

        // 6. Discovered Cave Entrances / Exits (always visible once found)
        for (const ent of discoveredSub.entrances) {
          const ePt = worldToScreen(ent.mouthX, ent.mouthZ, cssW, cssH);
          ctx.fillStyle = '#f59e0b';
          ctx.strokeStyle = '#0b1119';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(ePt.sx, ePt.sy - 7);
          ctx.lineTo(ePt.sx + 6, ePt.sy + 5);
          ctx.lineTo(ePt.sx - 6, ePt.sy + 5);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    // 3. Subtle cartographic coordinate grid (every 1024m)
    ctx.strokeStyle =
      layer === 'surface' ? 'rgba(148, 163, 184, 0.14)' : 'rgba(56, 189, 248, 0.11)';
    ctx.lineWidth = 1;
    for (let w = -WORLD_HALF_SIZE; w <= WORLD_HALF_SIZE; w += 1024) {
      const gPt = worldToScreen(w, w, cssW, cssH);
      ctx.beginPath();
      ctx.moveTo(gPt.sx, 0);
      ctx.lineTo(gPt.sx, cssH);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, gPt.sy);
      ctx.lineTo(cssW, gPt.sy);
      ctx.stroke();
    }

    // World boundary border
    ctx.strokeStyle = 'rgba(212, 160, 84, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(origin.sx, origin.sy, worldPx, worldPx);

    // 4. Custom Markers on active layer (and subtle faded ghost for other layer if clicked)
    const activeMarkers = markers.filter((m) => m.layer === layer);
    for (const mk of activeMarkers) {
      const meta = MAP_MARKER_CATEGORY_BY_ID[mk.category];
      const pt = worldToScreen(mk.x, mk.z, cssW, cssH);
      const isSelected = mk.id === selectedMarkerId;

      ctx.fillStyle = '#090e16';
      ctx.beginPath();
      ctx.arc(pt.sx, pt.sy, isSelected ? 10 : 8, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = isSelected ? '#ffffff' : meta.color;
      ctx.lineWidth = isSelected ? 2.5 : 2;
      ctx.beginPath();
      ctx.arc(pt.sx, pt.sy, isSelected ? 9 : 7, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = meta.color;
      ctx.font = '700 10px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(meta.shortGlyph, pt.sx, pt.sy + 0.5);

      ctx.font = '600 11px Inter, system-ui, sans-serif';
      ctx.fillStyle = 'rgba(8, 12, 18, 0.85)';
      ctx.fillText(mk.name, pt.sx + 1, pt.sy - 14);
      ctx.fillStyle = '#f1f5f9';
      ctx.fillText(mk.name, pt.sx, pt.sy - 15);
    }

    if (layer === 'surface' && questMarkers.length > 0) {
      const placedLabels: Array<{ x: number; y: number }> = [];
      for (let qi = 0; qi < questMarkers.length; qi++) {
        const qm = questMarkers[qi];
        const pt = worldToScreen(qm.x, qm.z, cssW, cssH);
        const color =
          qm.kind === 'quest_parcel'
            ? '#34d399'
            : qm.kind === 'merchant'
              ? '#fbbf24'
              : '#fde047';
        const glyph = qm.kind === 'merchant' ? '$' : qm.kind === 'quest_parcel' ? '◆' : '!';

        ctx.fillStyle = '#090e16';
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.font = '800 10px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(glyph, pt.sx, pt.sy + 0.5);

        const candidateOffsets = [16, 30, 44, -28];
        let labelY = pt.sy + 15;
        for (const off of candidateOffsets) {
          const testY = pt.sy + off;
          const collides = placedLabels.some(
            (p) => Math.abs(p.x - pt.sx) < 92 && Math.abs(p.y - testY) < 13,
          );
          if (!collides) {
            labelY = testY;
            break;
          }
        }
        placedLabels.push({ x: pt.sx, y: labelY });

        ctx.font = '600 10px Inter, system-ui, sans-serif';
        const metrics = ctx.measureText(qm.label);
        const padW = metrics.width + 8;
        ctx.fillStyle = 'rgba(8, 12, 18, 0.88)';
        ctx.fillRect(pt.sx - padW / 2, labelY - 7, padW, 13);
        ctx.fillStyle = color;
        ctx.fillText(qm.label, pt.sx, labelY);
      }
    }

    // 5. Target coordinate pin preview
    const tPt = worldToScreen(targetCoords.x, targetCoords.z, cssW, cssH);
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(tPt.sx - 8, tPt.sy);
    ctx.lineTo(tPt.sx + 8, tPt.sy);
    ctx.moveTo(tPt.sx, tPt.sy - 8);
    ctx.lineTo(tPt.sx, tPt.sy + 8);
    ctx.stroke();

    // 6. Player Position & Directional Arrow (North = -Z = up)
    const pPt = worldToScreen(telemetry.x, telemetry.z, cssW, cssH);
    const yawRad = (telemetry.yawDeg * Math.PI) / 180;
    const fx = -Math.sin(yawRad);
    const fz = -Math.cos(yawRad);
    const rx = -fz;
    const rz = fx;

    ctx.fillStyle = 'rgba(56, 189, 248, 0.26)';
    ctx.beginPath();
    ctx.arc(pPt.sx, pPt.sy, 14, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fef08a';
    ctx.strokeStyle = '#081018';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(pPt.sx + fx * 11, pPt.sy + fz * 11);
    ctx.lineTo(pPt.sx - fx * 6 + rx * 6, pPt.sy - fz * 6 + rz * 6);
    ctx.lineTo(pPt.sx - fx * 3, pPt.sy - fz * 3);
    ctx.lineTo(pPt.sx - fx * 6 - rx * 6, pPt.sy - fz * 6 - rz * 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 7. Compass Rose (Top-Right of canvas)
    ctx.fillStyle = 'rgba(11, 17, 25, 0.85)';
    ctx.strokeStyle = 'rgba(212, 160, 84, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cssW - 28, 28, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f4d799';
    ctx.font = '700 10px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', cssW - 28, 21);

    ctx.restore();
  }, [
    open,
    mapSystem,
    layer,
    viewCenter.x,
    viewCenter.z,
    zoom,
    telemetry,
    stats,
    markers,
    questMarkers,
    targetCoords.x,
    targetCoords.z,
    selectedMarkerId,
    discoveredSub,
    discoveredSurfaceEntrances,
    discoveredCivs,
    getSurfaceCanvas,
    worldToScreen,
    canvasLayoutRev,
  ]);

  if (!open) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    dragStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const worldPt = screenToWorld(sx, sy, rect.width, rect.height);
    setHoverWorld({ x: Math.round(worldPt.wx), z: Math.round(worldPt.wz) });

    const ds = dragStateRef.current;
    if (!ds.active) return;
    const dx = e.clientX - ds.lastX;
    const dy = e.clientY - ds.lastY;
    ds.lastX = e.clientX;
    ds.lastY = e.clientY;
    if (Math.hypot(e.clientX - ds.startX, e.clientY - ds.startY) > 5) {
      ds.moved = true;
    }
    const baseScale = Math.min(rect.width, rect.height) / WORLD_SIZE;
    const pxPerMeter = baseScale * zoom;
    setViewCenter((prev) => ({
      x: Math.max(-WORLD_HALF_SIZE, Math.min(WORLD_HALF_SIZE, prev.x - dx / pxPerMeter)),
      z: Math.max(-WORLD_HALF_SIZE, Math.min(WORLD_HALF_SIZE, prev.z - dy / pxPerMeter)),
    }));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    const ds = dragStateRef.current;
    const wasClick = ds.active && !ds.moved;
    ds.active = false;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    if (wasClick && canvasRef.current) {
      const rect = canvasRef.current.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const wPt = screenToWorld(sx, sy, rect.width, rect.height);

      // Check if clicking near an existing marker on active layer
      let hitMarker: MapMarker | null = null;
      let bestDist = 14;
      for (const mk of markers) {
        if (mk.layer !== layer) continue;
        const mPt = worldToScreen(mk.x, mk.z, rect.width, rect.height);
        const d = Math.hypot(sx - mPt.sx, sy - mPt.sy);
        if (d <= bestDist) {
          bestDist = d;
          hitMarker = mk;
        }
      }
      if (hitMarker) {
        setSelectedMarkerId(hitMarker.id);
        setTargetCoords({ x: hitMarker.x, y: hitMarker.y, z: hitMarker.z });
      } else {
        setSelectedMarkerId(null);
        const clampedX = Math.round(Math.max(-WORLD_HALF_SIZE, Math.min(WORLD_HALF_SIZE, wPt.wx)));
        const clampedZ = Math.round(Math.max(-WORLD_HALF_SIZE, Math.min(WORLD_HALF_SIZE, wPt.wz)));
        const targetY =
          layer === 'subterranean'
            ? Math.round(telemetry.y)
            : Math.round(mapSystem?.world.getElevationAt(clampedX, clampedZ) ?? 0);
        setTargetCoords({ x: clampedX, y: targetY, z: clampedZ });
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.stopPropagation();
    const factor = e.deltaY < 0 ? 1.24 : 0.8;
    setZoom((prev) => {
      const next = Math.max(1.0, Math.min(20, Number((prev * factor).toFixed(2))));
      if (next <= 1.01) {
        setViewCenter({ x: 0, z: 0 });
      }
      return next;
    });
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateMarker({
      name: markerName,
      category: markerCategory,
      layer,
      x: targetCoords.x,
      y: targetCoords.y,
      z: targetCoords.z,
    });
    setMarkerName('');
  };

  const stopBubble = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  return (
    <div
      data-testid="world-map-modal"
      onMouseDown={stopBubble}
      onPointerDown={stopBubble}
      onWheel={stopBubble}
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#06090e]/85 p-3 pointer-events-auto select-none"
    >
      <div className="w-[min(1120px,96vw)] h-[min(780px,92vh)] bg-[#0b1119] border-2 border-[#c79248]/80 shadow-[0_24px_64px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden text-[#e2e8f0]">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#0e1622] border-b border-[#27364b]">
          <div className="flex items-center gap-3">
            <h2 className="text-sm font-bold tracking-wider uppercase text-[#f4d799]">
              Mapa Cartográfico
            </h2>
            <span className="px-2 py-0.5 bg-[#152030] border border-[#32465e] text-[11px] font-mono text-[#94a3b8]">
              {mapSystem?.world.getSeed() ?? ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center border border-[#3a4e68] bg-[#090e15]">
              <button
                type="button"
                data-testid="map-layer-surface"
                onClick={() => setLayer('surface')}
                className={`px-3 py-1 text-xs font-bold cursor-pointer ${
                  layer === 'surface'
                    ? 'bg-[#c79248] text-[#0c1118]'
                    : 'text-[#cbd5e1] hover:bg-[#172231]'
                }`}
              >
                Superfície
              </button>
              <button
                type="button"
                data-testid="map-layer-subterranean"
                onClick={() => setLayer('subterranean')}
                className={`px-3 py-1 text-xs font-bold cursor-pointer ${
                  layer === 'subterranean'
                    ? 'bg-[#0ea5e9] text-[#081018]'
                    : 'text-[#cbd5e1] hover:bg-[#172231]'
                }`}
              >
                Subterrâneo
              </button>
            </div>

            <button
              type="button"
              data-testid="map-fit-world"
              onClick={() => {
                setViewCenter({ x: 0, z: 0 });
                setZoom(1.0);
              }}
              className="px-2.5 py-1 bg-[#162232] hover:bg-[#22344b] border border-[#425975] text-xs font-semibold text-[#e2e8f0] cursor-pointer"
            >
              Mundo 1:1
            </button>

            <button
              type="button"
              data-testid="map-center-player"
              onClick={() => {
                setViewCenter({ x: telemetry.x, z: telemetry.z });
                setZoom((z) => (z < 2.2 ? 3.0 : z));
                setTargetCoords({
                  x: Math.round(telemetry.x),
                  y: Math.round(telemetry.y),
                  z: Math.round(telemetry.z),
                });
              }}
              className="px-2.5 py-1 bg-[#162232] hover:bg-[#22344b] border border-[#425975] text-xs font-semibold text-[#e2e8f0] cursor-pointer"
            >
              Centralizar
            </button>

            <div className="flex items-center border border-[#3a4e68] bg-[#101824]">
              <button
                type="button"
                data-testid="map-zoom-out"
                onClick={() =>
                  setZoom((z) => {
                    const next = Math.max(1.0, Number((z * 0.78).toFixed(2)));
                    if (next <= 1.01) {
                      setViewCenter({ x: 0, z: 0 });
                    }
                    return next;
                  })
                }
                className="px-2.5 py-1 text-xs font-bold hover:bg-[#1d2b3d] cursor-pointer"
              >
                −
              </button>
              <span className="px-2 text-[11px] font-mono tabular-nums text-[#cbd5e1]">
                {zoom.toFixed(1)}×
              </span>
              <button
                type="button"
                data-testid="map-zoom-in"
                onClick={() => setZoom((z) => Math.min(20, Number((z * 1.28).toFixed(2))))}
                className="px-2.5 py-1 text-xs font-bold hover:bg-[#1d2b3d] cursor-pointer"
              >
                +
              </button>
            </div>

            <button
              type="button"
              data-testid="map-close-btn"
              onClick={onClose}
              className="px-3 py-1 bg-[#2a1a1a] hover:bg-[#422323] border border-[#7f3d3d] text-xs font-bold text-[#fecaca] cursor-pointer"
            >
              Fechar [M]
            </button>
          </div>
        </div>

        {/* Main Split Body */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          {/* Interactive 1:1 Square Map Viewport */}
          <div className="relative flex-1 min-w-0 min-h-[320px] bg-[#06090f] flex flex-col">
            <div
              data-testid="world-map-square-frame"
              className="flex-1 min-w-0 min-h-0 flex items-center justify-center p-2.5 [container-type:size]"
            >
              <div className="relative aspect-square w-[min(100cqw,100cqh)] h-[min(100cqw,100cqh)] border border-[#2a3b52] bg-[#070b12] shadow-[0_0_32px_rgba(0,0,0,0.65)]">
                <canvas
                  ref={canvasRef}
                  data-testid="world-map-canvas"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={() => {
                    dragStateRef.current.active = false;
                    setHoverWorld(null);
                  }}
                  onWheel={handleWheel}
                  className="w-full h-full cursor-grab active:cursor-grabbing block"
                />
              </div>
            </div>

            {/* Bottom Canvas Legend & Cursor Coordinates */}
            <div className="px-3 py-1.5 bg-[#0a0f17]/95 border-t border-[#1e2c3e] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94a3b8]">
              <div className="tabular-nums font-mono">
                {hoverWorld
                  ? `Cursor: X ${hoverWorld.x} · Z ${hoverWorld.z}`
                  : 'Arraste para mover · Scroll para zoom · Clique para marcar'}
              </div>
              {layer === 'surface' ? (
                <div className="flex items-center gap-3">
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2.5 h-2.5 bg-[#fef08a] border border-[#081018]" />
                    Explorador
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2.5 h-2.5 border border-[#f59e0b]" />
                    Entrada de Caverna
                  </span>
                  {stats.discoveredSettlementCount > 0 && (
                    <span className="flex items-center gap-1">
                      <span className="inline-block w-2.5 h-2.5 border border-[#eab308]" />
                      Assentamentos
                    </span>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2.5 h-2.5 bg-[#d97706]" />
                    Superficial
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2.5 h-2.5 bg-[#60a5fa]" />
                    Intermediária
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2.5 h-2.5 bg-[#22d3ee]" />
                    Profunda
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2.5 h-2.5 bg-[#a78bfa]" />
                    Abissal
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Right Sidebar: Live Telemetry + Marker Management */}
          <aside className="w-full lg:w-[340px] bg-[#0d141f] border-t lg:border-t-0 lg:border-l border-[#243246] flex flex-col min-h-0 overflow-y-auto p-3 gap-3">
            {/* Live Telemetry */}
            <section
              data-testid="map-telemetry-panel"
              className="p-2.5 bg-[#111a28] border border-[#2a3b52] flex flex-col gap-1.5"
            >
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d4a054]">
                Telemetria Atual
              </h3>
              <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
                <span className="text-[#94a3b8]">Coordenadas:</span>
                <span className="font-mono tabular-nums text-right text-[#f1f5f9]">
                  {telemetry.x}, {telemetry.z}
                </span>
                <span className="text-[#94a3b8]">
                  {telemetry.isUnderground ? 'Profundidade:' : 'Altitude:'}
                </span>
                <span className="font-mono tabular-nums text-right text-[#7dd3fc]">
                  {telemetry.isUnderground
                    ? `-${telemetry.depthBelowSurface}m (Y ${telemetry.y}m)`
                    : `${telemetry.y}m (Solo ${telemetry.surfaceElevation}m)`}
                </span>
                <span className="text-[#94a3b8]">Continente:</span>
                <span className="text-right font-semibold text-[#e2e8f0] truncate">
                  {telemetry.continentName ?? 'Oceano Aberto'}
                </span>
                <span className="text-[#94a3b8]">Bioma:</span>
                <span className="text-right text-[#cbd5e1] truncate">{telemetry.biomeLabel}</span>
                <span className="text-[#94a3b8]">Relevo:</span>
                <span className="text-right text-[#cbd5e1] truncate">{telemetry.landformLabel}</span>
                {telemetry.subterraneanLayerLabel && (
                  <>
                    <span className="text-[#94a3b8]">Subsolo:</span>
                    <span className="text-right font-semibold text-[#a78bfa] truncate">
                      {telemetry.subterraneanLayerLabel}
                    </span>
                  </>
                )}
              </div>

              <div className="mt-1 pt-1.5 border-t border-[#223044] flex items-center justify-between text-[11px] text-[#94a3b8] tabular-nums">
                <span>Sup: {stats.surfacePercent}%</span>
                <span>Sub: {stats.subterraneanPercent}%</span>
                <span>Cavernas: {stats.discoveredEntranceCount}</span>
                <span>Sociedades: {stats.discoveredSocietyCount}</span>
              </div>
            </section>

            {starterQuest && (starterQuest.objectiveText || questMarkers.length > 0) && (
              <section
                data-testid="map-quest-panel"
                className="p-2.5 bg-[#111a28] border border-[#c79248]/55 flex flex-col gap-1.5"
              >
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#f4d799]">
                  Pedralva · {starterQuest.title}
                </h3>
                {starterQuest.objectiveText && (
                  <p className="text-xs text-[#e2e8f0] leading-snug">
                    {starterQuest.objectiveText}
                  </p>
                )}
                {questMarkers.length > 0 && (
                  <div className="flex flex-col gap-1 mt-0.5">
                    {questMarkers.map((qm) => (
                      <button
                        key={qm.id}
                        type="button"
                        onClick={() => {
                          setLayer('surface');
                          setViewCenter({ x: qm.x, z: qm.z });
                          setZoom((z) => Math.max(z, 6));
                        }}
                        className="flex items-center justify-between px-2 py-1 bg-[#0b121c] hover:bg-[#162336] border border-[#2a3b52] text-[11px] text-left cursor-pointer"
                      >
                        <span className="font-semibold text-[#fde047] truncate">{qm.label}</span>
                        <span className="font-mono text-[10px] text-[#94a3b8] tabular-nums ml-2">
                          {Math.round(qm.x)}, {Math.round(qm.z)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Create Marker Form */}
            <section className="p-2.5 bg-[#111a28] border border-[#2a3b52] flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d4a054]">
                  Novo Marcador ({layer === 'surface' ? 'Superfície' : 'Subterrâneo'})
                </h3>
                <button
                  type="button"
                  data-testid="map-use-current-pos"
                  onClick={() =>
                    setTargetCoords({
                      x: Math.round(telemetry.x),
                      y: Math.round(telemetry.y),
                      z: Math.round(telemetry.z),
                    })
                  }
                  className="text-[10px] font-semibold text-[#38bdf8] hover:underline cursor-pointer"
                >
                  Usar posição atual
                </button>
              </div>

              <div className="text-[11px] font-mono text-[#94a3b8] tabular-nums">
                Alvo: X {targetCoords.x} · Y {targetCoords.y} · Z {targetCoords.z}
              </div>

              <form onSubmit={handleCreateSubmit} className="flex flex-col gap-2">
                <input
                  type="text"
                  data-testid="map-marker-name-input"
                  value={markerName}
                  onChange={(e) => setMarkerName(e.target.value)}
                  maxLength={48}
                  placeholder="Nome do marcador..."
                  className="w-full px-2.5 py-1.5 bg-[#080d14] border border-[#33465e] text-xs text-[#f1f5f9] focus:outline-none focus:border-[#d4a054]"
                />
                <select
                  data-testid="map-marker-category-select"
                  value={markerCategory}
                  onChange={(e) => setMarkerCategory(e.target.value as MapMarkerCategory)}
                  className="w-full px-2 py-1.5 bg-[#080d14] border border-[#33465e] text-xs text-[#f1f5f9] focus:outline-none focus:border-[#d4a054]"
                >
                  {MAP_MARKER_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  data-testid="map-marker-create-btn"
                  className="w-full py-1.5 bg-[#d4a054] hover:bg-[#e3b369] text-xs font-bold text-[#0c1118] cursor-pointer"
                >
                  Adicionar Marcador
                </button>
              </form>
            </section>

            {/* Marker List */}
            <section className="flex-1 min-h-[140px] p-2.5 bg-[#111a28] border border-[#2a3b52] flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#d4a054]">
                  Marcadores ({markers.length})
                </h3>
              </div>

              {markers.length === 0 ? (
                <p className="text-xs text-[#64748b]">
                  Clique no mapa e adicione marcadores para registrar pontos de interesse.
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {markers.map((mk) => {
                    const meta = MAP_MARKER_CATEGORY_BY_ID[mk.category];
                    const isEditing = editingMarkerId === mk.id;
                    return (
                      <div
                        key={mk.id}
                        data-testid={`map-marker-item-${mk.id}`}
                        className={`p-2 border text-xs flex flex-col gap-1 ${
                          selectedMarkerId === mk.id
                            ? 'bg-[#1a283c] border-[#d4a054]'
                            : 'bg-[#0b121c] border-[#243449]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setLayer(mk.layer);
                              setViewCenter({ x: mk.x, z: mk.z });
                              setSelectedMarkerId(mk.id);
                              setZoom((z) => Math.max(z, 5));
                            }}
                            className="flex items-center gap-1.5 text-left font-semibold text-[#f1f5f9] hover:text-[#f4d799] truncate cursor-pointer"
                          >
                            <span
                              className="inline-block w-2.5 h-2.5 shrink-0"
                              style={{ backgroundColor: meta.color }}
                            />
                            <span className="truncate">{mk.name}</span>
                          </button>
                          <span className="px-1.5 py-0.5 bg-[#162231] text-[10px] font-bold uppercase text-[#94a3b8]">
                            {mk.layer === 'surface' ? 'Sup' : 'Sub'}
                          </span>
                        </div>

                        {isEditing ? (
                          <div className="flex items-center gap-1 mt-1">
                            <input
                              type="text"
                              data-testid="map-marker-rename-input"
                              value={editingName}
                              onChange={(e) => setEditingName(e.target.value)}
                              maxLength={48}
                              className="flex-1 min-w-0 px-1.5 py-1 bg-[#080d14] border border-[#d4a054] text-xs text-[#f1f5f9]"
                            />
                            <button
                              type="button"
                              data-testid="map-marker-rename-save"
                              onClick={() => {
                                onRenameMarker(mk.id, editingName);
                                setEditingMarkerId(null);
                              }}
                              className="px-2 py-1 bg-[#d4a054] text-[10px] font-bold text-[#0c1118] cursor-pointer"
                            >
                              Salvar
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-1 text-[11px] text-[#94a3b8]">
                            <select
                              aria-label="Categoria do marcador"
                              value={mk.category}
                              onChange={(e) =>
                                onUpdateMarkerCategory(
                                  mk.id,
                                  e.target.value as MapMarkerCategory,
                                )
                              }
                              className="bg-transparent border border-[#2a3b52] px-1 py-0.5 text-[10px] text-[#cbd5e1]"
                            >
                              {MAP_MARKER_CATEGORIES.map((c) => (
                                <option key={c.id} value={c.id} className="bg-[#0b1119]">
                                  {c.label}
                                </option>
                              ))}
                            </select>
                            <span className="font-mono text-[10px] tabular-nums">
                              {mk.x}, {mk.z}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                data-testid={`map-marker-edit-${mk.id}`}
                                onClick={() => {
                                  setEditingMarkerId(mk.id);
                                  setEditingName(mk.name);
                                }}
                                className="text-[10px] text-[#7dd3fc] hover:underline cursor-pointer"
                              >
                                Renomear
                              </button>
                              <button
                                type="button"
                                data-testid={`map-marker-delete-${mk.id}`}
                                onClick={() => onDeleteMarker(mk.id)}
                                className="text-[10px] text-[#f87171] hover:underline cursor-pointer"
                              >
                                Excluir
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
};
