import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const FORBIDDEN_KEYS = new Set([
  'assetId',
  'embedding',
  'embeddings',
  'filename',
  'ocrText',
  'photoUri',
  'query',
  'searchQuery',
  'uri',
]);
const PRIVATE_URI = /(?:content|file|ph):\/\//iu;

export function analyzeBenchmarks(reports, budgets) {
  const evaluations = reports.map((report) => evaluateReport(report, budgets));
  const groups = new Map();
  for (const evaluation of evaluations) {
    const key = `${evaluation.device} · ${evaluation.os}`;
    const group = groups.get(key) ?? [];
    group.push(evaluation);
    groups.set(key, group);
  }

  return {
    passed: evaluations.every((evaluation) => evaluation.passed),
    reportCount: evaluations.length,
    physicalDeviceCount: evaluations.filter((evaluation) => evaluation.physical).length,
    deviceCount: groups.size,
    evaluations,
    devices: [...groups.entries()].map(([device, deviceReports]) => ({
      device,
      reports: deviceReports.length,
      passed: deviceReports.every((report) => report.passed),
      averageImageEmbeddingMs: average(
        deviceReports.map((report) => report.metrics.imageEmbeddingMeanMs),
      ),
      averageTextEmbeddingMs: average(
        deviceReports.map((report) => report.metrics.textEmbeddingMeanMs),
      ),
      averageVectorSearchMs: average(
        deviceReports.map((report) => report.metrics.vectorSearchMeanMs),
      ),
    })),
  };
}

export function evaluateReport(report, budgets) {
  validateReportPrivacy(report);
  validateReportShape(report);
  const recentRuns = Array.isArray(report.background?.recentRuns)
    ? report.background.recentRuns
    : report.background?.lastRun
      ? [report.background.lastRun]
      : [];
  const ocrAttempts =
    numberValue(report.library.ocrSampledPhotos) + numberValue(report.library.ocrFailedPhotos);
  const metrics = {
    modelReadyMs: numberOrNull(report.timing.modelReadyMs),
    imageEmbeddingMeanMs: numberOrNull(report.timing.imageEmbedding.meanMs),
    textEmbeddingMeanMs: numberOrNull(report.timing.textEmbedding.meanMs),
    vectorSearchMeanMs: numberOrNull(report.timing.vectorSearch.meanMs),
    ocrMeanMs: numberOrNull(report.timing.ocr.meanMs),
    ocrFailureRate:
      report.library.ocrEnabled && ocrAttempts > 0
        ? numberValue(report.library.ocrFailedPhotos) / ocrAttempts
        : null,
  };
  const issues = [];
  if (budgets.requirePhysicalDevice && !report.device.physical) {
    issues.push('report was collected on a simulator or emulator');
  }
  if (numberValue(report.library.indexedPhotos) < budgets.minimumIndexedPhotos) {
    issues.push(
      `indexed photo count is below ${budgets.minimumIndexedPhotos}`,
    );
  }
  if (numberValue(report.library.sampledPhotos) < budgets.minimumImageSamples) {
    issues.push(`image sample count is below ${budgets.minimumImageSamples}`);
  }
  checkMaximum(issues, 'model ready', metrics.modelReadyMs, budgets.maximum?.modelReadyMs);
  checkMaximum(
    issues,
    'image embedding mean',
    metrics.imageEmbeddingMeanMs,
    budgets.maximum?.imageEmbeddingMeanMs,
  );
  checkMaximum(
    issues,
    'text embedding mean',
    metrics.textEmbeddingMeanMs,
    budgets.maximum?.textEmbeddingMeanMs,
  );
  checkMaximum(
    issues,
    'vector search mean',
    metrics.vectorSearchMeanMs,
    budgets.maximum?.vectorSearchMeanMs,
  );
  if (report.library.ocrEnabled) {
    checkMaximum(issues, 'OCR mean', metrics.ocrMeanMs, budgets.maximum?.ocrMeanMs);
    checkMaximum(
      issues,
      'OCR failure rate',
      metrics.ocrFailureRate,
      budgets.maximum?.ocrFailureRate,
      false,
    );
  }

  return {
    passed: issues.length === 0,
    issues,
    generatedAt: report.generatedAt,
    device: deviceLabel(report),
    os: [report.device.osName, report.device.osVersion].filter(Boolean).join(' '),
    physical: report.device.physical,
    indexedPhotos: numberValue(report.library.indexedPhotos),
    backgroundRuns: recentRuns.length,
    backgroundFailures: recentRuns.filter((run) => Boolean(run?.error)).length,
    modelWasCached: Boolean(report.timing.modelWasCached),
    metrics,
  };
}

