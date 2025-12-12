import fetch from 'node-fetch';
import { decideInstancesWithAI } from './controller';
import { logMetricsRow } from './dataLogger';
import { classifyLoad, MetricPoint } from './model';

// Список потенциальных инстансов
const NODES = [
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:3002',
  'http://localhost:3003',
  'http://localhost:3004',
];

// Текущее состояние масштабирования
let currentInstances = 1;
const MIN_INSTANCES = 1;
const MAX_INSTANCES = 5;

// Целевые значения и пороги
const TARGET_P99_MS = 250;
const SCALE_UP_THRESHOLD = 1.2; // p99 > TARGET * 1.2 => scale up
const SCALE_DOWN_THRESHOLD = 0.7; // p99 < TARGET * 0.7 => scale down

// Интервал опроса в миллисекундах
const POLL_INTERVAL_MS = 10000;

// История метрик для AI-модели (последние 200 измерений)
const history: MetricPoint[] = [];
const MAX_HISTORY_SIZE = 200;

interface MetricsResponse {
  p95: number;
  p99: number;
  rps: number;
  inFlight: number;
  windowMs: number;
  totalRequests: number;
}

/**
 * Опрашивает /metrics у одного инстанса
 */
async function fetchMetrics(url: string): Promise<MetricsResponse | null> {
  try {
    const response = await fetch(`${url}/metrics`, {
      timeout: 5000,
    });

    if (!response.ok) {
      console.warn(`[WARN] ${url} returned status ${response.status}`);
      return null;
    }

    const data = (await response.json()) as MetricsResponse;
    return data;
  } catch (error) {
    console.warn(`[WARN] ${url} unreachable: ${(error as Error).message}`);
    return null;
  }
}

/**
 * Опрашивает метрики у активных инстансов и возвращает aggregated p99
 */
async function collectMetrics(): Promise<{
  aggregatedP99: number;
  responses: MetricsResponse[];
}> {
  const activeNodes = NODES.slice(0, currentInstances);

  const promises = activeNodes.map((node) => fetchMetrics(node));
  const results = await Promise.all(promises);

  // Фильтруем только успешные ответы
  const validResponses = results.filter(
    (r): r is MetricsResponse => r !== null,
  );

  if (validResponses.length === 0) {
    console.warn('[WARN] No valid metrics collected, using 0 as aggregatedP99');
    return { aggregatedP99: 0, responses: [] };
  }

  // Aggregated p99 = максимальное p99 среди всех нод
  const aggregatedP99 = Math.max(...validResponses.map((r) => r.p99));

  return { aggregatedP99, responses: validResponses };
}

/**
 * Основной цикл автоскейлера
 */
async function autoscalerLoop() {
  console.log('\n[INFO] Collecting metrics from active instances...');
  console.log(`       Active instances: ${currentInstances}/${MAX_INSTANCES}`);

  const { aggregatedP99, responses } = await collectMetrics();

  console.log(`[METRICS] Aggregated P99: ${aggregatedP99.toFixed(2)}ms (target: ${TARGET_P99_MS}ms)`);
  console.log(`          Collected from ${responses.length}/${currentInstances} nodes`);

  // Вычисляем агрегированные RPS и inFlight (максимум по всем нодам)
  const aggregatedRps = responses.length > 0 
    ? Math.max(...responses.map((r) => r.rps))
    : 0;
  const aggregatedInFlight = responses.length > 0
    ? Math.max(...responses.map((r) => r.inFlight))
    : 0;

  // Добавляем в историю для AI-модели
  const currentPoint: MetricPoint = {
    ts: Date.now(),
    p99: aggregatedP99,
    rps: aggregatedRps,
    inFlight: aggregatedInFlight,
  };
  
  history.push(currentPoint);
  
  // Ограничиваем размер истории до MAX_HISTORY_SIZE
  if (history.length > MAX_HISTORY_SIZE) {
    history.shift(); // Удаляем самую старую запись
  }

  // Логируем метрики в CSV для обучения модели
  logMetricsRow(currentPoint);

  // Используем AI-модель для классификации нагрузки
  const loadState = classifyLoad(history);
  
  console.log(`[AI-MODEL] state=${loadState.state}, score=${loadState.score.toFixed(3)}`);

  // Принимаем решение о масштабировании с учётом AI-модели
  const decision = decideInstancesWithAI({
    currentInstances,
    aggregatedP99,
    targetP99: TARGET_P99_MS,
    min: MIN_INSTANCES,
    max: MAX_INSTANCES,
    upThreshold: SCALE_UP_THRESHOLD,
    downThreshold: SCALE_DOWN_THRESHOLD,
    loadState,
  });

  // Применяем решение
  const oldInstances = currentInstances;
  currentInstances = decision.nextInstances;

  // Логирование решения
  if (decision.reason.includes('scale-up')) {
    console.log(
      `[DECISION] SCALE UP: ${oldInstances} -> ${currentInstances} instances (${decision.reason})`,
    );
  } else if (decision.reason.includes('scale-down')) {
    console.log(
      `[DECISION] SCALE DOWN: ${oldInstances} -> ${currentInstances} instances (${decision.reason})`,
    );
  } else {
    console.log(`[DECISION] STABLE: keeping ${currentInstances} instances`);
  }

  console.log(`─────────────────────────────────────────────────────────────`);
}

/**
 * Запуск автоскейлера
 */
async function start() {
  console.log('=================================================================');
  console.log('Autoscaler started (with AI anomaly detection)');
  console.log('=================================================================');
  console.log(`Target P99: ${TARGET_P99_MS}ms`);
  console.log(`Scale up threshold: ${(SCALE_UP_THRESHOLD * 100).toFixed(0)}% of target`);
  console.log(`Scale down threshold: ${(SCALE_DOWN_THRESHOLD * 100).toFixed(0)}% of target`);
  console.log(`Poll interval: ${POLL_INTERVAL_MS / 1000}s`);
  console.log(`Instance range: ${MIN_INSTANCES}-${MAX_INSTANCES}`);
  console.log(`AI model history size: ${MAX_HISTORY_SIZE} points`);
  console.log('=================================================================');

  // Первый запуск сразу
  await autoscalerLoop();

  // Затем каждые POLL_INTERVAL_MS
  setInterval(autoscalerLoop, POLL_INTERVAL_MS);
}

start().catch((error) => {
  console.error('[ERROR] Autoscaler error:', error);
  process.exit(1);
});

