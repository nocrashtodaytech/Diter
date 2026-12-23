# Diter v2.1.5

A patch release that fixes writes failing with "EPERM: operation not permitted" when opening the image. Diter is a cross-platform bootable USB drive creator.

## What's Changed

### Fixed

- **Writes now succeed for images stored in Downloads / Desktop / Documents.** On macOS, the write was delegated to a root helper process, but macOS TCC privacy protection blocks a root process from reading image files in those user folders, so every write failed immediately with `EPERM: operation not permitted, open '<image>'` — before a single byte reached the drive. The image is now hard-linked (or copied) into `/tmp` before the write and cleaned up afterwards, so the root helper can read it and the drive is written correctly.

## Downloads

> Attach `Diter-2.1.5-win-x64-setup.exe`, `Diter-2.1.5.dmg`, `Diter-2.1.5-arm64.dmg`, `Diter-2.1.5-x86_64.AppImage` and `Diter-2.1.5-amd64.deb` to this release.

## Notes

- **macOS**: the build is unsigned. On first launch, right-click the app and choose **Open**.
- **Windows**: the build is unsigned. On SmartScreen, click **More info → Run anyway**.
- **Linux**: `chmod +x` the AppImage, or install the deb. Writing requires root; a pkexec password prompt appears on the first write.

If Diter helps you, please give it a ⭐ [star on GitHub](https://github.com/nocrashtodaytech/Diter)!

by nocrashtodaytech
2026/12/23
