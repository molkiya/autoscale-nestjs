import 'dotenv/config';
import fetch from 'node-fetch';

// Конфигурация из переменных окружения
const TARGET_URL = process.env.TARGET_URL || 'http://localhost:3000';
const FAST_RATIO = parseFloat(process.env.FAST_RATIO || '0.5');
const RPS = parseInt(process.env.RPS || '20', 10);

// Интервалы
const REQUEST_INTERVAL_MS = 1000; // Генерация запросов каждую секунду
const STATS_INTERVAL_MS = 5000; // Логирование статистики каждые 5 секунд
const WINDOW_MS = 60000; // Окно для счётчиков - 1 минута

interface RequestResult {
  ts: number;
  success: boolean;
}

// История запросов за последнюю минуту
const requestHistory: RequestResult[] = [];

/**
 * Отправляет один GET-запрос к случайному эндпоинту
 */
async function sendRequest(): Promise<void> {
  const endpoint = Math.random() < FAST_RATIO ? '/fast' : '/slow';
  const url = `${TARGET_URL}${endpoint}`;
  const startTime = Date.now();

  try {
    const response = await fetch(url, {
      timeout: 10000,
    });

    const success = response.ok;
    requestHistory.push({
      ts: startTime,
      success,
    });

    if (!success) {
      console.warn(`[WARN] ${endpoint} returned ${response.status}`);
    }
  } catch (error) {
    requestHistory.push({
      ts: startTime,
      success: false,
    });
    console.warn(`[WARN] ${endpoint} failed: ${(error as Error).message}`);
  }
}

/**
 * Генерирует пачку запросов (примерно RPS штук)
 */
async function generateBatch(): Promise<void> {
  const promises: Promise<void>[] = [];

  for (let i = 0; i < RPS; i++) {
    promises.push(sendRequest());
  }

  // Отправляем все запросы параллельно
  await Promise.all(promises);
}

/**
 * Очищает старые записи из истории (старше 1 минуты)
 */
function cleanupHistory(): void {
  const now = Date.now();
  const cutoff = now - WINDOW_MS;

  while (requestHistory.length > 0 && requestHistory[0].ts < cutoff) {
    requestHistory.shift();
  }
}

/**
 * Подсчитывает статистику за последние N секунд
 */
function getStats(windowSeconds: number): {
  total: number;
  ok: number;
  failed: number;
} {
  const now = Date.now();
  const cutoff = now - windowSeconds * 1000;

  const recentRequests = requestHistory.filter((r) => r.ts >= cutoff);

  const total = recentRequests.length;
  const ok = recentRequests.filter((r) => r.success).length;
  const failed = total - ok;

  return { total, ok, failed };
}

/**
 * Логирует статистику
 */
function logStats(): void {
  cleanupHistory();

  const stats5s = getStats(5);
  const stats60s = getStats(60);

  console.log(
    `[load] last 5s: total=${stats5s.total}, ok=${stats5s.ok}, failed=${stats5s.failed} | ` +
      `last 60s: total=${stats60s.total}, ok=${stats60s.ok}, failed=${stats60s.failed}`,
  );
}

/**
 * Запуск генератора нагрузки
 */
async function start(): Promise<void> {
  console.log('=================================================================');
  console.log('Load Generator started');
  console.log('=================================================================');
  console.log(`Target URL: ${TARGET_URL}`);
  console.log(`Fast ratio: ${(FAST_RATIO * 100).toFixed(0)}% /fast, ${((1 - FAST_RATIO) * 100).toFixed(0)}% /slow`);
  console.log(`Target RPS: ~${RPS}`);
  console.log('=================================================================');

  // Генерация запросов каждую секунду
  setInterval(() => {
    generateBatch().catch((error) => {
      console.error('[ERROR] Batch generation error:', error);
    });
  }, REQUEST_INTERVAL_MS);

  // Логирование статистики каждые 5 секунд
  setInterval(() => {
    logStats();
  }, STATS_INTERVAL_MS);

  // Первая пачка запросов сразу
  await generateBatch();
}

start().catch((error) => {
  console.error('[ERROR] Load generator error:', error);
  process.exit(1);
});