export function validateReportPrivacy(report) {
  const problems = [];
  visit(report, '$', problems);
  if (problems.length > 0) {
    throw new Error(`Benchmark report contains private fields:\n- ${problems.join('\n- ')}`);
  }
}

export function renderMarkdown(analysis) {
  const lines = [
    '# CLIP Photo Search device benchmarks',
    '',
    `Overall: **${analysis.passed ? 'PASS' : 'FAIL'}**`,
    '',
    `Reports: ${analysis.reportCount} · Physical devices: ${analysis.physicalDeviceCount} · Device configurations: ${analysis.deviceCount}`,
    '',
    '| Status | Device | OS | Model | Photos | Image mean | Text mean | Search mean | OCR mean | Background |',
    '| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];
  for (const report of analysis.evaluations) {
    lines.push(
      `| ${report.passed ? 'PASS' : 'FAIL'} | ${cell(report.device)} | ${cell(report.os)} | ${report.modelWasCached ? 'cached' : 'cold'} | ${report.indexedPhotos} | ${milliseconds(report.metrics.imageEmbeddingMeanMs)} | ${milliseconds(report.metrics.textEmbeddingMeanMs)} | ${milliseconds(report.metrics.vectorSearchMeanMs)} | ${milliseconds(report.metrics.ocrMeanMs)} | ${report.backgroundRuns} runs / ${report.backgroundFailures} failed |`,
    );
  }
  const failed = analysis.evaluations.filter((report) => !report.passed);
  if (failed.length > 0) {
    lines.push('', '## Gate failures', '');
    for (const report of failed) {
      lines.push(`- **${report.device}:** ${report.issues.join('; ')}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function validateReportShape(report) {
  if (!report || typeof report !== 'object') throw new Error('Benchmark report must be an object');
  for (const key of ['generatedAt', 'device', 'library', 'background', 'timing']) {
    if (!(key in report)) throw new Error(`Benchmark report is missing ${key}`);
  }
  if (
    !report.timing.imageEmbedding ||
    !report.timing.textEmbedding ||
    !report.timing.vectorSearch ||
    !report.timing.ocr
  ) {
    throw new Error('Benchmark report is missing timing summaries');
  }
}

function visit(value, location, problems) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => visit(item, `${location}[${index}]`, problems));
    return;
  }
  if (!value || typeof value !== 'object') {
    if (typeof value === 'string' && PRIVATE_URI.test(value)) {
      problems.push(`${location} contains a private local URI`);
    }
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    const childLocation = `${location}.${key}`;
    if (FORBIDDEN_KEYS.has(key)) problems.push(`${childLocation} is not allowed`);
    visit(child, childLocation, problems);
  }
}

function checkMaximum(issues, name, value, maximum, requireValue = true) {
  if (typeof maximum !== 'number') return;
  if (value === null) {
    if (requireValue) issues.push(`${name} is unavailable`);
    return;
  }
  if (value > maximum) issues.push(`${name} ${round(value)} exceeds ${maximum}`);
}

function deviceLabel(report) {
  return (
    [report.device.manufacturer, report.device.modelName].filter(Boolean).join(' ') ||
    report.device.modelId ||
    'Unknown device'
  );
}

function numberValue(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function numberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function average(values) {
  const available = values.filter((value) => value !== null);
  if (available.length === 0) return null;
  return round(available.reduce((total, value) => total + value, 0) / available.length);
}

function round(value) {
  return Math.round(value * 10) / 10;
}

function milliseconds(value) {
  return value === null ? 'n/a' : `${round(value)} ms`;
}

function cell(value) {
  return String(value || 'unknown').replaceAll('|', '\\|');
}

async function main() {
  const { files, budgetsPath, outputPath } = parseArguments(process.argv.slice(2));
  const budgets = JSON.parse(await readFile(budgetsPath, 'utf8'));
  const reports = await Promise.all(
    files.map(async (file) => JSON.parse(await readFile(path.resolve(file), 'utf8'))),
  );
  const analysis = analyzeBenchmarks(reports, budgets);
  const markdown = renderMarkdown(analysis);
  if (outputPath) await writeFile(path.resolve(outputPath), markdown);
  else process.stdout.write(markdown);
  if (!analysis.passed) process.exitCode = 1;
}

function parseArguments(arguments_) {
  const files = [];
  let budgetsPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../benchmark-budgets.json',
  );
  let outputPath;
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument === '--budgets') budgetsPath = path.resolve(arguments_[++index] ?? '');
    else if (argument === '--output') outputPath = arguments_[++index];
    else files.push(argument);
  }
  if (files.length === 0) {
    throw new Error(
      'Usage: pnpm benchmarks -- [--budgets file.json] [--output report.md] benchmark.json ...',
    );
  }
  return { files, budgetsPath, outputPath };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main();
}
