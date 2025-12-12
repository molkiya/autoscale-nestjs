import { LoadState } from './model';

interface DecideInstancesParams {
  currentInstances: number;
  aggregatedP99: number;
  targetP99: number;
  min: number;
  max: number;
  upThreshold: number;
  downThreshold: number;
}

interface DecideInstancesWithAIParams extends DecideInstancesParams {
  loadState: LoadState;
}

interface DecideInstancesResult {
  nextInstances: number;
  reason: string;
}

export function decideInstances(
  params: DecideInstancesParams,
): DecideInstancesResult {
  const {
    currentInstances,
    aggregatedP99,
    targetP99,
    min,
    max,
    upThreshold,
    downThreshold,
  } = params;

  // Scale up: p99 выше целевого значения с запасом
  if (aggregatedP99 > targetP99 * upThreshold && currentInstances < max) {
    return {
      nextInstances: currentInstances + 1,
      reason: 'scale-up',
    };
  }

  // Scale down: p99 ниже целевого значения с запасом
  if (aggregatedP99 < targetP99 * downThreshold && currentInstances > min) {
    return {
      nextInstances: currentInstances - 1,
      reason: 'scale-down',
    };
  }

  // Stable: остаёмся на текущем уровне
  return {
    nextInstances: currentInstances,
    reason: 'stable',
  };
}

/**
 * Принимает решение о масштабировании с учётом AI-модели детектирования аномалий
 * 
 * Логика:
 * - OVERLOAD (от AI) → немедленный scale-up (приоритет выше обычных правил)
 * - WARNING (от AI) + высокий p99 → scale-up
 * - NORMAL (от AI) + низкий p99 → scale-down
 * 
 * AI-модель усиливает решения, основанные на статистическом анализе
 */
export function decideInstancesWithAI(
  params: DecideInstancesWithAIParams,
): DecideInstancesResult {
  const {
    currentInstances,
    aggregatedP99,
    targetP99,
    min,
    max,
    upThreshold,
    downThreshold,
    loadState,
  } = params;

  // ПРИОРИТЕТ 1: AI-модель обнаружила OVERLOAD
  // Немедленно масштабируемся вверх, независимо от простых правил
  if (loadState.state === 'overload' && currentInstances < max) {
    return {
      nextInstances: currentInstances + 1,
      reason: 'scale-up (AI: overload detected)',
    };
  }

  // ПРИОРИТЕТ 2: AI-модель обнаружила WARNING + p99 выше целевого
  // Превентивное масштабирование для предотвращения перегрузки
  if (
    loadState.state === 'warning' &&
    aggregatedP99 > targetP99 &&
    currentInstances < max
  ) {
    return {
      nextInstances: currentInstances + 1,
      reason: 'scale-up (AI: warning + high p99)',
    };
  }

  // ПРИОРИТЕТ 3: Обычные правила scale-up (высокий p99)
  if (aggregatedP99 > targetP99 * upThreshold && currentInstances < max) {
    return {
      nextInstances: currentInstances + 1,
      reason: 'scale-up (threshold)',
    };
  }

  // ПРИОРИТЕТ 4: AI-модель говорит NORMAL + низкий p99 → можно scale-down
  if (
    loadState.state === 'normal' &&
    aggregatedP99 < targetP99 * downThreshold &&
    currentInstances > min
  ) {
    return {
      nextInstances: currentInstances - 1,
      reason: 'scale-down (AI: normal + low p99)',
    };
  }

  // ПРИОРИТЕТ 5: Обычные правила scale-down
  if (aggregatedP99 < targetP99 * downThreshold && currentInstances > min) {
    return {
      nextInstances: currentInstances - 1,
      reason: 'scale-down (threshold)',
    };
  }

  // Stable: остаёмся на текущем уровне
  return {
    nextInstances: currentInstances,
    reason: 'stable',
  };
}

