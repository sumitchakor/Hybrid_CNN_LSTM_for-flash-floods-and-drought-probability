---
name: Climate Intelligence GIS
colors:
  surface: '#f8f9ff'
  surface-dim: '#cbdbf5'
  surface-bright: '#f8f9ff'
  surface-container-lowest: '#ffffff'
  surface-container-low: '#eff4ff'
  surface-container: '#e5eeff'
  surface-container-high: '#dce9ff'
  surface-container-highest: '#d3e4fe'
  on-surface: '#0b1c30'
  on-surface-variant: '#444653'
  inverse-surface: '#213145'
  inverse-on-surface: '#eaf1ff'
  outline: '#757684'
  outline-variant: '#c4c5d5'
  surface-tint: '#3755c3'
  primary: '#00288e'
  on-primary: '#ffffff'
  primary-container: '#1e40af'
  on-primary-container: '#a8b8ff'
  inverse-primary: '#b8c4ff'
  secondary: '#a73a00'
  on-secondary: '#ffffff'
  secondary-container: '#fd651e'
  on-secondary-container: '#571a00'
  tertiary: '#003c36'
  on-tertiary: '#ffffff'
  tertiary-container: '#00554e'
  on-tertiary-container: '#5fcdbf'
  error: '#ba1a1a'
  on-error: '#ffffff'
  error-container: '#ffdad6'
  on-error-container: '#93000a'
  primary-fixed: '#dde1ff'
  primary-fixed-dim: '#b8c4ff'
  on-primary-fixed: '#001453'
  on-primary-fixed-variant: '#173bab'
  secondary-fixed: '#ffdbce'
  secondary-fixed-dim: '#ffb599'
  on-secondary-fixed: '#370e00'
  on-secondary-fixed-variant: '#7f2b00'
  tertiary-fixed: '#89f5e7'
  tertiary-fixed-dim: '#6bd8cb'
  on-tertiary-fixed: '#00201d'
  on-tertiary-fixed-variant: '#005049'
  background: '#f8f9ff'
  on-background: '#0b1c30'
  surface-variant: '#d3e4fe'
typography:
  display-lg:
    fontFamily: Inter
    fontSize: 40px
    fontWeight: '700'
    lineHeight: 48px
    letterSpacing: -0.02em
  display-lg-mobile:
    fontFamily: Inter
    fontSize: 30px
    fontWeight: '700'
    lineHeight: 38px
    letterSpacing: -0.015em
  headline-lg:
    fontFamily: Inter
    fontSize: 28px
    fontWeight: '600'
    lineHeight: 36px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Inter
    fontSize: 22px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 24px
    letterSpacing: -0.005em
  title-md:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 22px
  body-lg:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  body-md:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  body-sm:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '400'
    lineHeight: 16px
  label-md:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '500'
    lineHeight: 18px
    letterSpacing: 0.01em
  label-sm:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: '600'
    lineHeight: 14px
    letterSpacing: 0.04em
  data-tabular:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: -0.01em
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  gutter: 1rem
  gutter-lg: 1.5rem
  margin: 1rem
  margin-md: 1.5rem
  margin-lg: 2rem
  space-xs: 0.25rem
  space-sm: 0.5rem
  space-md: 1rem
  space-lg: 1.5rem
  space-xl: 2rem
  space-2xl: 3rem
---

## Brand & Style

The design system establishes an authoritative, mission-critical workspace tailored for environmental scientists, hydrologists, agricultural risk underwriters, and policy analysts. The aesthetic fuses enterprise scientific rigor with refined analytical warmth. The environment avoids sterile or clinical coldness by utilizing a warm, sun-tempered ivory canvas paired with high-contrast, institutional royal blue accents.

Visual styling follows a modern precision-data aesthetic:
- **Tone:** Methodical, credible, dignified, and calm under high-stakes analytical conditions.
- **Visual Stance:** Utilitarian data density balanced by soft, ambient warmth. Structural elements remain subordinate to spatial map projections, raster heatmaps, and complex probabilistic graphs.
- **Hierarchy Philosophy:** Progressive disclosure isolates deep temporal and geographic models behind clean, layered surfaces to mitigate cognitive fatigue while handling multi-band satellite data and regional indices.

## Colors

