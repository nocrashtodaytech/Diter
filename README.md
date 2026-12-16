<div align="center">

# Diter

**Write Windows, macOS, and Linux bootable USB drives — from any OS — without ever touching your system disk.**

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [한국어](README.ko.md) · [العربية](README.ar.md) · [Русский](README.ru.md)

</div>

Diter is a cross-platform USB boot-media creator. Unlike tools that can only
"write their own half", Diter dispatches the correct strategy per image, so a
Windows ISO, a macOS installer, and any Linux distribution all produce
**actually bootable** drives — while keeping your system disk off-limits.

## Why Diter

| Tool | Gap |
|---|---|
| **Rufus** | Great on Windows, but can't write macOS (no HFS/APFS support) |
| **createinstallmedia** | Apple-only, installers only |
| **Etcher** | `dd` everywhere — but a Windows ISO is not a hybrid image, so `dd` produces an **unbootable** USB |

Diter routes each image to the right engine instead of blindly `dd`-ing:

| Target | Strategy |
|---|---|
| **Windows ISO** | partition → FAT32 → copy files → boot code (auto-splits `install.wim > 4 GB` with wimlib) |
| **macOS** | three-tier: `createinstallmedia` → `asr` → `raw`, for macOS 11 and later |
| **Linux** | whole-disk byte-level write, with optional `casper-rw` persistence partition |

## System requirements

- **macOS**: 11.0 (Big Sur) or later — tested.
- **Windows**: Windows 10 / 11 (x64). An NSIS installer is provided; the core write path is being actively validated, so please report any issues you find.
- **Linux**: any recent x86-64 distribution.

## Highlights

- **Cross-platform** — macOS, Windows, and Linux hosts
- **Image detection** — reads file headers directly (ISO9660, GPT, MBR, HFS+, APFS, UDF, DMG) and shows an evidence chain
- **System-disk protection** — three independent gates; the system disk can't even be selected
- **Privilege helper** — authorization runs a headless helper, so the main window never restarts and keeps your selections
- **Post-write verification** — reads the whole drive back and compares SHA-256
- **Multithreaded writes & verify** — aligned parallel chunked writes and parallel read-back, with a selectable thread count (Auto / 1 / 2 / 4 / 8)
- **Disk tools** — zero-fill erase any drive, or back up a drive to a `.img` image
- **Task history** — every write / erase / backup is logged, with one-click log reveal
- **Multi-image queue** — drop multiple images at once and switch between them
- **Appearance** — light, dark, or follow the system theme
- **Support the developer** — an optional donation prompt (shown once per version) and a support entry in About
- **Localization** — 6 languages: 简体中文, 繁體中文, English, 한국어, العربية, Русский

## Safety model

1. **Enumeration** — every device gets a `verdict`; locked devices are excluded from the picker
2. **Confirmation** — checkbox + a 1.5-second press-and-hold
3. **Before writing** — re-enumerate, compare capacity, and re-run `assertWritable()`

On macOS, the system-disk check is non-trivial: the root volume `/` lives on a
*synthesized* APFS container, so the code must trace `APFSPhysicalStores` back to
the physical disk to avoid false negatives. Verified on real hardware.

## Screenshots

![Diter main window](preview/01-idle.png)

## Getting started (development)

```bash
npm install          # first run downloads the Electron runtime
npm run preview      # build a UI preview only (no Electron needed)
npm start            # build and launch the desktop app
```

The UI preview (`preview/diter-preview.html`) is a single self-contained file
using mock data — it never touches a real disk.

## Prebuilt artifacts (`release/`)

| Artifact | Platform | Notes |
|---|---|---|
| `Diter-2.0.2-mac-x64.dmg` | macOS (x64) | Unsigned — first launch needs right-click → Open |
| `Diter-2.0.2-win-x64-setup.exe` | Windows (x64) | Installer (NSIS) — run it to install like a normal app |

Rebuild: `npm run package` (see `build/package.sh`).

> **Windows note**: if `Diter.exe` reports "VCRUNTIME140_1.dll / MSVCP140.dll is
> missing, try reinstalling", your system is missing the Microsoft Visual C++
> 2015-2022 Redistributable (required by Electron-based apps). Run the bundled
> `vc_redist.x64.exe` and relaunch Diter.

## Project structure

```
electron/core/     detection / safety / orchestration / engines
src/renderer/      React UI (compiled to Chrome 76 for older Electron)
docs/              ARCHITECTURE.md — full design, compatibility matrix, rationale
preview/           UI previews and flow screenshots
tools/             build & packaging helpers
```

Full design details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Tech stack

Electron 33 · React 18 · esbuild — with plain Node system calls (no native
Rust/Go dependencies to compile).

## Status & roadmap

Done: image detection, disk safety verdicts, write engines, full UI and flow,
privilege helper, verification, multithreaded writes, disk tools, task history.

Planned: bundle `wimlib`/`ms-sys` into the package; migrate the macOS helper to
`SMJobBless`; Windows volume locking (`FSCTL_LOCK_VOLUME`).

## Support

If Diter helps you, please give it a ⭐ [star on GitHub](https://github.com/nocrashtodaytech/Diter) — it means a lot!

## License

[MIT](LICENSE)
