import * as http from 'http';
import * as crypto from 'crypto';

/**
 * Load Balancer with Sticky Sessions Support
 * 
 * Features:
 * - Round-robin load balancing
 * - Sticky sessions (IP-based or cookie-based)
 * - Health checks for backend instances
 * - Dynamic backend management
 */

export interface BackendInstance {
  id: string;
  host: string;
  port: number;
  healthy: boolean;
  activeConnections: number;
  totalRequests: number;
  lastHealthCheck: number;
}

export type BalancingStrategy = 'round-robin' | 'least-connections' | 'sticky-ip' | 'sticky-cookie';

export interface LoadBalancerConfig {
  strategy: BalancingStrategy;
  healthCheckInterval: number;
  healthCheckPath: string;
  healthCheckTimeout: number;
  stickySessionCookie: string;
}

const DEFAULT_CONFIG: LoadBalancerConfig = {
  strategy: 'round-robin',
  healthCheckInterval: 10000,
  healthCheckPath: '/metrics',
  healthCheckTimeout: 5000,
  stickySessionCookie: 'SERVERID',
};

export class LoadBalancer {
  private backends: Map<string, BackendInstance> = new Map();
  private roundRobinIndex = 0;
  private stickyMap: Map<string, string> = new Map(); // clientKey -> backendId
  private config: LoadBalancerConfig;
  private healthCheckTimer: NodeJS.Timer | null = null;

