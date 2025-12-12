import { Injectable } from '@nestjs/common';
import { LatencyEvent, MetricsSnapshot } from '../common/interfaces/metrics.interface';

@Injectable()
export class MetricsService {
  private readonly WINDOW_MS = 60_000;
  private _latencyEvents: LatencyEvent[] = [];
  private _requestTimestamps: number[] = [];
  private _inFlightCount = 0;
  private _totalRequestsCount = 0;

  recordRequestLatency(ms: number): void {
    const now = Date.now();
    this._latencyEvents.push({ ts: now, ms });
    this._requestTimestamps.push(now);
    this._totalRequestsCount++;
    this._cleanup(now);
  }

  incInFlight(): void {
    this._inFlightCount++;
  }

  decInFlight(): void {
    this._inFlightCount--;
  }

  getSnapshot(): MetricsSnapshot {
    const now = Date.now();
    this._cleanup(now);

    const p95 = this._calculatePercentile(95);
    const p99 = this._calculatePercentile(99);
    const rps = this._calculateRPS(now);

    return {
      p95,
      p99,
      rps,
      inFlight: this._inFlightCount,
      windowMs: this.WINDOW_MS,
      totalRequests: this._totalRequestsCount,
    };
  }

  private _cleanup(now: number): void {
    const cutoff = now - this.WINDOW_MS;
    
    // Очищаем старые latency events
    this._latencyEvents = this._latencyEvents.filter(
      (event) => event.ts > cutoff,
    );
    
    // Очищаем старые timestamps
    this._requestTimestamps = this._requestTimestamps.filter(
      (ts) => ts > cutoff,
    );
  }

  private _calculatePercentile(percentile: number): number {
    if (this._latencyEvents.length === 0) {
      return 0;
    }

    const sorted = this._latencyEvents
      .map((e) => e.ms)
      .sort((a, b) => a - b);

    const index = Math.ceil((percentile / 100) * sorted.length) - 1;
    return sorted[Math.max(0, index)];
  }

  private _calculateRPS(now: number): number {
    return this._requestTimestamps.length !== 0 ? Number(((this._requestTimestamps.filter((ts) => ts > now - this.WINDOW_MS).length / this.WINDOW_MS) * 1000).toFixed(2)) : 0;
  }
}

