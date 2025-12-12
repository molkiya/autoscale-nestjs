export interface LatencyEvent {
    ts: number;
    ms: number;
  }
  
export interface MetricsSnapshot {
    p95: number;
    p99: number;
    rps: number;
    inFlight: number;
    windowMs: number;
    totalRequests: number;
}