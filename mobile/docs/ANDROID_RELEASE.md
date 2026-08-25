# Android release checklist

CLIP Photo Search requests recurring access to images because its core feature is maintaining a searchable index of the user's available photo library. A one-time system picker cannot provide complete or continuously refreshed library search.

Google Play approval is not automatic. Before publishing any build that contains `READ_MEDIA_IMAGES`, complete the Photo and Video Permissions declaration in Play Console and show why broad access is essential to the app's primary purpose.

## Permission boundary

The app is intentionally configured to:

- Request image access, including Android 14 selected-photo access
- Keep legacy read access where Expo needs it for older Android versions
- Block video access, write access, and precise media-location access
- Block Android's overlay-window permission, even if a development dependency contributes it
- Request photo permission only when the user starts indexing
- Support limited access and let the user reopen the system selection UI
- Continue safely when an asset becomes unavailable

After every dependency or Expo SDK upgrade, regenerate the native projects and inspect the merged permissions:

```bash
pnpm prebuild
rg "uses-permission" android/app/src/main/AndroidManifest.xml
cd android
./gradlew :app:processReleaseMainManifest
find app/build/intermediates -path '*merged*' -name AndroidManifest.xml
```

The generated source manifest represents blocked permissions with `tools:node="remove"`; those removal declarations are expected there. Inspect Gradle's merged release manifest to confirm that the permissions are actually absent.

The intended sensitive media permissions are `READ_MEDIA_IMAGES`, `READ_MEDIA_VISUAL_USER_SELECTED`, and legacy `READ_EXTERNAL_STORAGE` with Expo's Android-version limit. The final merged manifest must not contain `READ_MEDIA_VIDEO`, `WRITE_EXTERNAL_STORAGE`, `ACCESS_MEDIA_LOCATION`, or `SYSTEM_ALERT_WINDOW`.

## Play Console declaration

Use the Photos and Videos permission declaration presented under **App content** after uploading an Android App Bundle.

Suggested core-function explanation:

> CLIP Photo Search is an on-device photo-library search application. Its primary user-visible feature builds and refreshes a semantic index across the photo library the user makes available, then retrieves matching photos from plain-English searches. Persistent image-library access is required to discover the library, keep the index synchronized as photos change, and return complete search results. A one-time picker cannot provide that ongoing library-wide functionality.

Record a reviewer video that shows:

1. Launching the app before photo access is granted
2. Pressing **Index photos**, followed by the system permission prompt
3. Completing an index and searching for two visibly different subjects
4. Switching to selected-photo access and using **Manage** to change the selection
5. Refreshing the index so inaccessible entries are removed
6. Enabling **Read visible text**, refreshing, and finding a screenshot or receipt by its text

Keep the store listing centered on library search. Permission-review claims should match the shipped UI exactly.

## Data safety and privacy review

Confirm before each release that:

- Photos, OCR text, model embeddings, and search queries are not uploaded
- The ONNX models ship in the app bundle and inference stays on-device
- Benchmark reports contain device/model timings and counts, not filenames, OCR text, photos, queries, or embeddings
- Removing the app removes its SQLite index through normal platform app-data deletion
- The published privacy policy matches [`PRIVACY.md`](PRIVACY.md)

If Google Play rejects broad access, do not describe the app as compliant without changing the product. A picker-only edition would search only explicitly selected items and would need separate UX, manifest, and store copy.

Official references:

- [Google Play restricted-permissions guidance](https://support.google.com/googleplay/android-developer/answer/16935362)
- [Google Play permission declaration process](https://support.google.com/googleplay/android-developer/answer/9214102)
- [Android selected-photo access](https://developer.android.com/about/versions/14/changes/partial-photo-video-access)
- [Expo permission configuration](https://docs.expo.dev/guides/permissions/)
