# SBR Public School – Native Android Application (v2.2.0 · Build 4)

Official Android mobile application for **SHARNBASVA RESIDENTIAL PUBLIC SCHOOL, SHORAPUR** (`in.edu.sbrpublicshorapur`).

## What's New in v2.2.0 (versionCode = 4)
- **Professional Page Borders on ALL Printouts & PDFs**: Unified institutional double-line A4 borders on every single-page and multipage PDF and native Android `PrintManager` printout (Student & Staff lists, Marks Cards, Hall Tickets, Fee Receipts, Attendance Reports, Certificates, Notices, and Star of the Week Honour Roll) while keeping the SBR Public School logo and letterhead completely clean and uncrossed.
- **Star of the Week Module (Classes 1 to 10)**: Full teacher nomination workflow (with configurable submission deadline defaulting to `3:15 PM IST`), Administrator approval/publishing queue, explicit manual notification option, searchable historical archive across all weeks, A4 bordered PDF export, and an attractive Home Page showcase.
- **Preserves All Existing Features**: Same `applicationId` (`in.edu.sbrpublicshorapur`), school logo/icon, no-zoom mobile layout, Student/Teacher/Administrator logins, permanent Firebase Firestore Cloud Storage v2 sync (30 tables), and transactional Fee Collection.

## Important: Upgrading an Already Installed APK Without Uninstalling
To install this update directly over your currently installed SBR Public School APK **without uninstalling** and **without losing login state or local settings**:
1. Keep the exact same `applicationId` (`in.edu.sbrpublicshorapur`) — already preserved in `app/build.gradle.kts`.
2. Ensure `versionCode` is higher than your currently installed build (`versionCode = 4`, `versionName = "2.2.0"` — already updated).
3. **Sign the release APK using the EXACT SAME `.jks` / `.keystore` signing key** that signed your currently installed APK. Do **not** generate a new keystore, because Android rejects in-place upgrades signed with a different certificate.

> Note: Because the installed Android app loads the live SBR Public School portal (`https://ais-pre-jwvzqgtwag2l7m3nmmbjah-511055873632.asia-northeast1.run.app`), all new web/backend features (PDF borders, Print borders, Star of the Week, and 30-table Cloud Sync) are **immediately live inside your existing installed APK** as soon as the app refreshes!

## How to Build the Signed Update APK (Android Studio)

1. Install **Android Studio Ladybug (2024.2+)** with **JDK 17** and **Android SDK Platform 35**.
2. Extract `SBR_Public_School_Android_Project.zip` on your computer.
3. Open Android Studio → **File → Open** → select the extracted `android` folder.
4. Wait for Gradle Sync to finish automatically.
5. Click **Build → Generate Signed App Bundle or APK → APK**.
6. Select your **original school `.jks` keystore file**, enter your keystore password, key alias, and key password, and select the **`release`** build variant.
7. The signed update APK will be created at:
   `app/release/app-release.apk`
8. Transfer `app-release.apk` to your Android phone and tap it — Android will prompt **"Do you want to update this app?"** and update cleanly in place.

### Optional: Command-Line Build with Custom Domain
```bash
./gradlew assembleRelease -PSBR_APP_BASE_URL=https://your-school-domain.in
```