  constructor(config: Partial<LoadBalancerConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Add a backend instance
   */
  addBackend(host: string, port: number): string {
    const id = `${host}:${port}`;
    
    if (this.backends.has(id)) {
      console.log(`[BALANCER] Backend ${id} already exists`);
      return id;
    }

    this.backends.set(id, {
      id,
      host,
      port,
      healthy: true, // Assume healthy until proven otherwise
      activeConnections: 0,
      totalRequests: 0,
      lastHealthCheck: Date.now(),
    });

    console.log(`[BALANCER] Added backend: ${id}`);
    return id;
  }

  /**
   * Remove a backend instance
   */
  removeBackend(id: string): boolean {
    const removed = this.backends.delete(id);
    
    // Clean up sticky sessions for this backend
    for (const [key, backendId] of this.stickyMap.entries()) {
      if (backendId === id) {
        this.stickyMap.delete(key);
      }
    }

    if (removed) {
      console.log(`[BALANCER] Removed backend: ${id}`);
    }
    return removed;
  }

  /**
   * Get all backends
   */
  getBackends(): BackendInstance[] {
    return Array.from(this.backends.values());
  }

  /**
   * Get healthy backends only
   */
  getHealthyBackends(): BackendInstance[] {
    return this.getBackends().filter(b => b.healthy);
  }

  /**
   * Generate client key for sticky sessions
   */
  private getClientKey(req: http.IncomingMessage): string {
    if (this.config.strategy === 'sticky-ip') {
      // Use client IP address
      const forwarded = req.headers['x-forwarded-for'];
      const ip = forwarded 
        ? (Array.isArray(forwarded) ? forwarded[0] : forwarded.split(',')[0])
        : req.socket.remoteAddress || 'unknown';
      return ip;
    }

    if (this.config.strategy === 'sticky-cookie') {
      // Extract session ID from cookie
      const cookies = req.headers.cookie || '';
      const match = cookies.match(new RegExp(`${this.config.stickySessionCookie}=([^;]+)`));
      if (match) {
        return match[1];
      }
      // Generate new session ID if not present
      return crypto.randomBytes(16).toString('hex');
    }

    return '';
  }

  /**
   * Set sticky session cookie in response
   */
  private setStickySessionCookie(res: http.ServerResponse, sessionId: string): void {
    if (this.config.strategy === 'sticky-cookie') {
      res.setHeader('Set-Cookie', `${this.config.stickySessionCookie}=${sessionId}; Path=/; HttpOnly`);
    }
  }

  /**
   * Select backend based on strategy
   */
  selectBackend(req: http.IncomingMessage, res?: http.ServerResponse): BackendInstance | null {
    const healthyBackends = this.getHealthyBackends();
    
    if (healthyBackends.length === 0) {
      console.log('[BALANCER] No healthy backends available');
      return null;
    }

    let selected: BackendInstance;

    switch (this.config.strategy) {
      case 'sticky-ip':
      case 'sticky-cookie': {
        const clientKey = this.getClientKey(req);
        const existingBackendId = this.stickyMap.get(clientKey);
        
        if (existingBackendId) {
          const backend = this.backends.get(existingBackendId);
          if (backend && backend.healthy) {
            selected = backend;
            break;
          }
          // Backend is unhealthy, remove sticky mapping
          this.stickyMap.delete(clientKey);
        }
        
        // Select new backend and create sticky mapping
        selected = this.selectRoundRobin(healthyBackends);
        this.stickyMap.set(clientKey, selected.id);
        
        if (res && this.config.strategy === 'sticky-cookie') {
          this.setStickySessionCookie(res, clientKey);
        }
        break;
      }

      case 'least-connections': {
        selected = healthyBackends.reduce((min, b) => 
          b.activeConnections < min.activeConnections ? b : min
        );
        break;
      }

      case 'round-robin':
      default: {
        selected = this.selectRoundRobin(healthyBackends);
        break;
      }
    }

    return selected;
  }

  /**
   * Round-robin selection
   */
  private selectRoundRobin(backends: BackendInstance[]): BackendInstance {
    const selected = backends[this.roundRobinIndex % backends.length];
    this.roundRobinIndex = (this.roundRobinIndex + 1) % backends.length;
    return selected;
  }

  /**
   * Mark connection start
   */
  connectionStart(backendId: string): void {
    const backend = this.backends.get(backendId);
    if (backend) {
      backend.activeConnections++;
      backend.totalRequests++;
    }
  }

  /**
   * Mark connection end
   */
  connectionEnd(backendId: string): void {
    const backend = this.backends.get(backendId);
    if (backend) {
      backend.activeConnections = Math.max(0, backend.activeConnections - 1);
    }
  }

  /**
   * Perform health check on a backend
   */
  private async checkHealth(backend: BackendInstance): Promise<boolean> {
    return new Promise((resolve) => {
      const req = http.request({
        host: backend.host,
        port: backend.port,
        path: this.config.healthCheckPath,
        method: 'GET',
        timeout: this.config.healthCheckTimeout,
      }, (res) => {
        resolve(res.statusCode === 200);
      });

      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });

      req.end();
    });
  }

  /**
   * Run health checks on all backends
   */
  async runHealthChecks(): Promise<void> {
    const checks = Array.from(this.backends.values()).map(async (backend) => {
      const wasHealthy = backend.healthy;
      const isHealthy = await this.checkHealth(backend);
      
      backend.healthy = isHealthy;
      backend.lastHealthCheck = Date.now();

      if (wasHealthy && !isHealthy) {
        console.log(`[BALANCER] Backend ${backend.id} is now UNHEALTHY`);
      } else if (!wasHealthy && isHealthy) {
        console.log(`[BALANCER] Backend ${backend.id} is now HEALTHY`);
      }
    });

    await Promise.all(checks);
  }

  /**
   * Start periodic health checks
   */
  startHealthChecks(): void {
    if (this.healthCheckTimer) return;

    this.healthCheckTimer = setInterval(() => {
      this.runHealthChecks().catch((error) => {
        console.error('[BALANCER] Health check error:', error);
      });
    }, this.config.healthCheckInterval);

    // Run initial health check
    this.runHealthChecks();
  }

  /**
   * Stop health checks
   */
  stopHealthChecks(): void {
    if (this.healthCheckTimer) {
      clearInterval(this.healthCheckTimer);
      this.healthCheckTimer = null;
    }
  }

  /**
   * Get balancer stats
   */
  getStats(): {
    strategy: BalancingStrategy;
    totalBackends: number;
    healthyBackends: number;
    stickySessions: number;
    backends: BackendInstance[];
  } {
    return {
      strategy: this.config.strategy,
      totalBackends: this.backends.size,
      healthyBackends: this.getHealthyBackends().length,
      stickySessions: this.stickyMap.size,
      backends: this.getBackends(),
    };
  }
}

/**
 * Hash function for consistent hashing (optional advanced feature)
 */
export function consistentHash(key: string, buckets: number): number {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) - hash) + key.charCodeAt(i);
    hash = hash & hash; // Convert to 32-bit integer
  }
  return Math.abs(hash) % buckets;
}

