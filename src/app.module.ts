import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AppController } from './app.controller';
import { MetricsModule } from './metrics/metrics.module';
import { LatencyInterceptor } from './metrics/latency.interceptor';

@Module({
  imports: [MetricsModule],
  controllers: [AppController],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: LatencyInterceptor,
    },
  ],
})
export class AppModule {}

