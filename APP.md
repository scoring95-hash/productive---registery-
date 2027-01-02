# Productive Registry — Android & iOS App

Productive Registry ships as one codebase:

- Web/PWA
- Android app (`android/`, Capacitor)
- iOS app (`ios/`, Capacitor)

App ID: `com.productiveregistry.app`
App name: `Productive Registry`

## Everyday development

```bash
npm install
npm run build:app   # build web UI + sync Android/iOS
npm run cap:android # open Android Studio
npm run cap:ios     # open Xcode (macOS only)
```

## Android

Debug APK for testing on your phone:

```bash
npm run android:debug
# android/app/build/outputs/apk/debug/app-debug.apk
```

GitHub Actions also builds a debug APK artifact on every relevant push to
`main` (workflow: **Mobile Apps** → `productive-registry-debug-apk`).

Stable signed release builds use your upload keystore. Never commit the
keystore or its passwords, and never paste them in chat.

For GitHub Actions, add these repository secrets in
**GitHub → Settings → Secrets and variables → Actions**:

- `ANDROID_KEYSTORE_BASE64` — base64 of your `.jks`/`.keystore` file
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

When those secrets exist, the **Mobile Apps** workflow also builds a signed
release APK + AAB artifact (`productive-registry-signed-release`). When they
are absent, the signed job finishes green with a notice and its build steps
skipped — a green job alone does not prove a signed artifact exists; check
for the `productive-registry-signed-release` artifact. Only the debug APK
is built without secrets.

The workflow uses Node 24, Java 21, and Gradle 9.8.2 (matching the wrapper
and Android Gradle Plugin 9.4.1).

For a local signed build, either set `ANDROID_KEYSTORE_PATH`,
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`,
or create an ignored `android/keystore.properties` file with `storeFile`,
`storePassword`, `keyAlias`, and `keyPassword`, then run:

```bash
npm run android:release
# android/app/build/outputs/bundle/release/app-release.aab
```

Without all four signing values, a local release build is **unsigned** and
cannot be installed as an update or uploaded to Play — verify signing
before distributing it.

Important: the first signed release APK will not install over a debug-signed
APK because the signature changes. Export an encrypted backup first, uninstall
the debug build once, install the signed build, then future signed updates can
install over it normally.

## iOS

Open `ios/App/App.xcodeproj` in Xcode on a Mac, select your Apple Developer
team, then Run/Archive. GitHub Actions runs an unsigned iOS simulator build
check; App Store/TestFlight distribution needs an Apple Developer account
and signing certificates/profiles.

## Native behavior

- Local-first data stays on device; Private Mode rules are unchanged.
- Bundled app routes only `/api/*` and `/mcp` calls to
  `https://productive-registry.cloud.run` because a native bundle has no
  same-origin server.
- Android back button closes dialogs/drawers first, then navigates back,
  then minimizes instead of destroying state.
- Splash screen and status bar are configured in `capacitor.config.ts`.

## Before store release

1. Final app icon/splash artwork at all store sizes.
2. Android signing keystore + Play Console listing.
3. Apple Developer team, bundle ID registration, TestFlight build.
4. Privacy policy URL and store data-safety declarations.
5. Real-device test: install, offline start, timer, backup/restore,
   Assistant API key, YouTube embed, notifications (if added).
