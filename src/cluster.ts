import * as cluster from 'cluster';
import * as os from 'os';
import * as dotenv from 'dotenv';

dotenv.config();

/**
 * Cluster Manager for NestJS Application
 * 
 * Features:
 * - Automatic worker replication based on CPU cores or Z-score analysis
 * - Worker health monitoring
 * - Graceful shutdown
 * - Dynamic scaling based on load metrics
 */

interface WorkerState {
  id: number;
  pid: number;
  startedAt: number;
  requestCount: number;
  lastHealthCheck: number;
}

// Configuration
const BASE_PORT = parseInt(process.env.PORT || '3000', 10);
const MAX_WORKERS = parseInt(process.env.MAX_WORKERS || String(os.cpus().length), 10);
const MIN_WORKERS = parseInt(process.env.MIN_WORKERS || '1', 10);
const INITIAL_WORKERS = parseInt(process.env.INITIAL_WORKERS || '1', 10);
const HEALTH_CHECK_INTERVAL = 30000; // 30 seconds

// Worker tracking
const workers: Map<number, WorkerState> = new Map();
let currentWorkerCount = 0;

/**
 * Check if current process is the master
 */
function isMaster(): boolean {
  return (cluster as any).isMaster || (cluster as any).isPrimary;
}

/**
 * Fork a new worker process
 */
function forkWorker(workerId: number): void {
  const port = BASE_PORT + workerId;
  
  const env = {
    ...process.env,
    WORKER_ID: String(workerId),
    PORT: String(port),
  };

  const worker = (cluster as any).fork(env);
  
  workers.set(worker.id, {
    id: workerId,
    pid: worker.process.pid,
    startedAt: Date.now(),
    requestCount: 0,
    lastHealthCheck: Date.now(),
  });

  console.log(`[CLUSTER] Worker ${workerId} started (PID: ${worker.process.pid}, Port: ${port})`);
  currentWorkerCount++;
}

/**
 * Scale up: add a new worker
 */
export function scaleUp(): boolean {
  if (currentWorkerCount >= MAX_WORKERS) {
    console.log(`[CLUSTER] Cannot scale up: already at max workers (${MAX_WORKERS})`);
    return false;
  }

  const nextWorkerId = currentWorkerCount;
  forkWorker(nextWorkerId);
  console.log(`[CLUSTER] Scaled UP to ${currentWorkerCount} workers`);
  return true;
}

/**
 * Scale down: remove a worker
 */
export function scaleDown(): boolean {
  if (currentWorkerCount <= MIN_WORKERS) {
    console.log(`[CLUSTER] Cannot scale down: already at min workers (${MIN_WORKERS})`);
    return false;
  }

  // Find the last worker to terminate
  const workerIds = Array.from(workers.keys());
  if (workerIds.length === 0) return false;

  const lastWorkerId = workerIds[workerIds.length - 1];
  const clusterWorkers = (cluster as any).workers;
  const worker = clusterWorkers[lastWorkerId];

  if (worker) {
    console.log(`[CLUSTER] Gracefully shutting down worker ${lastWorkerId}...`);
    worker.send({ type: 'shutdown' });
    
    // Force kill after 10 seconds
    setTimeout(() => {
      if (!worker.isDead()) {
        console.log(`[CLUSTER] Force killing worker ${lastWorkerId}`);
        worker.kill('SIGKILL');
      }
    }, 10000);
  }

  return true;
}

/**
 * Get current cluster state
 */
export function getClusterState(): {
  workerCount: number;
  maxWorkers: number;
  minWorkers: number;
  workers: WorkerState[];
} {
  return {
    workerCount: currentWorkerCount,
    maxWorkers: MAX_WORKERS,
    minWorkers: MIN_WORKERS,
    workers: Array.from(workers.values()),
  };
}

/**
 * Master process: manage workers
 */
function runMaster(): void {
  console.log('=================================================================');
  console.log('NestJS Cluster Manager');
  console.log('=================================================================');
  console.log(`Master PID: ${process.pid}`);
  console.log(`CPU Cores: ${os.cpus().length}`);
  console.log(`Initial Workers: ${INITIAL_WORKERS}`);
  console.log(`Worker Range: ${MIN_WORKERS}-${MAX_WORKERS}`);
  console.log(`Base Port: ${BASE_PORT}`);
  console.log('=================================================================');

  // Fork initial workers
  for (let i = 0; i < INITIAL_WORKERS; i++) {
    forkWorker(i);
  }

  // Handle worker exit
  (cluster as any).on('exit', (worker: any, code: number, signal: string) => {
    const workerState = workers.get(worker.id);
    console.log(`[CLUSTER] Worker ${worker.id} (PID: ${worker.process.pid}) exited with code ${code}, signal ${signal}`);
    
    workers.delete(worker.id);
    currentWorkerCount--;

    // Restart worker if it crashed unexpectedly
    if (code !== 0 && !signal) {
      console.log(`[CLUSTER] Worker crashed, restarting...`);
      if (workerState) {
        forkWorker(workerState.id);
      }
    }
  });

  // Handle messages from workers
  (cluster as any).on('message', (worker: any, message: any) => {
    if (message.type === 'metrics') {
      const workerState = workers.get(worker.id);
      if (workerState) {
        workerState.requestCount = message.requestCount;
        workerState.lastHealthCheck = Date.now();
      }
    }
  });

  // Graceful shutdown
  process.on('SIGTERM', () => {
    console.log('[CLUSTER] Received SIGTERM, shutting down gracefully...');
    
    const clusterWorkers = (cluster as any).workers;
    for (const id in clusterWorkers) {
      clusterWorkers[id].send({ type: 'shutdown' });
    }

    setTimeout(() => {
      console.log('[CLUSTER] Forcing shutdown...');
      process.exit(0);
    }, 15000);
  });

  // Health check interval
  setInterval(() => {
    const now = Date.now();
    workers.forEach((state, id) => {
      if (now - state.lastHealthCheck > HEALTH_CHECK_INTERVAL * 2) {
        console.log(`[CLUSTER] Worker ${id} appears unresponsive`);
      }
    });
  }, HEALTH_CHECK_INTERVAL);
}

/**
 * Worker process: run NestJS application
 */
async function runWorker(): Promise<void> {
  const workerId = process.env.WORKER_ID || '0';
  const port = process.env.PORT || '3000';
  
  console.log(`[WORKER ${workerId}] Starting on port ${port}...`);

  // Dynamic import to avoid loading NestJS in master process
  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('./app.module');

  const app = await NestFactory.create(AppModule);
  await app.listen(port);

  console.log(`[WORKER ${workerId}] Application running on: http://localhost:${port}`);

  // Handle shutdown message from master
  process.on('message', (message: any) => {
    if (message.type === 'shutdown') {
      console.log(`[WORKER ${workerId}] Received shutdown signal, closing...`);
      app.close().then(() => {
        process.exit(0);
      });
    }
  });

  // Report metrics to master periodically
  let requestCount = 0;
  setInterval(() => {
    if (process.send) {
      process.send({
        type: 'metrics',
        workerId,
        requestCount,
        timestamp: Date.now(),
      });
    }
  }, 10000);
}

/**
 * Main entry point
 */
if (isMaster()) {
  runMaster();
} else {
  runWorker().catch((error) => {
    console.error('[WORKER] Failed to start:', error);
    process.exit(1);
  });
}