The palette is engineered for prolonged analytical observation, multi-spectral GIS visualization, and critical risk differentiation.

### Core System Palette
- **Canvas / Root Background:** `#FFF8F0` — Warm sun-bleached cream, softening screen glare during prolonged map inspection.
- **Primary Brand (`#1E40AF`):** Authoritative royal blue anchoring primary interactions, vector boundary selections, flood probability indexes, and active telemetry toggles.
- **Secondary Accent (`#EA580C`):** High-chroma burnt amber designating drought anomalies, El Niño transition warnings, and thermal stress indicators.
- **Tertiary Accent (`#0D9488`):** Deep marine teal utilized for hydrological reserves, vegetative indices (NDVI baseline), and ecosystem recovery metrics.
- **Neutral Charcoal (`#0F172A` to `#64748B`):** Slated darks for crisp scientific legibility, high-contrast labels, and coordinate text.

### Surface Architecture
- **Base Canvas:** `#FFF8F0`
- **Surface Layer 1 (Cards, Overlays, Inspection Drawers):** `#FFFFFF`
- **Surface Layer 2 (Nested Toolbars, Table Headers, Inset Well):** `#FFFDFB`
- **Structural Border (Subtle Ochre/Sand):** `#EADCC9`
- **Focus / Active Border:** `#1E40AF`

### Risk & Analytical Categoricals
- **Low Risk / Stable:** `#15803D` (Deep forest emerald) / Background tint: `#DCFCE7`
- **Moderate Risk / Watch:** `#D97706` (Solar amber) / Background tint: `#FEF3C7`
- **High Risk / Severe:** `#DC2626` (Crimson alarm) / Background tint: `#FEE2E2`
- **Extreme Anomaly:** `#7F1D1D` (Deep garnet) / Background tint: `#450A0A`

### GIS Regional Overlays (Vector Pastel Palette)
- **Northern / Alpine Hydrology:** `#DBEAFE`
- **Arid Western Plain:** `#FFEDD5`
- **Peninsular Plateau:** `#E0E7FF`
- **Coastal Tropics:** `#D1FAE5`

## Typography

Inter serves across all typographical tiers to ensure neutral legibility within high-density charts, maps, and temporal tables.

### Numerical & Tabular Data
All geographic coordinates, time-series measurements, probability coefficients, and geospatial readings must apply `font-feature-settings: "tnum" on, "cv05" on, "zero" on`. This maintains columnar alignment across real-time dynamic sensor arrays and index boards.

### Hierarchy & Letter Spacing
Display headings employ a tighter tracking profile (`-0.02em`) to ground dense dashboards, while functional metadata tags (`label-sm`) feature uppercase tracking (`0.04em`) to establish visual separation between map annotations and base topography.

## Layout & Spacing

The layout model optimizes high-density scientific spatial discovery through a full-bleed application shell with docked workbench panels and modular contextual drawers.

### Layout Model
- **Viewport Canvas:** Dynamic 100vh spatial viewport with persistent collapsible tool rails (width: 56px collapsed, 320px expanded).
- **Secondary Analytical View:** 12-column adaptive fluid grid for reporting portals and aggregated risk manifests.
- **Desktop Breakpoint (≥ 1280px):** Permanent map-backed stage with floating, anchored analytical cards; gutters set to `gutter-lg` (1.5rem).
- **Tablet Breakpoint (768px – 1279px):** Split-screen or stacked bottom drawer (snapping between 25%, 50%, and 90% view heights); gutters at `gutter` (1rem).
- **Mobile Breakpoint (< 768px):** Full-screen map with bottom sheets, floating horizontal pill action bars, and modal risk summaries; outer canvas margins fixed to `margin` (1rem).

### Vertical Rhythm
Interface components adhere strictly to a 4px base unit scaling up to 8px component increments (`space-xs` through `space-2xl`). Internal padding within data dense widgets defaults to `space-sm` (8px) or `space-md` (16px) to maximize visual payload per square inch.

## Elevation & Depth

Depth is established through low-contrast physical outlines combined with wide, warm-toned ambient shadow fields, preserving clarity against rich vector cartography and multi-color raster layers.

