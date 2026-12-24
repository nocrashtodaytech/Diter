# Diter v2.1.6

A patch release that guides users through the macOS Full Disk Access requirement when a write is blocked by privacy protection. Diter is a cross-platform bootable USB drive creator.

## What's Changed

### Fixed

- **Clear guidance when macOS blocks the write to the drive.** After the image is read, macOS TCC privacy protection can still block the root helper from opening the raw device (`/dev/rdisk`) with `EPERM`. Diter now detects this, shows a clear explanation instead of a generic "permission denied", and offers a one-click **Open System Settings** button that jumps straight to **Privacy & Security → Full Disk Access** so you can allow Diter and retry. (This is the same one-time authorization every macOS drive-writing tool requires.)

## Downloads

> Attach `Diter-2.1.6-win-x64-setup.exe`, `Diter-2.1.6.dmg`, `Diter-2.1.6-arm64.dmg`, `Diter-2.1.6-x86_64.AppImage` and `Diter-2.1.6-amd64.deb` to this release.

## Notes

- **macOS**: the build is unsigned. On first launch, right-click the app and choose **Open**. To write to a drive, grant **Full Disk Access** once (System Settings → Privacy & Security → Full Disk Access).
- **Windows**: the build is unsigned. On SmartScreen, click **More info → Run anyway**.
- **Linux**: `chmod +x` the AppImage, or install the deb. Writing requires root; a pkexec password prompt appears on the first write.

If Diter helps you, please give it a ⭐ [star on GitHub](https://github.com/nocrashtodaytech/Diter)!

by nocrashtodaytech
2026/12/24
