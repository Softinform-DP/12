# GrainCheck — Build Guide

## Prerequisites

- Node.js 22+
- npm 10+
- Android Studio (Hedgehog+ recommended) with:
  - Android SDK 34
  - Android Build Tools 34.x
  - JDK 17 (bundled with Android Studio)
- Xcode 15+ (macOS only, for iOS)

## Quick start (web)

```bash
npm ci
npm run dev          # dev server at http://localhost:5173
npm run build        # production build → dist/
npm run preview      # preview production build
```

## Tests

```bash
npm test             # unit tests (Vitest)
npm run typecheck    # TypeScript check
npm run test:e2e     # E2E tests (Playwright, requires `npm run preview` running)
```

## Android build

### 1. Initialize Capacitor (first time only)

```bash
npx cap add android
```

This creates the `android/` directory. After this:

1. Open `android/app/build.gradle`
2. Inside the `android { }` block, add:
   ```groovy
   apply from: '../../android-signing.gradle'
   ```

### 2. Generate release keystore (first time only)

```bash
keytool -genkeypair \
  -v \
  -storetype PKCS12 \
  -keystore android/app/graincheck-release.keystore \
  -alias graincheck \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -dname "CN=GrainCheck, OU=Mobile, O=SoftInform, L=Dnipro, C=UA"
```

Save the keystore password securely. **Never commit the keystore to git.**

### 3. Set environment variables

```bash
export GRAINCHECK_KEYSTORE_PASSWORD="your-keystore-password"
export GRAINCHECK_KEY_ALIAS="graincheck"
export GRAINCHECK_KEY_PASSWORD="your-key-password"
```

### 4. Build

```bash
# Debug APK (no signing required)
npm run build && npx cap sync android
cd android && ./gradlew assembleDebug

# Signed release APK
npm run build:android:apk

# Signed AAB for Google Play
npm run build:android:aab
```

Output locations:
- APK: `android/app/build/outputs/apk/release/app-release.apk`
- AAB: `android/app/build/outputs/bundle/release/app-release.aab`

### 5. Open in Android Studio

```bash
npm run cap:android
```

## iOS build (macOS only)

```bash
npx cap add ios
npx cap sync ios
npx cap open ios    # opens Xcode
```

In Xcode:
1. Set your Team in Signing & Capabilities
2. Set Bundle Identifier to `com.graincheck.app`
3. Select target device → Product → Archive

## CI/CD — GitHub Actions

### Required GitHub Secrets

| Secret | Description |
|--------|-------------|
| `ANDROID_KEYSTORE_BASE64` | Base64-encoded keystore file |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Key alias (e.g., `graincheck`) |
| `ANDROID_KEY_PASSWORD` | Key password |

### Encode keystore for CI

```bash
base64 -w 0 android/app/graincheck-release.keystore > keystore.b64
# Copy contents of keystore.b64 into ANDROID_KEYSTORE_BASE64 secret
rm keystore.b64
```

### Workflows

- **CI** (`ci.yml`): Runs on every push/PR to `main`. Typechecks, runs tests, builds web.
- **Release Android** (`release-android.yml`): Triggered by `v*` tags. Builds signed APK + AAB, creates GitHub Release.

### Creating a release

```bash
# Bump version in package.json, then:
git tag v1.0.0
git push origin v1.0.0
```

The workflow will automatically build, sign, and publish APK + AAB to GitHub Releases.

## Updating Capacitor native projects

After changing `capacitor.config.ts` or updating plugins:

```bash
npm run cap:sync    # copies web assets + syncs native config
```

## Troubleshooting

### Gradle build fails with "SDK not found"
Create `android/local.properties`:
```
sdk.dir=/path/to/Android/sdk
```

### APK is unsigned
Ensure `graincheck-release.keystore` exists in `android/app/` and environment variables are set.

### Capacitor plugin not found
```bash
npx cap sync android   # re-syncs plugins to native project
```
