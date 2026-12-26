# Diter v2.1.7

A patch release that fixes writing to a USB drive on macOS when Full Disk Access was granted but the write was still blocked. Diter is a cross-platform bootable USB drive creator.

## What's Changed

### Fixed

- **macOS write now honors the Full Disk Access grant.** Previously Diter elevated with `osascript ... with administrator privileges`. macOS TCC attributes that privilege chain to the system script interpreter (`osascript`) instead of Diter, so granting Diter Full Disk Access had no effect and the raw device write still failed with `EPERM`. Diter now elevates with `sudo` + an askpass password dialog, which keeps the responsibility chain anchored to Diter — so the one-time **Full Disk Access** grant in System Settings actually takes effect and the write succeeds.

## Downloads

> Attach `Diter-2.1.7-win-x64-setup.exe`, `Diter-2.1.7.dmg`, `Diter-2.1.7-arm64.dmg`, `Diter-2.1.7-x86_64.AppImage` and `Diter-2.1.7-amd64.deb` to this release.

## Notes

- **macOS**: the build is unsigned. On first launch, right-click the app and choose **Open**. To write to a drive, grant **Full Disk Access** once (System Settings → Privacy & Security → Full Disk Access), then fully quit and reopen Diter.
- **Windows**: the build is unsigned. On SmartScreen, click **More info → Run anyway**.
- **Linux**: `chmod +x` the AppImage, or install the deb. Writing requires root; a pkexec password prompt appears on the first write.

If Diter helps you, please give it a ⭐ [star on GitHub](https://github.com/nocrashtodaytech/Diter)!

by nocrashtodaytech
2026/12/26
