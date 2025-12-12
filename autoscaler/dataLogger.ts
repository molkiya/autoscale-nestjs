import * as fs from 'fs';
import * as path from 'path';

const LOG_FILE = path.join(__dirname, '..', 'metrics_log.csv');
const HEADER = 'ts,p99,rps,inFlight\n';

let initialized = false;

/**
 * Инициализирует CSV файл, создавая его с заголовком, если не существует
 */
function initializeLogFile(): void {
  if (initialized) {
    return;
  }

  if (!fs.existsSync(LOG_FILE)) {
    fs.writeFileSync(LOG_FILE, HEADER, 'utf-8');
    console.log(`[DATA-LOGGER] Created metrics log file: ${LOG_FILE}`);
  }

  initialized = true;
}

/**
 * Записывает строку с метриками в CSV файл
 */
export function logMetricsRow(data: {
  ts: number;
  p99: number;
  rps: number;
  inFlight: number;
}): void {
  initializeLogFile();

  const { ts, p99, rps, inFlight } = data;
  const row = `${ts},${p99},${rps},${inFlight}\n`;

  try {
    fs.appendFileSync(LOG_FILE, row, 'utf-8');
  } catch (error) {
    console.error('[ERROR] Failed to write metrics log:', (error as Error).message);
  }
}

