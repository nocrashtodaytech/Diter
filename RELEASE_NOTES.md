# Diter v2.1.2

A patch release that fixes the About/Donate dialogs in the Mini window, makes write failures readable, and hardens the pre-write unmount on macOS. Diter is a cross-platform bootable USB drive creator.

## What's Changed

### Fixed

- **Dialog buttons are now always visible in the Mini window.** The About and Donate dialogs previously clipped their action buttons below the window edge in the Mini size. Dialogs now cap their height to the window, scroll their content, and pin the action buttons to the bottom, so "support", "star on GitHub" and "close" stay visible and clickable.
- **Write errors are no longer hidden behind a misleading message.** The generic "device may be in an incomplete state" note (which appeared after every failure and implied the drive was damaged) was removed. The actual failure reason is now shown prominently, with actionable guidance.
- **More reliable unmount before writing on macOS.** The forced disk unmount now retries and aborts the write with a clear "device busy" message if the drive is still in use, instead of continuing into a raw-device write that failed with EBUSY / EIO.

## Downloads

> Attach `Diter-2.1.2-win-x64-setup.exe`, `Diter-2.1.2.dmg`, `Diter-2.1.2-arm64.dmg`, `Diter-2.1.2-x86_64.AppImage` and `Diter-2.1.2-amd64.deb` to this release.

## Notes

- **macOS**: the build is unsigned. On first launch, right-click the app and choose **Open**.
- **Windows**: the build is unsigned. On SmartScreen, click **More info → Run anyway**.
- **Linux**: `chmod +x` the AppImage, or install the deb. Writing requires root; a pkexec password prompt appears on the first write.

If Diter helps you, please give it a ⭐ [star on GitHub](https://github.com/nocrashtodaytech/Diter)!

by nocrashtodaytech
2026/12/19
