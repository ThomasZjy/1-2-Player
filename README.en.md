# 1-2-Player

A local, multi-track review player for animation and vfx teams — built for Windows 10/11.

- **Multi-track review**: multi-track / frame-step / zoom / scrubbing, 1/2/4 comparison viewports.
- **Maya two-way sync**: Maya scrubs the player, the player scrubs Maya (via `commandPort`, Python 2.7–3 compatible bridge).
- **Fast export**: H.264 (NVENC → libx264 fallback), ProRes, PNG sequence; WebCodecs pipeline for image sequences.
- **Format conversion**: video remux (smart `-c copy`) / audio / image sequence / batch image format conversion.
- **Annotations**: freehand / line / arrow / rectangle / ellipse with per-frame keyframes.
- **Project files**: `.ptproj` with relative media paths, missing-media report, playback queue.

## Requirements

- Windows 10 / 11 (x64)
- Node.js ≥22.12 + pnpm 11.28.5 to build from source (`packageManager`/`engines` pinned)
- No GPU required; NVIDIA NVENC used when available

## Build from source

```bash
pnpm install --frozen-lockfile
pnpm verify            # Biome lint + format:check + typecheck + unit + coverage + Vite build
pnpm e2e:smoke         # real Electron + CDP smoke (t15, ~13s, dynamic port)
pnpm e2e:full          # optional local full 16-harness suite (~18 min)
pnpm build:react
powershell -NoProfile -ExecutionPolicy Bypass -File .\pack-1-2-Player.ps1      # portable folder
powershell -NoProfile -ExecutionPolicy Bypass -File .\pack-release.ps1          # 7z + sha256
```

CI (windows-latest) runs Biome lint, format check, typecheck, unit tests, c8 coverage gate, Vite build and E2E smoke, and uploads `coverage/` + `demo/tools/out/e2e-smoke*` artifacts. See ADR-0003 and the P1 baseline report under `docs/`.

`pnpm install` must not be skipped after copying the repository between machines: pnpm uses junctions/symlinks and file-copy tools expand them, which breaks ESM resolution (`Cannot find package 'rolldown'`).

## License

GPL-3.0-only — see `LICENSE`, `NOTICE`, `THIRD-PARTY.md`.
Bundled FFmpeg 6.1.1 (gyan.dev full build) is GPLv3 and invoked as a separate process; source links are recorded in `NOTICE` and in the generated `源码获取.txt` next to the binary.

## Documentation

- `docs/manual/使用说明.html` / `使用说明.pdf` — user manual (Chinese)
- `CHANGELOG.md` — per-release notes
