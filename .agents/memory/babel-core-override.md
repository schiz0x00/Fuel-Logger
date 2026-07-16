---
name: @babel/core override breaks react-native-worklets
description: Pinning @babel/core via pnpm overrides to any specific version causes react-native-worklets to fail finding @babel/generator at bundle time — kills the Expo Metro bundle entirely.
---

## Rule
Never add `@babel/core` to `pnpm-workspace.yaml` overrides in this project.

**Why:** `react-native-worklets@0.5.1` (pulled in by `react-native-keyboard-controller`) requires `@babel/generator` as a peer/sibling at the exact version co-installed with `@babel/core`. A global override rewrites the pnpm virtual store path and breaks the sibling resolution — Metro throws `Cannot find module '@babel/generator'` and the entire bundle fails with a 500.

**How to apply:** If a security task or dependency audit adds `"@babel/core": "<version>"` to the overrides section, remove it immediately. The CVE it typically fixes (GHSA-4x5r-pxfx-6jf8 — arbitrary file read, low severity) is not worth breaking the app. Run `pnpm install --force` after removing to re-resolve the lockfile.
