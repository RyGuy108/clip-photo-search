import { execFile } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { describe, expect, it } from 'vitest';

import {
  analyzeBenchmarks,
  renderMarkdown,
  validateReportPrivacy,
} from '../scripts/summarize-benchmarks.mjs';

const budgets = {
  requirePhysicalDevice: true,
  minimumIndexedPhotos: 20,
  minimumImageSamples: 3,
  maximum: {
    modelReadyMs: 10_000,
    imageEmbeddingMeanMs: 1_500,
    textEmbeddingMeanMs: 750,
    vectorSearchMeanMs: 250,
    ocrMeanMs: 2_000,
    ocrFailureRate: 0.2,
  },
};
const execFileAsync = promisify(execFile);

describe('benchmark analyzer', () => {
  it('passes a private physical-device report within budget', () => {
    const analysis = analyzeBenchmarks([fixtureReport()], budgets);

    expect(analysis.passed).toBe(true);
    expect(renderMarkdown(analysis)).toContain('**PASS**');
  });

  it('fails simulator reports and slow metrics', () => {
    const report = fixtureReport();
    report.device.physical = false;
    report.timing.imageEmbedding.meanMs = 2_000;

    const analysis = analyzeBenchmarks([report], budgets);

    expect(analysis.passed).toBe(false);
    expect(analysis.evaluations[0].issues.join(' ')).toMatch(/simulator|emulator/u);
    expect(analysis.evaluations[0].issues.join(' ')).toMatch(/image embedding/u);
  });

  it('rejects accidental filenames and local URIs', () => {
    expect(() => validateReportPrivacy({ filename: 'receipt.jpg' })).toThrow(/private fields/u);
    expect(() => validateReportPrivacy({ error: 'file:///private/photo.jpg' })).toThrow(
      /private local URI/u,
    );
  });

  it('runs the command-line report with the default budget file', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'clip-benchmark-'));
    const reportPath = path.join(directory, 'physical.json');
    await writeFile(reportPath, JSON.stringify(fixtureReport()));

    const { stdout } = await execFileAsync(process.execPath, [
      path.resolve('scripts/summarize-benchmarks.mjs'),
      reportPath,
    ]);

    expect(stdout).toContain('Overall: **PASS**');
  });
});

function fixtureReport() {
  return {
    generatedAt: '2026-08-25T12:00:00.000Z',
    device: {
      physical: true,
      manufacturer: 'Example',
      modelName: 'Phone',
      modelId: 'phone1',
      osName: 'Android',
      osVersion: '16',
    },
    model: { id: 'model' },
    library: {
      indexedPhotos: 100,
      sampledPhotos: 5,
      ocrEnabled: true,
      ocrSampledPhotos: 5,
      ocrFailedPhotos: 0,
    },
    background: { available: true, registered: true, lastRun: null, recentRuns: [] },
    timing: {
      modelWasCached: true,
      modelReadyMs: 100,
      imageEmbedding: { meanMs: 200, p95Ms: 250, samples: 5 },
      textEmbedding: { meanMs: 20, p95Ms: 25, samples: 5 },
      vectorSearch: { meanMs: 15, p95Ms: 20, samples: 5 },
      ocr: { meanMs: 100, p95Ms: 120, samples: 5 },
    },
  };
}
