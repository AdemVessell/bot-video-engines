# Vendored

`three/` is three.js **r185 (0.185.1)**, MIT (`three/LICENSE`). It is the
unmodified upstream build (https://github.com/mrdoob/three.js, tag r185).

`addons/` holds three of three.js's example modules: `SimplexNoise`,
`BufferGeometryUtils` and `Reflector`. Their only edit is the import specifier,
`'three'` → `'../three.module.js'`, so they load without a bundler.

The hashes are in `VENDOR_HASHES.txt` (re-verified 2026-11-12).
