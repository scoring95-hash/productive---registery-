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

Play Store release (signed AAB) still needs your upload keystore:

```bash
npm run android:release
# android/app/build/outputs/bundle/release/app-release.aab
```

Never commit the keystore or its passwords.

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
