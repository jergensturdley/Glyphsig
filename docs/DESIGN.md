# Design: plate archive

Glyphsig is an observatory plate archive. Every file is a glass plate whose SHA-256 is drawn as its own star field. Signing catalogues the plate; verifying blinks the file's plate against the seal's plate, like an astronomer's blink comparator.

## Themes

Dark (default) is the glass negative; light (`[data-theme="light"]`, stored in `localStorage["glyphsig-theme"]`, applied before paint by `THEME_BOOT`) is the contact print. Both use the same tokens in `app/globals.css`.

- Ground: `--ground`, `--ground-deep` (blue-black / cool paper)
- Plates: `--plate`, `--plate-hi`, `--plate-edge`, `--reseau` (measuring grid)
- Ink: `--ink`, `--ink-2` (secondary), `--ink-3` (tertiary, labels on plates)
- Spectral states, never decorative:
  - `--oiii` teal: valid, key ready, granted
  - `--halpha` red: altered, errors
  - `--sodium` amber: held (not granted), unencrypted key warnings, the once-only key
  - Each has a `-ground` tint for filled badges.

Use `color-mix(in srgb, …)` when mixing tokens toward `transparent`; OKLCH mixing toward transparent drifts warm.

## Type

Geist for UI and display (`.font-display`: 600, -0.035em). Geist Mono with tabular figures (`.font-mono-u`) for names, keys, catalogue numbers, plate lettering.

## Components (`@layer components`)

- `.plate`: glass panel with reseau grid and `Fiducials` corner marks; `data-hot="true"` on drag-over.
- `.panel`: plain raised surface for forms and the key strip.
- `.btn`, `.btn-primary` (ink on ground), `.btn-ghost`; `.field` inputs; `.chip` with `aria-pressed`; `.label`, `.hint`, `.link`.
- `StarPlate`: hash to star field; `mode="ring"` draws hollow reference stars; `tiles` fills larger plates.
- `catalogNumber(signature)`: "2581 8A6E" plate number.
- Icons: `components/icons.tsx`, one 24-grid 1.6-stroke family. No emoji or glyph icons.

## Motion

`.develop` (520ms blur-in) for revealed results and panels; `.blink-a`/`.blink-b` alternate the seal and file plates five times on verify. All disabled under `prefers-reduced-motion`.

## Layout

One page does the work: header, key strip, the plate holder (about 58vh), a three-point explainer, then claim / sign-in for signed-out visitors. `/dashboard` redirects home. Max width 5xl, 20-24px gutters.
