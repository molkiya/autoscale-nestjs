import { Controller, Get } from '@nestjs/common';
import { MetricsService } from './metrics/metrics.service';

@Controller()
export class AppController {
  constructor(private readonly metricsService: MetricsService) {}

  @Get('fast')
  getFast() {
    return {
      endpoint: 'fast',
      ts: Date.now(),
    };
  }

  @Get('slow')
  async getSlow() {
    const delayMs = Math.floor(Math.random() * (800 - 200 + 1)) + 200;
    
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    
    return {
      endpoint: 'slow',
      ts: Date.now(),
      delayMs,
    };
  }

  @Get('metrics')
  getMetrics() {
    return this.metricsService.getSnapshot();
  }
}

