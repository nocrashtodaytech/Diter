# Diter v2.0.6

A usability release that improves update downloads, adds image discovery, a Ventoy multi-ISO mode, and a smoother post-write flow. Diter is a cross-platform bootable USB drive creator.

## What's Changed

### Updates

- **Resumable download.** Update packages now download to a `.part` file with HTTP Range support — switching mirror servers continues from where it left off instead of restarting, and the file is size-checked before installing.

### New

- **Image sources.** A "Get image" entry in the image picker lists official download pages (Ubuntu, Debian, Fedora, Arch, and more) to grab a system image quickly.
- **Multi-ISO boot drive (Ventoy).** A "Multi-ISO boot drive" button detects Ventoy drives and copies multiple images into the data partition. If the drive isn't Ventoy yet, it points to the official installer.
- **Readable task history.** The history panel now lets you open a record to see the error detail and the full per-task log timeline.
- **Auto-eject + boot guide.** After a successful write the drive is ejected automatically, and a step-by-step boot guide is shown.

## Downloads

> Attach `Diter-2.0.6-win-x64-setup.exe`, `Diter-2.0.6.dmg`, `Diter-2.0.6-arm64.dmg`, `Diter-2.0.6-x86_64.AppImage` and `Diter-2.0.6-amd64.deb` to this release.

## Notes

- **macOS**: the build is unsigned. On first launch, right-click the app and choose **Open**.
- **Windows**: the build is unsigned. On SmartScreen, click **More info → Run anyway**.
- **Linux**: `chmod +x` the AppImage, or install the deb. Writing requires root; a pkexec password prompt appears on the first write.

by nocrashtodaytech
2026/12/11
