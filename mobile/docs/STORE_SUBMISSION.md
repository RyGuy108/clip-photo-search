# Store submission packet

This file contains the copy and review answers that can be prepared before any developer account is created. Re-check every answer against the exact binary uploaded to each store.

## Publication blockers

- The bundled `MobileCLIP2-S0` checkpoint is covered by Apple's research-model terms, which exclude commercial product use. Before a commercial or public product release, replace the checkpoint with a model whose weights permit the intended distribution or obtain separate written rights. `pnpm verify:publish` intentionally fails while this checkpoint is bundled.
- Confirm `com.ryanshankar.clipphotosearch` as the permanent iOS bundle ID and Android package name before the first store upload. These identifiers become difficult or impossible to change afterward.
- Publish the privacy and support content at public HTTPS URLs. The stores require URLs; hosting is intentionally not assumed by this repository.

## Shared identity

- App name: `CLIP Photo Search`
- Version: `1.0.0`
- Primary category: Photo & Video
- Secondary iOS category: Utilities
- Default language: English (U.S.)
- Account/login: None
- Purchases/subscriptions: None
- Advertising: None

## Apple App Store copy

Subtitle:

> Private photo search

Promotional text:

> Find the photo you remember by describing it. Search and optional OCR run privately on your device, with no account or cloud index.

Description:

> Find photos by describing what you remember: “dog on a beach,” “snowy mountain,” or “flight screenshots from 2025.”
>
> CLIP Photo Search builds a private semantic index on your device, then compares plain-English searches with your photos. No manual tags, filenames, training, account, analytics, advertising, or application server are required.
>
> • Search available photos with natural language
> • Refresh an incremental local index as your library changes
> • Use limited photo access and change the selection at any time
> • Optionally read visible text in screenshots and receipts on device
> • Optionally download iCloud originals during a foreground refresh
> • Clear the local index without changing original photos
>
> Background refresh is best effort and scheduled by the operating system. Search quality and indexing speed vary by device and photo library.

Keywords (100 bytes or fewer):

`semantic,offline,private,images,OCR,screenshot,receipt,gallery,natural language`

Review notes:

> CLIP Photo Search has no account or server. On first launch, tap “Index photos” to trigger the photo-library permission prompt. Background indexing is registered only after that manual index succeeds. Indexing and model inference occur locally. “Read visible text” is opt-in and uses on-device OCR. “Include iCloud originals” appears only on iOS and allows Apple's photo service to download cloud-only originals during a foreground refresh. The diagnostics benchmark is local; sharing its aggregate JSON requires an explicit share-sheet action. “Privacy & data” explains processing, and “Clear local index” pauses background indexing and removes app-created records without modifying photos. A later manual index enables background refresh again.

## Google Play copy

Short description (80 characters or fewer):

> Find photos with plain English using a private, on-device search index.

Full description:

> Describe the photo you remember and find the closest matches in your library. Search for ideas such as “dog on a beach,” “snowy mountain,” or “flight screenshots from 2025.”
>
> CLIP Photo Search creates a semantic index locally on your device. Your photos, search queries, OCR text, and embeddings are not sent to an application server.
>
> Features include natural-language photo search, incremental library refreshes, selected-photo access on supported Android versions, optional on-device text recognition for screenshots and receipts, and a control that clears the local index without changing original photos.
>
> No account, manual tagging, advertising, analytics, subscription, or model training is required. Background refresh timing is controlled by Android, and performance varies by device and library size.

The broad photo-access explanation and reviewer-video sequence are maintained in [`ANDROID_RELEASE.md`](ANDROID_RELEASE.md).

## Privacy questionnaires

Current code-level answers:

- Apple App Privacy: **Data Not Collected**. Apple's definition excludes data processed only on the device. Re-answer if any network service, telemetry, crash reporting, or third-party SDK behavior changes.
- Google Play Data safety: no user data is collected or shared by the developer. The app accesses photos only on the device. Re-answer if the shipped dependency or network behavior changes.
- Tracking: no
- Advertising ID: not used
- Account deletion: not applicable because the app has no account
- Data encrypted in transit: not applicable to app-server traffic because there is no application server
- User-requested deletion: **Clear local index** pauses background indexing and removes app-created photo references, OCR text, and embeddings; uninstalling removes the remaining private app data
- iOS export compliance: the app declares that it does not use non-exempt encryption. Re-evaluate this answer after adding any networking or cryptography dependency.

## Content and age-rating preparation

- The app does not ship user-generated content, web browsing, gambling, contests, commerce, health advice, violence, sexual content, or social features.
- User photos can contain arbitrary personal content, but they remain in the user's private library and are not distributed by the app.
- Answer store age-rating questionnaires from the shipped binary rather than copying a numeric rating from this document.
- The app does not claim to be designed for children.

## Required external assets and fields

These cannot be finalized from source code alone:

- Public privacy-policy URL
- Public support URL and support contact details
- App Store copyright holder and SKU
- Store availability, pricing, tax, and trader-status choices
- Screenshots captured from the final release binary using a fictional/demo photo library
- Google Play 512×512 store icon and 1024×500 feature graphic exports derived from the final approved artwork
- Reviewer video for the Android broad-photo-access declaration
- Final model-rights evidence for the exact bundled checkpoint

Use one to ten screenshots per store surface. A useful sequence is: plain-English results, incremental indexing, screenshot/receipt OCR, selected-photo management, and the local privacy/data controls. Do not expose a real personal photo library in submission assets.

## Pre-upload commands

```bash
pnpm check
pnpm exec expo install --check
pnpm exec expo prebuild --no-install --clean
pnpm verify:publish
```

The final command is expected to fail until the model-rights blocker above is resolved.
