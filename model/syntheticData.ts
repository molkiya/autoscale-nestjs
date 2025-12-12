type Label = 'normal' | 'warning' | 'overload';

interface DataPoint {
  p99: number;
  rps: number;
  inFlight: number;
  label: Label;
}

/**
 * Генерирует случайное число в заданном диапазоне
 */
function randomInRange(min: number, max: number): number {
  return Math.random() * (max - min) + min;
}

/**
 * Выбирает label на основе распределения:
 * - normal: 50%
 * - warning: 30%
 * - overload: 20%
 */
function selectLabel(): Label {
  const rand = Math.random();
  
  if (rand < 0.5) {
    return 'normal';
  } else if (rand < 0.8) {
    return 'warning';
  } else {
    return 'overload';
  }
}

/**
 * Генерирует одну точку данных для выбранного label
 */
function generateDataPoint(label: Label): DataPoint {
  let p99: number;
  let rps: number;
  let inFlight: number;

  switch (label) {
    case 'normal':
      p99 = randomInRange(20, 80);
      rps = randomInRange(5, 20);
      inFlight = randomInRange(1, 3);
      break;

    case 'warning':
      p99 = randomInRange(120, 250);
      rps = randomInRange(20, 40);
      inFlight = randomInRange(4, 7);
      break;

    case 'overload':
      p99 = randomInRange(300, 700);
      rps = randomInRange(40, 90);
      inFlight = randomInRange(8, 15);
      break;
  }

  return {
    p99: Math.round(p99 * 100) / 100, // Округляем до 2 знаков
    rps: Math.round(rps * 100) / 100,
    inFlight: Math.round(inFlight * 100) / 100,
    label,
  };
}

/**
 * Генерирует синтетический датасет размером n
 */
export function generateDataset(n: number): DataPoint[] {
  const dataset: DataPoint[] = [];

  for (let i = 0; i < n; i++) {
    const label = selectLabel();
    const dataPoint = generateDataPoint(label);
    dataset.push(dataPoint);
  }

  return dataset;
}

