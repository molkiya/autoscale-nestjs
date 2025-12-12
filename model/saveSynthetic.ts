import * as fs from 'fs';
import * as path from 'path';
import { generateDataset } from './syntheticData';

const OUTPUT_FILE = path.join(__dirname, '..', 'synthetic_dataset.csv');
const DATASET_SIZE = 2000;

/**
 * Преобразует датасет в CSV строку
 */
function datasetToCsv(
  dataset: Array<{
    p99: number;
    rps: number;
    inFlight: number;
    label: string;
  }>,
): string {
  const header = 'p99,rps,inFlight,label\n';
  const rows = dataset
    .map((row) => `${row.p99},${row.rps},${row.inFlight},${row.label}`)
    .join('\n');

  return header + rows + '\n';
}

/**
 * Генерирует и сохраняет синтетический датасет
 */
function main(): void {
  console.log('[SYNTHETIC] Generating synthetic dataset...');
  console.log(`[SYNTHETIC] Dataset size: ${DATASET_SIZE} samples`);

  const dataset = generateDataset(DATASET_SIZE);

  // Подсчитываем распределение по классам
  const normalCount = dataset.filter((d) => d.label === 'normal').length;
  const warningCount = dataset.filter((d) => d.label === 'warning').length;
  const overloadCount = dataset.filter((d) => d.label === 'overload').length;

  console.log(`[SYNTHETIC] Generated dataset:`);
  console.log(`            - normal: ${normalCount} (${((normalCount / DATASET_SIZE) * 100).toFixed(1)}%)`);
  console.log(`            - warning: ${warningCount} (${((warningCount / DATASET_SIZE) * 100).toFixed(1)}%)`);
  console.log(`            - overload: ${overloadCount} (${((overloadCount / DATASET_SIZE) * 100).toFixed(1)}%)`);

  const csv = datasetToCsv(dataset);

  try {
    fs.writeFileSync(OUTPUT_FILE, csv, 'utf-8');
    console.log(`[SYNTHETIC] Saved to: ${OUTPUT_FILE}`);
    console.log(`[SYNTHETIC] File size: ${(csv.length / 1024).toFixed(2)} KB`);
  } catch (error) {
    console.error('[ERROR] Failed to save dataset:', (error as Error).message);
    process.exit(1);
  }
}

main();

