export interface MetricPoint {
  ts: number;
  p99: number;
  rps: number;
  inFlight: number;
}

export interface LoadState {
  state: 'normal' | 'warning' | 'overload';
  score: number; // 0..1 — уверенность
}

/**
 * Вычисляет среднее значение массива
 */
const mean = (values: number[]): number => values.length !== 0 ? values.reduce((acc, val) => acc + val, 0) / values.length : 0;

/**
 * Вычисляет стандартное отклонение
 */
const std = (values: number[]): number => values.length !== 0 ? Math.sqrt(values.reduce((acc, val) => acc + Math.pow(val - mean(values), 2), 0) / values.length) : 1;

/**
 * Нормализует score в заданный диапазон
 */
function normalizeScore(value: number, min: number, max: number): number {
  const normalized = Math.min(Math.max(value, min), max);
  return Math.round(normalized * 1000) / 1000; // Округляем до 3 знаков
}

/**
 * Классифицирует текущую нагрузку на основе исторических метрик
 * 
 * Алгоритм:
 * 1. Берет последние 30 точек (или все, если меньше)
 * 2. Вычисляет mean и std по p99
 * 3. Вычисляет z-score для текущего значения
 * 4. Классифицирует на основе текущего p99 и z-score
 */
export function classifyLoad(points: MetricPoint[]): LoadState {
  if (points.length === 0) {
    return {
      state: 'normal',
      score: 0.1,
    };
  }

  // Берем последние 30 точек
  const recentPoints = points.slice(-30);
  const p99Values = recentPoints.map((p) => p.p99);
  
  // Вычисляем статистику
  const meanP99 = mean(p99Values);
  let stdP99 = std(p99Values);
  
  // Защита от деления на 0 или очень малого std
  if (stdP99 < 1) {
    stdP99 = 1;
  }

  // Текущее значение = последнее
  const current = p99Values[p99Values.length - 1];
  
  // Z-score показывает, насколько текущее значение отклоняется от среднего
  const zScore = (current - meanP99) / stdP99;

  // Классификация на основе правил
  
  // OVERLOAD: p99 > 300 и сильное отклонение (z-score > 2)
  if (current > 300 && zScore > 2) {
    const baseScore = 0.7;
    const bonus = Math.min((current - 300) / 1000, 0.2); // до +0.2
    const zBonus = Math.min((zScore - 2) / 10, 0.1); // до +0.1
    
    return {
      state: 'overload',
      score: normalizeScore(baseScore + bonus + zBonus, 0.7, 1.0),
    };
  }

  // WARNING: p99 > 150 и умеренное отклонение (z-score > 1)
  if (current > 150 && zScore > 1) {
    const baseScore = 0.4;
    const bonus = Math.min((current - 150) / 500, 0.2); // до +0.2
    const zBonus = Math.min((zScore - 1) / 5, 0.1); // до +0.1
    
    return {
      state: 'warning',
      score: normalizeScore(baseScore + bonus + zBonus, 0.4, 0.7),
    };
  }

  // NORMAL: все остальные случаи
  // Низкий score, так как нет аномалий
  const baseScore = 0.1;
  const bonus = Math.min(current / 1000, 0.2); // небольшой бонус за текущую нагрузку
  const zBonus = Math.max(0, Math.min(zScore / 10, 0.1)); // небольшой бонус если есть отклонение
  
  return {
    state: 'normal',
    score: normalizeScore(baseScore + bonus + zBonus, 0.1, 0.4),
  };
}

