import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import jpeg from 'jpeg-js';
import * as ort from 'onnxruntime-react-native';

import { ClipTokenizer, type TokenizerData } from './tokenizer';

declare const require: (path: string) => unknown;

type ModelManifest = {
  formatVersion: number;
  modelId: string;
  modelLicense: {
    name: string;
    url: string;
    commercialUse: boolean;
  };
  embeddingDimensions: number;
  imageSize: number;
  imageMean: [number, number, number];
  imageStd: [number, number, number];
  textQuantization: 'dynamic-uint8' | 'none';
  validation: {
    queryCount: number;
    minimumTextCosine: number;
    meanTextCosine: number;
    embeddingDimensions: number;
  };
  modelFiles: {
    imageEncoder: ModelFileMetadata;
    textEncoder: ModelFileMetadata;
  };
};

type ModelFileMetadata = {
  bytes: number;
  sha256: string;
};

const manifest = require('../assets/models/manifest.json') as ModelManifest;
const tokenizerData = require('../assets/models/tokenizer.json') as TokenizerData;
const imageModelModule = require('../assets/models/image_encoder.onnx') as number;
const textModelModule = require('../assets/models/text_encoder.onnx') as number;

validateManifest(manifest);

export function mobileClipManifest(): Readonly<ModelManifest> {
  return manifest;
}

export class MobileClipModel {
  private constructor(
    readonly modelId: string,
    private readonly imageSession: ort.InferenceSession,
    private readonly textSession: ort.InferenceSession,
    private readonly tokenizer: ClipTokenizer,
  ) {}

  static async load(): Promise<MobileClipModel> {
    const [imagePath, textPath] = await Promise.all([
      localAssetPath(imageModelModule),
      localAssetPath(textModelModule),
    ]);
    let imageSession: ort.InferenceSession;
    let textSession: ort.InferenceSession;
    try {
      [imageSession, textSession] = await Promise.all([
        ort.InferenceSession.create(imagePath),
        ort.InferenceSession.create(textPath),
      ]);
    } catch (error) {
      throw new Error(
        `Could not load the ${manifest.textQuantization} MobileCLIP models: ${errorMessage(error)}`,
      );
    }
    return new MobileClipModel(
      manifest.modelId,
      imageSession,
      textSession,
      new ClipTokenizer(tokenizerData),
    );
  }

  async embedText(text: string): Promise<Float32Array> {
    const tokens = this.tokenizer.encode(text);
    const tensor = new ort.Tensor('int32', tokens, [1, tokens.length]);
    const outputs = await this.textSession.run({ text: tensor });
    return normalizedOutput(outputs.embedding, manifest.embeddingDimensions);
  }

  async embedImage(uri: string, width: number, height: number): Promise<Float32Array> {
    const image = await imageTensor(uri, width, height);
    const outputs = await this.imageSession.run({ image });
    return normalizedOutput(outputs.embedding, manifest.embeddingDimensions);
  }
}

let modelPromise: Promise<MobileClipModel> | undefined;

export function loadMobileClip(): Promise<MobileClipModel> {
  modelPromise ??= MobileClipModel.load();
  return modelPromise;
}

export function isMobileClipLoaded(): boolean {
  return modelPromise !== undefined;
}

async function localAssetPath(moduleId: number): Promise<string> {
  const asset = Asset.fromModule(moduleId);
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error(`Could not load model asset ${asset.name}`);
  return asset.localUri;
}

async function imageTensor(
  uri: string,
  sourceWidth: number,
  sourceHeight: number,
): Promise<ort.Tensor> {
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    throw new Error('Cannot embed a photo with invalid dimensions');
  }
  const size = manifest.imageSize;
  const scale = size / Math.min(sourceWidth, sourceHeight);
  const resizedWidth = Math.max(size, Math.round(sourceWidth * scale));
  const resizedHeight = Math.max(size, Math.round(sourceHeight * scale));
  const context = ImageManipulator.manipulate(uri);
  context.resize({ width: resizedWidth, height: resizedHeight });
  context.crop({
    originX: Math.floor((resizedWidth - size) / 2),
    originY: Math.floor((resizedHeight - size) / 2),
    width: size,
    height: size,
  });
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 1 });
  const temporaryFile = new File(saved.uri);
  const imageBytes = await temporaryFile.bytes();
  temporaryFile.delete();
  const decoded = jpeg.decode(imageBytes, { useTArray: true });
  const tensorData = new Float32Array(3 * size * size);
  const planeSize = size * size;
  for (let pixel = 0; pixel < planeSize; pixel += 1) {
    const rgbaOffset = pixel * 4;
    for (let channel = 0; channel < 3; channel += 1) {
      const value = decoded.data[rgbaOffset + channel] ?? 0;
      const mean = manifest.imageMean[channel] ?? 0;
      const standardDeviation = manifest.imageStd[channel] ?? 1;
      tensorData[channel * planeSize + pixel] =
        (value / 255 - mean) / standardDeviation;
    }
  }
  return new ort.Tensor('float32', tensorData, [1, 3, size, size]);
}

function normalizedOutput(tensor: ort.Tensor | undefined, expectedDimensions: number): Float32Array {
  if (!tensor || !(tensor.data instanceof Float32Array)) {
    throw new Error('MobileCLIP returned an unexpected output tensor');
  }
  if (tensor.data.length !== expectedDimensions) {
    throw new Error(
      `MobileCLIP returned ${tensor.data.length} values; expected ${expectedDimensions}`,
    );
  }
  const output = Float32Array.from(tensor.data);
  let magnitude = 0;
  for (const value of output) magnitude += value * value;
  magnitude = Math.sqrt(magnitude);
  if (!magnitude) throw new Error('MobileCLIP returned a zero vector');
  for (let index = 0; index < output.length; index += 1) {
    output[index] = (output[index] ?? 0) / magnitude;
  }
  return output;
}

function validateManifest(candidate: ModelManifest): void {
  const validHash = /^[a-f0-9]{64}$/u;
  if (candidate.formatVersion !== 2) throw new Error('Unsupported MobileCLIP manifest version');
  if (!candidate.modelId || candidate.embeddingDimensions <= 0 || candidate.imageSize <= 0) {
    throw new Error('MobileCLIP manifest is incomplete');
  }
  if (
    !candidate.modelLicense?.name ||
    !/^https:\/\//u.test(candidate.modelLicense.url) ||
    typeof candidate.modelLicense.commercialUse !== 'boolean'
  ) {
    throw new Error('MobileCLIP model-license metadata is incomplete');
  }
  if (
    candidate.validation.embeddingDimensions !== candidate.embeddingDimensions ||
    candidate.validation.minimumTextCosine < 0.94
  ) {
    throw new Error('MobileCLIP export did not pass compatibility validation');
  }
  for (const metadata of Object.values(candidate.modelFiles)) {
    if (metadata.bytes <= 0 || !validHash.test(metadata.sha256)) {
      throw new Error('MobileCLIP model-file metadata is invalid');
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
