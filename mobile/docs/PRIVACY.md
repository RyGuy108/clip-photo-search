# Privacy summary

CLIP Photo Search is designed to process photo libraries locally.

## Data used on the device

With the user's permission, the app reads available images and basic photo metadata so it can create a searchable index. If **Read visible text** is enabled, the app also extracts text from images using Android ML Kit or Apple Vision.

The local app database can contain:

- Photo-library identifiers and local file references
- Image dimensions, timestamps, and screenshot status
- Numeric image embeddings used for similarity search
- OCR text when the user enables that option
- Index checkpoints, aggregate background-run history, and device benchmark timings

## Data leaving the device

The app does not include an account, analytics SDK, advertising SDK, or application server. It does not upload photos, OCR text, embeddings, or search queries.

The user can explicitly open the operating system's share sheet for a benchmark report. That report contains performance timings, device/model details, aggregate photo counts, and up to 20 aggregate background-run records. Persisted background errors contain only an error class, not the underlying message. The report does not contain photos, filenames, OCR text, search queries, local photo URIs, or embeddings. The user chooses whether and where to share it.

On iOS, enabling **Include iCloud originals** can ask Apple's photo library to download an original to the device during a foreground refresh. That transfer is handled by the operating-system photo service, not by an application server.

## User control

Photo access can be denied, limited to selected photos, expanded, or revoked through the operating system. The app provides a **Manage** action when access is limited. Refreshing the index reconciles entries with the photos that are currently available. Background indexing is not enabled until a manual index completes successfully. Uninstalling the app removes its private local database through normal operating-system app-data deletion.

The in-app **Privacy & data** screen summarizes this behavior. **Clear local index** first pauses background indexing, then deletes app-created photo references, embeddings, OCR text, and the indexing checkpoint without deleting or modifying any original photo. A later manual index enables background refresh again. Aggregate background diagnostics and app preferences remain so the app can continue to explain device behavior; uninstalling removes those remaining records.

## Store disclosure basis

Under the current binary, user data is processed only on the device and is not collected or shared by the developer. Both Apple and Google state that data accessed and processed only on the device is not treated as collected for their store privacy questionnaires. These answers must be revisited if analytics, crash reporting, accounts, an application server, or any networked SDK is added.

A public HTTPS version of this policy and a support URL must be supplied through the store accounts before submission.