### Elevation Levels
- **Level 0 (Base Surface):** Flat `#FFF8F0` canvas; vector base map layers.
- **Level 1 (Docked Panels & Embedded Cards):** Flat `#FFFFFF` surface bounded by a crisp 1px solid `#EADCC9` border. Zero shadow to prevent optical blur alongside spatial gridlines.
- **Level 2 (Floating Map Overlays, Toolbars, Legends):** `#FFFFFF` surface with a 1px solid `#EADCC9` border and ambient drop shadow: `0 4px 20px -2px rgba(120, 80, 40, 0.06), 0 2px 6px -1px rgba(120, 80, 40, 0.04)`.
- **Level 3 (Modal Inspect Drawers, Popovers, Flyouts):** `#FFFFFF` surface with a 1px solid `#E2D9CF` border and ambient drop shadow: `0 12px 32px -4px rgba(70, 45, 20, 0.10), 0 4px 12px -2px rgba(70, 45, 20, 0.05)`.

Dark overlays for backdrops utilize a tinted veil of `#0F172A` at 30% opacity with a `backdrop-filter: blur(2px)` to maintain context while directing focus.

## Shapes

The geometric framework applies measured radii that soften high-density metrics without degrading industrial precision:

- **Input Fields, Tool Buttons, Badges, Tabs:** 8px (`rounded-md` / Level 2 token base), matching the precision of tabular data grids.
- **Cards, Floating Legends, Context Drawers:** 12px to 16px (`rounded-lg` to `rounded-xl`), creating distinct container silhouettes above satellite raster data.
- **Floating Spatial Pills & Geolocation Pin Triggers:** Pill shape (`9999px`) reserved strictly for transient state indicators, quick filters, and spatial search triggers.

## Components

### Buttons
- **Primary:** Background `#1E40AF`, foreground `#FFFFFF`, border none. Hover: `#1D3591`. Active: `#172554`. Height: 36px (compact) / 44px (default). Internal padding: `0 16px`. Radius: 8px.
- **Secondary / Ghost:** Background `#FFFFFF`, foreground `#1E40AF`, border 1px solid `#EADCC9`. Hover: background `#FFF8F0` with border `#1E40AF`.
- **Hazard / Critical:** Background `#DC2626`, foreground `#FFFFFF`. Used strictly for irrevocable environmental simulation resets or emergency threshold overrides.

### Chips & Risk Badges
- Compact indicators (height: 24px, padding: `2px 8px`, radius: 6px).
- **Drought / El Niño Watch:** Background `#FEF3C7`, text `#B45309`, border 1px solid `#FDE68A`.
- **Flood Warning:** Background `#DBEAFE`, text `#1E40AF`, border 1px solid `#BFDBFE`.
- **Low Risk (Baseline):** Background `#DCFCE7`, text `#15803D`, border 1px solid `#BBF7D0`.

### Cards & Analytical Containers
- Pure white `#FFFFFF` background, framed with a 1px border of `#EADCC9`.
- Header sections feature a distinct bottom border (`1px solid #FFF8F0`) with uppercase subheaders (`label-sm` in `#64748B`).
- Elevation adheres to Level 1 or Level 2 depending on whether the card is embedded in a rail or floating over the spatial engine.

### Form Inputs & Selectors
- Surface: `#FFFFFF`, border: 1px solid `#EADCC9`, radius: 8px, text: `#0F172A`.
- Focus state: border `#1E40AF`, outline: 2px solid `rgba(30, 64, 175, 0.15)`.
- Coordinate and numerical input fields default to the tabular numbers configuration (`data-tabular`).

### Checkboxes & Radios
- Size: 16px × 16px, radius: 4px (checkbox) or 50% (radio).
- Inactive: border 1.5px solid `#CBD5E1`, background `#FFFFFF`.
- Checked: background `#1E40AF`, border `#1E40AF`, iconography sharp white `#FFFFFF`.

### GIS-Specific Components
- **Legend Swatches:** Bounded 12px × 12px rounded-sm color swatches with continuous horizontal gradient bars for multi-band elevation/precipitation indices.
- **Layer Toggle Item:** List item with left-hand drag handle, layer visibility icon toggle, layer opacity slider (6px track height with `#1E40AF` fill), and secondary action flyout.
- **Timeline Scrub Controller:** Sticky bottom bar featuring date stamps, scrub thumb with amber focus ring (`#EA580C`), and play/pause telemetry states.