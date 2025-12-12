import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { MetricsService } from './metrics.service';

@Injectable()
export class LatencyInterceptor implements NestInterceptor {
  constructor(private readonly metricsService: MetricsService) {}

  intercept(_: ExecutionContext, next: CallHandler): Observable<any> {
    const startTime = Date.now();
    this.metricsService.incInFlight();

    return next.handle().pipe(
      tap({
        next: () => {
          const latency = Date.now() - startTime;
          this.metricsService.recordRequestLatency(latency);
          this.metricsService.decInFlight();
        },
        error: () => {
          const latency = Date.now() - startTime;
          this.metricsService.recordRequestLatency(latency);
          this.metricsService.decInFlight();
        },
      }),
    );
  }
}

