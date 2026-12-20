# Diter v2.1.3

A patch release that cleans up the About and Donate dialogs in the Mini window. Diter is a cross-platform bootable USB drive creator.

## What's Changed

### Fixed

- **Removed the boxy white band around dialog buttons.** In the Mini window, the About and Donate dialogs previously showed a visible frosted band behind the action buttons that looked like an unwanted frame. That background is gone, and the buttons now sit cleanly on the dialog.
- **Dialogs fit the Mini window without scrolling.** In short windows, the About and Donate dialogs now hide their secondary text (description and author/links), so the icon, name, version and buttons all fit on screen with no scrolling and no clipping.

## Downloads

> Attach `Diter-2.1.3-win-x64-setup.exe`, `Diter-2.1.3.dmg`, `Diter-2.1.3-arm64.dmg`, `Diter-2.1.3-x86_64.AppImage` and `Diter-2.1.3-amd64.deb` to this release.

## Notes

- **macOS**: the build is unsigned. On first launch, right-click the app and choose **Open**.
- **Windows**: the build is unsigned. On SmartScreen, click **More info → Run anyway**.
- **Linux**: `chmod +x` the AppImage, or install the deb. Writing requires root; a pkexec password prompt appears on the first write.

If Diter helps you, please give it a ⭐ [star on GitHub](https://github.com/nocrashtodaytech/Diter)!

by nocrashtodaytech
2026/12/20
