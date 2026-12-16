# Diter v2.1.0

A major release that fixes disk writing on macOS, adds three window sizes (compact views), a richer menu bar, and a simpler interface. Diter is a cross-platform bootable USB drive creator.

## What's Changed

### Fixed (critical)

- **Fixed "permission denied" and "drive damaged" errors when writing.** Raw device writes were being done with multiple threads opening the device concurrently, which conflicts with the exclusive-access requirement of raw disks and caused EACCES / EIO. All raw device writes (write / erase / backup / verify) now run single-threaded, like dd / Etcher / Rufus.

### New

- **Three window sizes.** The Window menu now switches between Big (full), Mid (Etcher-style three-step) and Mini (Win32DiskImager-style single bar) layouts.
- **Edit menu.** Undo / redo / cut / copy / paste / select all.
- **Feedback menu.** Report an issue directly to the GitHub issue tracker.
- **Star the project.** A "star on GitHub" link was added to the About and donate dialogs.

### Removed

- The Help menu was removed (About / Check for Updates moved into the app and File menus).

## Downloads

> Attach `Diter-2.1.0-win-x64-setup.exe`, `Diter-2.1.0.dmg`, `Diter-2.1.0-arm64.dmg`, `Diter-2.1.0-x86_64.AppImage` and `Diter-2.1.0-amd64.deb` to this release.

## Notes

- **macOS**: the build is unsigned. On first launch, right-click the app and choose **Open**.
- **Windows**: the build is unsigned. On SmartScreen, click **More info → Run anyway**.
- **Linux**: `chmod +x` the AppImage, or install the deb. Writing requires root; a pkexec password prompt appears on the first write.

If Diter helps you, please give it a ⭐ [star on GitHub](https://github.com/nocrashtodaytech/Diter)!

by nocrashtodaytech
2026/12/16
