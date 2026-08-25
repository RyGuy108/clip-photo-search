import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REQUIRED_BLOCKED_PERMISSIONS = [
  'android.permission.READ_MEDIA_VIDEO',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.ACCESS_MEDIA_LOCATION',
  'android.permission.SYSTEM_ALERT_WINDOW',
];

const REQUIRED_DOCUMENTS = [
  'docs/PRIVACY.md',
  'docs/ANDROID_RELEASE.md',
  'docs/DEVICE_VALIDATION.md',
  'docs/STORE_SUBMISSION.md',
  'docs/THIRD_PARTY_NOTICES.md',
  'docs/MODEL_REPLACEMENT.md',
];

export async function verifyReleaseReadiness(projectRoot, options = {}) {
  const publish = options.publish === true;
  const problems = [];
  const warnings = [];
  const [appConfig, packageConfig, easConfig, modelManifest, easIgnore] = await Promise.all([
    readJson(path.join(projectRoot, 'app.json'), problems, 'app.json'),
    readJson(path.join(projectRoot, 'package.json'), problems, 'package.json'),
    readJson(path.join(projectRoot, 'eas.json'), problems, 'eas.json'),
    readJson(
      path.join(projectRoot, 'assets/models/manifest.json'),
      problems,
      'model manifest',
    ),
    readText(path.join(projectRoot, '.easignore'), problems, '.easignore'),
  ]);

  const expo = appConfig?.expo;
  if (!expo || typeof expo !== 'object') {
    problems.push('app.json must contain an expo configuration object');
  } else {
    verifyAppIdentity(expo, packageConfig, problems);
    await verifyArtwork(projectRoot, expo, problems);
    verifyPermissions(expo.android, problems);
    verifyMediaLibrary(expo.plugins, problems);
    verifySplash(expo.plugins, problems);
    if (expo.ios?.config?.usesNonExemptEncryption !== false) {
      problems.push('iOS export-compliance configuration must explicitly be false');
    }
    verifyPrivacyManifest(expo.ios?.privacyManifests, problems);
  }

  if (easConfig?.build?.production?.android?.buildType !== 'app-bundle') {
    problems.push('EAS production must build an Android app bundle');
  }
  if (!easConfig?.build?.preview || easConfig.build.preview.distribution !== 'internal') {
    problems.push('EAS preview must use internal distribution');
  }

  for (const requiredLine of [
    '!assets/models/image_encoder.onnx',
    '!assets/models/text_encoder.onnx',
    '!assets/models/tokenizer.json',
    '!assets/models/manifest.json',
  ]) {
    if (!easIgnore?.includes(requiredLine)) {
      problems.push(`.easignore must include ${requiredLine}`);
    }
  }

  for (const document of REQUIRED_DOCUMENTS) {
    await requireNonEmptyFile(path.join(projectRoot, document), problems, document);
  }

  if (typeof modelManifest?.modelId !== 'string' || !modelManifest.modelId) {
    problems.push('model manifest must identify the bundled embedding model');
  }
  if (
    typeof modelManifest?.modelLicense?.name !== 'string' ||
    typeof modelManifest?.modelLicense?.url !== 'string' ||
    typeof modelManifest?.modelLicense?.commercialUse !== 'boolean'
  ) {
    problems.push('model manifest must contain explicit model-license metadata');
  } else if (modelManifest.modelLicense.commercialUse !== true) {
    const message =
      `the bundled ${modelManifest.modelId ?? 'embedding model'} checkpoint is not cleared for commercial use by its recorded license; replace it or obtain separate rights before a commercial/public product release`;
    if (publish) problems.push(message);
    else warnings.push(message);
  }

  return { ok: problems.length === 0, problems, warnings };
}

function verifyAppIdentity(expo, packageConfig, problems) {
  if (typeof expo.name !== 'string' || expo.name.length < 2 || expo.name.length > 30) {
    problems.push('app name must contain 2–30 characters');
  }
  if (!/^\d+\.\d+\.\d+$/u.test(expo.version ?? '')) {
    problems.push('app version must use three-part semantic versioning');
  }
  if (packageConfig?.version !== expo.version) {
    problems.push('package.json and app.json versions must match');
  }
  const iosId = expo.ios?.bundleIdentifier;
  const androidId = expo.android?.package;
  if (!isProductionIdentifier(iosId) || !isProductionIdentifier(androidId)) {
    problems.push('iOS and Android identifiers must be production reverse-domain identifiers');
  } else if (iosId !== androidId) {
    problems.push('iOS and Android identifiers must match for this project');
  }
  if (!/^\d+$/u.test(expo.ios?.buildNumber ?? '') || Number(expo.ios.buildNumber) < 1) {
    problems.push('iOS buildNumber must be a positive integer string');
  }
  if (!Number.isInteger(expo.android?.versionCode) || expo.android.versionCode < 1) {
    problems.push('Android versionCode must be a positive integer');
  }
}

