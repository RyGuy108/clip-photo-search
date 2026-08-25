import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { verifyReleaseReadiness } from '../scripts/verify-release-readiness.mjs';

describe('verifyReleaseReadiness', () => {
  it('accepts a complete development release configuration', async () => {
    const directory = await fixtureDirectory('TinyCLIP:MIT');

    const result = await verifyReleaseReadiness(directory, { publish: true });

    expect(result.ok).toBe(true);
    expect(result.problems).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('blocks strict publication checks for the research-only MobileCLIP checkpoint', async () => {
    const directory = await fixtureDirectory('MobileCLIP2-S0:research');

    const development = await verifyReleaseReadiness(directory);
    const publication = await verifyReleaseReadiness(directory, { publish: true });

    expect(development.ok).toBe(true);
    expect(development.warnings.join(' ')).toMatch(/not cleared for commercial use/iu);
    expect(publication.ok).toBe(false);
    expect(publication.problems.join(' ')).toMatch(/not cleared for commercial use/iu);
  });

  it('rejects local bundle identifiers and missing blocked permissions', async () => {
    const directory = await fixtureDirectory('TinyCLIP:MIT');
    const appPath = path.join(directory, 'app.json');
    const app = JSON.parse(await readFixture(appPath));
    app.expo.ios.bundleIdentifier = 'com.local.clip';
    app.expo.android.blockedPermissions = [];
    await writeFile(appPath, JSON.stringify(app));

    const result = await verifyReleaseReadiness(directory);

    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toMatch(/production reverse-domain/iu);
    expect(result.problems.join(' ')).toMatch(/READ_MEDIA_VIDEO/u);
  });
});

async function fixtureDirectory(modelId) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'clip-release-'));
  await Promise.all([
    mkdir(path.join(directory, 'assets/models'), { recursive: true }),
    mkdir(path.join(directory, 'docs'), { recursive: true }),
  ]);
  const identifier = 'com.exampleowner.clipsearch';
  const app = {
    expo: {
      name: 'CLIP Photo Search',
      version: '1.0.0',
      icon: './assets/icon.png',
      ios: {
        bundleIdentifier: identifier,
        buildNumber: '1',
        config: { usesNonExemptEncryption: false },
        privacyManifests: {
          NSPrivacyTracking: false,
          NSPrivacyCollectedDataTypes: [],
          NSPrivacyAccessedAPITypes: REQUIRED_PRIVACY_APIS.map((apiType) => ({
            NSPrivacyAccessedAPIType: apiType,
            NSPrivacyAccessedAPITypeReasons: ['fixture'],
          })),
        },
      },
      android: {
        package: identifier,
        versionCode: 1,
        adaptiveIcon: { foregroundImage: './assets/foreground.png' },
        permissions: [
          'android.permission.READ_MEDIA_IMAGES',
          'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
        ],
        blockedPermissions: [...REQUIRED_BLOCKED],
      },
      plugins: [
        [
          'expo-media-library',
          { savePhotosPermission: false, granularPermissions: ['photo'] },
        ],
        ['expo-splash-screen', { image: './assets/foreground.png' }],
      ],
    },
  };
  await Promise.all([
    writeFile(path.join(directory, 'app.json'), JSON.stringify(app)),
    writeFile(path.join(directory, 'package.json'), JSON.stringify({ version: '1.0.0' })),
    writeFile(
      path.join(directory, 'eas.json'),
      JSON.stringify({
        build: {
          preview: { distribution: 'internal' },
          production: { android: { buildType: 'app-bundle' } },
        },
      }),
    ),
    writeFile(
      path.join(directory, '.easignore'),
      [
        '!assets/models/image_encoder.onnx',
        '!assets/models/text_encoder.onnx',
        '!assets/models/tokenizer.json',
        '!assets/models/manifest.json',
      ].join('\n'),
    ),
    writeFile(
      path.join(directory, 'assets/models/manifest.json'),
      JSON.stringify({
        modelId,
        modelLicense: {
          name: modelId.startsWith('MobileCLIP') ? 'Research model terms' : 'MIT',
          url: 'https://exampleowner.invalid/model-license',
          commercialUse: !modelId.startsWith('MobileCLIP'),
        },
      }),
    ),
    writeFile(path.join(directory, 'assets/icon.png'), pngHeader(1254, 1254)),
    writeFile(path.join(directory, 'assets/foreground.png'), pngHeader(1254, 1254)),
    ...REQUIRED_DOCS.map((document) =>
      writeFile(path.join(directory, 'docs', document), '# Ready\n'),
    ),
  ]);
  return directory;
}

function pngHeader(width, height) {
  const contents = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(contents);
  contents.writeUInt32BE(width, 16);
  contents.writeUInt32BE(height, 20);
  return contents;
}

function readFixture(filePath) {
  return import('node:fs/promises').then(({ readFile }) => readFile(filePath, 'utf8'));
}

const REQUIRED_BLOCKED = [
  'android.permission.READ_MEDIA_VIDEO',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.ACCESS_MEDIA_LOCATION',
  'android.permission.SYSTEM_ALERT_WINDOW',
];

const REQUIRED_DOCS = [
  'PRIVACY.md',
  'ANDROID_RELEASE.md',
  'DEVICE_VALIDATION.md',
  'STORE_SUBMISSION.md',
  'THIRD_PARTY_NOTICES.md',
  'MODEL_REPLACEMENT.md',
];

const REQUIRED_PRIVACY_APIS = [
  'NSPrivacyAccessedAPICategoryFileTimestamp',
  'NSPrivacyAccessedAPICategoryDiskSpace',
  'NSPrivacyAccessedAPICategoryUserDefaults',
  'NSPrivacyAccessedAPICategorySystemBootTime',
];
