import {
  AssetField,
  MediaSubtype,
  MediaType,
  Query,
  getPermissionsAsync,
  presentPermissionsPicker,
  requestPermissionsAsync,
} from 'expo-media-library';
import { getAssetInfoAsync } from 'expo-media-library/legacy';
import { Platform } from 'react-native';

import type { PhotoAccess, PhotoRecord } from './types';

export type PhotoAssetPage = {
  photos: PhotoRecord[];
  assetIds: string[];
  scannedCount: number;
  cloudOnlyCount: number;
  unavailableCount: number;
};

export type PhotoAssetPageOptions = {
  downloadCloudAssets?: boolean;
};

export async function requestPhotoAccess(): Promise<Exclude<PhotoAccess, 'none'>> {
  const permission = await requestPermissionsAsync(false, ['photo']);
  if (!permission.granted) throw new Error('Photo-library permission is required to index photos.');
  return permission.accessPrivileges === 'limited' ? 'limited' : 'all';
}

export async function photoAccessStatus(): Promise<PhotoAccess> {
  const permission = await getPermissionsAsync(false, ['photo']);
  if (!permission.granted) return 'none';
  return permission.accessPrivileges === 'limited' ? 'limited' : 'all';
}

export async function manageLimitedPhotoAccess(): Promise<PhotoAccess> {
  await presentPermissionsPicker(['photo']);
  return photoAccessStatus();
}

export async function photoAssetPage(
  offset: number,
  limit: number,
  options: PhotoAssetPageOptions = {},
): Promise<PhotoAssetPage> {
  const assets = await new Query()
    .eq(AssetField.MEDIA_TYPE, MediaType.IMAGE)
    .orderBy({ key: AssetField.CREATION_TIME, ascending: true })
    .offset(offset)
    .limit(limit)
    .exe();

  const records: PhotoRecord[] = [];
  let cloudOnlyCount = 0;
  let unavailableCount = 0;
  for (const asset of assets) {
    try {
      const inCloud = Platform.OS === 'ios' && (await asset.getIsInCloud());
      if (inCloud && !options.downloadCloudAssets) {
        cloudOnlyCount += 1;
        continue;
      }
      records.push(inCloud ? await downloadCloudPhoto(asset.id) : await localPhoto(asset));
    } catch {
      unavailableCount += 1;
    }
  }
  return {
    photos: records,
    assetIds: assets.map((asset) => asset.id),
    scannedCount: assets.length,
    cloudOnlyCount,
    unavailableCount,
  };
}

type MediaAsset = Awaited<ReturnType<Query['exe']>>[number];

async function localPhoto(asset: MediaAsset): Promise<PhotoRecord> {
  const info = await asset.getInfo();
  const location = Platform.OS === 'ios' ? await asset.getLocation().catch(() => null) : null;
  const subtypes = Platform.OS === 'ios' ? await asset.getMediaSubtypes().catch(() => []) : [];
  return photoRecord({
    assetId: asset.id,
    uri: info.uri,
    filename: info.filename,
    width: info.width,
    height: info.height,
    creationTime: info.creationTime,
    modificationTime: info.modificationTime,
    latitude: location?.latitude ?? null,
    longitude: location?.longitude ?? null,
    isScreenshot: subtypes.includes(MediaSubtype.SCREENSHOT),
    ocrText: null,
  });
}

async function downloadCloudPhoto(assetId: string): Promise<PhotoRecord> {
  const legacyId = assetId.startsWith('ph://') ? assetId.slice('ph://'.length) : assetId;
  const info = await getAssetInfoAsync(legacyId, { shouldDownloadFromNetwork: true });
  if (!info.localUri) throw new Error(`iCloud did not provide a local file for ${info.filename}`);
  return photoRecord({
    assetId,
    uri: info.localUri,
    filename: info.filename,
    width: info.width,
    height: info.height,
    creationTime: info.creationTime,
    modificationTime: info.modificationTime,
    latitude: info.location?.latitude ?? null,
    longitude: info.location?.longitude ?? null,
    isScreenshot: info.mediaSubtypes?.includes('screenshot') ?? false,
    ocrText: null,
  });
}

function photoRecord(photo: PhotoRecord): PhotoRecord {
  return {
    ...photo,
    isScreenshot:
      photo.isScreenshot || /screen[ _-]?shot|screenshot/iu.test(photo.filename),
  };
}
