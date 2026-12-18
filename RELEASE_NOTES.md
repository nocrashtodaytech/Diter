# Diter v2.1.1

A patch release that fixes the About and Donate dialog buttons being cut off in the Mini window. Diter is a cross-platform bootable USB drive creator.

## What's Changed

### Fixed

- **Fixed dialog buttons cut off in small windows.** In the Mini window size, the action buttons at the bottom of the About and Donate dialogs ("support", "star on GitHub", "close") were clipped below the window edge and could not be clicked. Dialogs now center safely and scroll when the window is shorter than the dialog content.

## Downloads

> Attach `Diter-2.1.1-win-x64-setup.exe`, `Diter-2.1.1.dmg`, `Diter-2.1.1-arm64.dmg`, `Diter-2.1.1-x86_64.AppImage` and `Diter-2.1.1-amd64.deb` to this release.

## Notes

- **macOS**: the build is unsigned. On first launch, right-click the app and choose **Open**.
- **Windows**: the build is unsigned. On SmartScreen, click **More info → Run anyway**.
- **Linux**: `chmod +x` the AppImage, or install the deb. Writing requires root; a pkexec password prompt appears on the first write.

If Diter helps you, please give it a ⭐ [star on GitHub](https://github.com/nocrashtodaytech/Diter)!

by nocrashtodaytech
2026/12/18
