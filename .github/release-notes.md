Unsigned builds of Trunks for testing. They are build validation only, not runtime acceptance on every platform.

- **Windows (x64):** MSI and NSIS installers. SmartScreen shows "unknown publisher": choose *More info → Run anyway*.
- **macOS (Apple silicon only):** DMG. The app is not signed or notarized, so Gatekeeper may report it as blocked or damaged. After copying it to Applications, run `xattr -cr /Applications/trunks.app`. There is no Intel build.
- **Linux (x64):** deb, rpm, and AppImage, built on Ubuntu 22.04.
