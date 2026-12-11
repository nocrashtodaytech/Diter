# Diter v2.0.5

A reliability release fixing update downloads and the write-permission error. Diter is a cross-platform bootable USB drive creator.

## What's Changed

### Improvements

- **Faster updates.** Update downloads now fall back to mirror servers when the GitHub direct link is slow or times out, with per-attempt idle timeouts instead of one long hang. The downloaded package is also size-checked before installing.
- **Resumable update progress.** The download panel can now be hidden to the background and reopened — the progress bar and install prompt are restored instead of re-downloading.

### Fixes

- **Fixed "permission denied" when writing.** A stale non-root helper could hold the socket and block the real root helper from starting, causing EACCES. The new helper now takes over the socket when it detects a stale non-root instance.

## Downloads

> Attach `Diter-2.0.5-win-x64-setup.exe`, `Diter-2.0.5.dmg`, `Diter-2.0.5-arm64.dmg`, `Diter-2.0.5-x86_64.AppImage` and `Diter-2.0.5-amd64.deb` to this release.

## Notes

- **macOS**: the build is unsigned. On first launch, right-click the app and choose **Open**.
- **Windows**: the build is unsigned. On SmartScreen, click **More info → Run anyway**.
- **Linux**: `chmod +x` the AppImage, or install the deb. Writing requires root; a pkexec password prompt appears on the first write.

by nocrashtodaytech
2026/12/01
