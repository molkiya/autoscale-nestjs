import * as http from 'http';
import * as dotenv from 'dotenv';
import { LoadBalancer, BalancingStrategy } from './load-balancer';

dotenv.config();

/**
 * Reverse Proxy Server with Load Balancing
 * 
 * Proxies incoming requests to backend NestJS instances
 * with support for multiple balancing strategies
 */

// Configuration
const PROXY_PORT = parseInt(process.env.PROXY_PORT || '8080', 10);
const BALANCING_STRATEGY = (process.env.BALANCING_STRATEGY || 'round-robin') as BalancingStrategy;
const BACKEND_PORTS = (process.env.BACKEND_PORTS || '3000,3001,3002').split(',').map(p => parseInt(p.trim(), 10));
const BACKEND_HOST = process.env.BACKEND_HOST || 'localhost';

// Initialize load balancer
const balancer = new LoadBalancer({
  strategy: BALANCING_STRATEGY,
  healthCheckInterval: 10000,
  healthCheckPath: '/metrics',
  stickySessionCookie: 'SERVERID',
});

// Add backends
BACKEND_PORTS.forEach(port => {
  balancer.addBackend(BACKEND_HOST, port);
});

/**
 * Proxy request to backend
 */
function proxyRequest(
  clientReq: http.IncomingMessage,
  clientRes: http.ServerResponse,
  backend: { host: string; port: number; id: string }
): void {
  balancer.connectionStart(backend.id);

  const proxyReq = http.request({
    host: backend.host,
    port: backend.port,
    path: clientReq.url,
    method: clientReq.method,
    headers: {
      ...clientReq.headers,
      'x-forwarded-for': clientReq.socket.remoteAddress,
      'x-forwarded-host': clientReq.headers.host,
      'x-backend-id': backend.id,
    },
  }, (proxyRes) => {
    // Copy status and headers
    clientRes.writeHead(proxyRes.statusCode || 500, {
      ...proxyRes.headers,
      'x-served-by': backend.id,
    });
    
    // Pipe response body
    proxyRes.pipe(clientRes);
    
    proxyRes.on('end', () => {
      balancer.connectionEnd(backend.id);
    });
  });

  proxyReq.on('error', (error) => {
    console.error(`[PROXY] Backend error (${backend.id}):`, error.message);
    balancer.connectionEnd(backend.id);
    
    if (!clientRes.headersSent) {
      clientRes.writeHead(502, { 'Content-Type': 'application/json' });
      clientRes.end(JSON.stringify({ error: 'Bad Gateway', backend: backend.id }));
    }
  });

  // Pipe request body
  clientReq.pipe(proxyReq);
}

/**
 * Handle incoming requests
 */
function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
  // Health check endpoint for the proxy itself
  if (req.url === '/lb/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', timestamp: Date.now() }));
    return;
  }

  // Balancer stats endpoint
  if (req.url === '/lb/stats') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(balancer.getStats(), null, 2));
    return;
  }

  // Select backend
  const backend = balancer.selectBackend(req, res);
  
  if (!backend) {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Service Unavailable', message: 'No healthy backends' }));
    return;
  }

  // Proxy the request
  proxyRequest(req, res, backend);
}

/**
 * Start the proxy server
 */
function start(): void {
  const server = http.createServer(handleRequest);

  server.listen(PROXY_PORT, () => {
    console.log('=================================================================');
    console.log('Load Balancer Proxy Server');
    console.log('=================================================================');
    console.log(`Proxy Port: ${PROXY_PORT}`);
    console.log(`Strategy: ${BALANCING_STRATEGY}`);
    console.log(`Backends: ${BACKEND_PORTS.map(p => `${BACKEND_HOST}:${p}`).join(', ')}`);
    console.log('=================================================================');
    console.log('Endpoints:');
    console.log(`  - Proxy: http://localhost:${PROXY_PORT}/`);
    console.log(`  - Stats: http://localhost:${PROXY_PORT}/lb/stats`);
    console.log(`  - Health: http://localhost:${PROXY_PORT}/lb/health`);
    console.log('=================================================================');
  });

  // Start health checks
  balancer.startHealthChecks();

  // Graceful shutdown
  process.on('SIGTERM', () => {
    console.log('[PROXY] Shutting down...');
    balancer.stopHealthChecks();
    server.close(() => {
      console.log('[PROXY] Server closed');
      process.exit(0);
    });
  });
}

start();

