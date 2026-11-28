# Drawesome postinstall patch

`drawesome` is pinned to `0.1.1` because the current upstream build has four
characterized drawing defects: long-stroke preview saturation, strokes ending
on pointer leave, a smoothed tail that stops short of the final point, and a
low-contrast brush cursor. `scripts/patch-drawesome.mjs` applies the fixes
after `bun install` and is idempotent.

The guard has three parts:

- `package.json` and `bun.lock` pin `drawesome@0.1.1` and its upstream tarball
  integrity (`sha512-HPFnbyyqZ9IrkS+ETAwcA6wZ4gZDgfrD4fSMcsRFvkDtuZ6a+svR6tPYM340ouAGAgcva2QuslqIX6FR6L4FcA==`).
- The patched `dist/index.js` and `dist/index.cjs` files have recorded SHA-256
  checksums, so an upgraded or changed build fails before anything is written.
- `scripts/patch-drawesome.test.mjs` checks the version, lock integrity, patch
  checksums, and representative behavior markers (`requestAnimationFrame`,
  window pointer capture, tail pinning, and cursor contrast).

Remove this patch only when an upstream release fixes all four behaviors. The
removal should first update the exact dependency pin, delete the postinstall
hook and this guard, and retain the behavior test (or an equivalent upstream
regression test) for one release cycle.
