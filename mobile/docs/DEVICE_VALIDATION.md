# Physical-device validation

This workflow turns the remaining device testing into comparable evidence rather than screenshots and anecdotes. Use preview builds for production-like behavior and development builds only when manually triggering a background task.

## 1. Create installable builds

Run EAS commands from the `mobile` directory. The first command links the app to an Expo project and requires an Expo account. It can add `extra.eas.projectId` to the app configuration.

```bash
pnpm verify:release
npx eas-cli@latest init
npx eas-cli@latest build --platform android --profile preview
npx eas-cli@latest build --platform ios --profile preview
```

The preview profile produces an installable Android APK and an internally distributed iOS build. iOS physical devices must be registered for ad hoc provisioning. The generated ONNX files are not committed to Git, so `.easignore` explicitly includes them in the private build upload and the pre-install hook verifies their sizes and SHA-256 hashes.

Use the `development` profile when you need the in-app **Test background** action. Use `production` only after preview validation and store credentials are ready.

## 2. Collect benchmark reports

For each device configuration:

1. Install a fresh preview build.
2. Grant access to at least 20 representative photos.
3. Index the library with OCR disabled and run **Benchmark**.
4. Share the JSON into `mobile/benchmark-reports` with a name such as `pixel-9-android-16-no-ocr.json`.
5. Enable OCR, refresh the index, benchmark again, and save a second report.
6. Repeat after the app has been restarted to capture cached-model behavior.

Aggregate the reports and apply the configurable budgets:

```bash
pnpm benchmarks -- --output benchmark-summary.md benchmark-reports/*.json
```

The command exits unsuccessfully if a report came from a simulator, has too few samples/photos, exceeds a budget in `benchmark-budgets.json`, or includes a forbidden private field or local photo URI. The budgets are initial guardrails; revise them from a representative device set, not just to make one failing device pass.

## 3. Validate background indexing

Expo background tasks are deferrable. A 15-minute minimum interval is not a promise that the task will run after 15 minutes, and Android behavior can differ by manufacturer.

For each device:

1. Complete a foreground index, then add at least ten new photos.
2. Open the app once so the background task is registered, then leave normally without force-stopping it.
3. Keep the device on its normal battery settings and connected to power and a network overnight.
4. Reopen the app, select **Refresh diagnostics**, and record the run count, failures, expirations, and indexed-photo total.
5. Run and share another benchmark; the report includes the last 20 aggregate background runs.
6. Repeat with the manufacturer's battery restriction enabled, then with the app exempted, and document the difference.

On Android, inspect WorkManager scheduling while the device is connected with `adb`:

```bash
adb shell dumpsys jobscheduler | rg -A 40 -m 1 "JOB #.*com.ryanshankar.clipphotosearch"
```

On iOS, background scheduling must be tested on a physical device. A development build can use **Test background** to verify the task wiring, but only an overnight preview-build test validates system scheduling behavior.

## Suggested device matrix

- One currently supported iPhone, plus one older supported iPhone if available
- One Pixel or other close-to-AOSP Android device
- One Samsung device
- One additional Android manufacturer relevant to the intended audience, especially if it applies aggressive battery restrictions

## Acceptance criteria

- No crashes or corrupt indexes during foreground or background work
- Newly added local photos eventually become searchable
- Interrupted or expired work resumes without duplicating or deleting valid entries
- OCR failures do not create a repeated background retry loop
- Limited photo access can be changed and reconciled safely
- Benchmark gates pass on every supported baseline device or have a documented, approved exception
