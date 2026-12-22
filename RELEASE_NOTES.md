# Diter v2.1.4

A patch release that makes write failures diagnosable and protects log access. Diter is a cross-platform bootable USB drive creator.

## What's Changed

### Added

- **Rich diagnostic log header.** Every task log now starts with a header recording the timestamp, app version, Electron version, OS version, CPU and memory, the target device (model, capacity, bus, serial, partition scheme), the image (path, size, type, architecture), the engine, and the options. When a write fails you can now tell at a glance whether it is the image or the drive at fault — or send the log to the developer for exact diagnosis.
- **Password-gated log access.** Viewing or revealing a log now requires administrator authorization (the system password prompt), because logs contain the device serial, image path and system information.

### Fixed

- **Write errors now report the real errno and offset.** Instead of a generic "the drive may be damaged" or "the image may be broken", failures now show the exact error code and how many MB were written, e.g. "Failed after writing 1234 MB (EIO): ...", so the cause can be located precisely.

## Downloads

> Attach `Diter-2.1.4-win-x64-setup.exe`, `Diter-2.1.4.dmg`, `Diter-2.1.4-arm64.dmg`, `Diter-2.1.4-x86_64.AppImage` and `Diter-2.1.4-amd64.deb` to this release.

## Notes

- **macOS**: the build is unsigned. On first launch, right-click the app and choose **Open**.
- **Windows**: the build is unsigned. On SmartScreen, click **More info → Run anyway**.
- **Linux**: `chmod +x` the AppImage, or install the deb. Writing requires root; a pkexec password prompt appears on the first write.

If Diter helps you, please give it a ⭐ [star on GitHub](https://github.com/nocrashtodaytech/Diter)!

by nocrashtodaytech
2026/12/22