async function verifyArtwork(projectRoot, expo, problems) {
  const artwork = [
    ['app icon', expo.icon],
    ['Android adaptive icon', expo.android?.adaptiveIcon?.foregroundImage],
  ];
  for (const [label, configuredPath] of artwork) {
    if (typeof configuredPath !== 'string') {
      problems.push(`${label} path is missing`);
      continue;
    }
    const filePath = path.resolve(projectRoot, configuredPath);
    try {
      const contents = await readFile(filePath);
      const dimensions = pngDimensions(contents);
      if (!dimensions || dimensions.width !== dimensions.height || dimensions.width < 1024) {
        problems.push(`${label} must be a square PNG at least 1024×1024`);
      }
    } catch (error) {
      problems.push(`${label} is unavailable: ${safeError(error)}`);
    }
  }
}

function verifyPermissions(android, problems) {
  const requested = new Set(android?.permissions ?? []);
  const blocked = new Set(android?.blockedPermissions ?? []);
  for (const permission of [
    'android.permission.READ_MEDIA_IMAGES',
    'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
  ]) {
    if (!requested.has(permission)) problems.push(`Android must request ${permission}`);
  }
  for (const permission of REQUIRED_BLOCKED_PERMISSIONS) {
    if (!blocked.has(permission)) problems.push(`Android must block ${permission}`);
    if (requested.has(permission)) problems.push(`Android must not request ${permission}`);
  }
}

function verifySplash(plugins, problems) {
  const splash = (plugins ?? []).find(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen',
  );
  if (!splash || typeof splash[1]?.image !== 'string') {
    problems.push('expo-splash-screen must be configured with an image');
  }
}

function verifyMediaLibrary(plugins, problems) {
  const mediaLibrary = (plugins ?? []).find(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-media-library',
  );
  const options = mediaLibrary?.[1];
  if (options?.savePhotosPermission !== false) {
    problems.push('expo-media-library must disable the unused save-photos permission');
  }
  if (
    !Array.isArray(options?.granularPermissions) ||
    options.granularPermissions.length !== 1 ||
    options.granularPermissions[0] !== 'photo'
  ) {
    problems.push('expo-media-library must request only granular photo access');
  }
}

function verifyPrivacyManifest(manifest, problems) {
  if (manifest?.NSPrivacyTracking !== false) {
    problems.push('iOS privacy manifest must explicitly disable tracking');
  }
  if (!Array.isArray(manifest?.NSPrivacyCollectedDataTypes)) {
    problems.push('iOS privacy manifest must declare its collected-data list');
  }
  const declaredTypes = new Set(
    (manifest?.NSPrivacyAccessedAPITypes ?? []).map((item) => item.NSPrivacyAccessedAPIType),
  );
  for (const apiType of [
    'NSPrivacyAccessedAPICategoryFileTimestamp',
    'NSPrivacyAccessedAPICategoryDiskSpace',
    'NSPrivacyAccessedAPICategoryUserDefaults',
    'NSPrivacyAccessedAPICategorySystemBootTime',
  ]) {
    if (!declaredTypes.has(apiType)) problems.push(`iOS privacy manifest must declare ${apiType}`);
  }
}

function isProductionIdentifier(value) {
  return (
    typeof value === 'string' &&
    /^(?:[A-Za-z][A-Za-z0-9]*\.){2,}[A-Za-z][A-Za-z0-9]*$/u.test(value) &&
    !/(?:^|\.)(?:local|example|test)(?:\.|$)/iu.test(value)
  );
}

function pngDimensions(contents) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (contents.length < 24 || !contents.subarray(0, 8).equals(signature)) return null;
  return { width: contents.readUInt32BE(16), height: contents.readUInt32BE(20) };
}

async function readJson(filePath, problems, label) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch (error) {
    problems.push(`${label} could not be read: ${safeError(error)}`);
    return null;
  }
}

async function readText(filePath, problems, label) {
  try {
    return await readFile(filePath, 'utf8');
  } catch (error) {
    problems.push(`${label} could not be read: ${safeError(error)}`);
    return null;
  }
}

async function requireNonEmptyFile(filePath, problems, label) {
  try {
    if ((await stat(filePath)).size === 0) problems.push(`${label} must not be empty`);
  } catch (error) {
    problems.push(`${label} is unavailable: ${safeError(error)}`);
  }
}

function safeError(error) {
  return error instanceof Error ? error.message : String(error);
}

async function main() {
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const publish = process.argv.includes('--publish');
  const result = await verifyReleaseReadiness(projectRoot, { publish });
  for (const warning of result.warnings) process.stderr.write(`Release warning: ${warning}\n`);
  if (!result.ok) {
    process.stderr.write(`Release readiness failed:\n- ${result.problems.join('\n- ')}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    publish ? 'Publish readiness verified.\n' : 'Development release readiness verified.\n',
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
