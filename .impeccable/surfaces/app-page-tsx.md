---
version: 1
slug: "app-page-tsx"
primary_target: "app/page.tsx"
related_targets: ["app/layout.tsx","app/dashboard/page.tsx","app/registry/page.tsx","app/docs/page.tsx"]
---

Scope: Sealpost web app shell, home desk (sign/verify drop zone), account (claim name, sign in, key), registry, docs. Mode: operate.

Audience: individuals signing their own files and small private-instance teams, equally; recipients verifying a file are secondary. Task: drop a file to sign it; drop a file plus its .seal to verify it. Constraints: dark by default with a light toggle; held vs granted stays explicit; private key never leaves the browser.

Chosen direction: observatory glass-plate archive. Memorable moment: the blink comparator on verify.

## Direction contract

THESIS: The desk is a plate archive. Every file is a glass plate whose SHA-256 is drawn as its own star field; signing catalogues the plate, verifying blinks the file's plate against the seal's plate. Refuses the category default of a grey dark dashboard with a form, a shield icon and a neon accent.

OWN-WORLD: Blue-black emulsion ground, silver starlight ink, steel-blue secondary. Plates are glass panels with a faint reseau grid and corner fiducial marks, catalogue numbers in tabular mono. State colours from spectral lines: OIII teal valid, H-alpha red altered, sodium amber held. Light theme is the contact print: the same system on paper.

STORY: A visitor sees one plate holder and knows what to do. Drop a file, get a catalogued plate and a .seal. Drop both, watch them blink, read VALID or ALTERED and whether @name is granted.

FIRST VIEWPORT: Slim header (wordmark, Registry, Docs, theme toggle, account). Centre: the plate holder, about 60vh, reseau grid, one line of instruction, key status strip above it. Primary action is the drop itself; a browse button sits inside.

FORM: observatory plate archive, position 7 of 7, seed key 17d98f26.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
