# Autoscale NestJS - AI-Powered Tail Latency Autoscaler

> Demo system demonstrating intelligent autoscaling based on p99 latency with built-in anomaly detection model, Node.js Cluster, and Load Balancing with Sticky Sessions

[Русская версия](./README.ru.md)

## Table of Contents

- [Concept](#concept)
- [Architecture](#architecture)
- [Cluster Mode](#cluster-mode)
- [Load Balancer](#load-balancer)
- [How It Works](#how-it-works)
- [Data Collection](#data-collection)
- [AI Model](#ai-model)
- [Autoscaler Decision Logic](#autoscaler-decision-logic)
- [Local Demo Setup](#local-demo-setup)
- [Example Logs](#example-logs)
- [Project Structure](#project-structure)

---

## Concept

This project demonstrates an intelligent autoscaling system that makes decisions based on **tail latency (p99)** rather than traditional metrics like CPU or memory usage.

### Key Features:

- **Tail Latency Monitoring**: Tracks p99 latency as the primary scaling metric
- **AI-Powered Anomaly Detection**: Built-in statistical model (Z-score) detects load anomalies
- **Node.js Cluster**: Process replication for multi-core utilization
- **Load Balancing**: Built-in reverse proxy with multiple strategies
- **Sticky Sessions**: IP-based and cookie-based session affinity
- **Predictive Scaling**: Prevents overload before it happens using historical data analysis
- **Data Collection**: Logs metrics for training and analysis
- **Synthetic Dataset Generation**: Creates training data for model development

### Why P99 Latency?

P99 latency (99th percentile) represents the worst experience for 1% of users. By focusing on tail latency:
- Better user experience for all users
- Early detection of system degradation
- More responsive scaling decisions

---

## Architecture

The system consists of several interconnected components:

```
┌─────────────────────────────────────────────────────────────┐
│                     Demo Architecture                        │
└─────────────────────────────────────────────────────────────┘

┌──────────────────┐         ┌──────────────────┐
│  Load Generator  │────────>│  NestJS Service  │
│                  │         │  (Multiple       │
│  - Configurable  │         │   instances)     │
│    RPS           │         │                  │
│  - Fast/Slow mix │         │  /fast endpoint  │
└──────────────────┘         │  /slow endpoint  │
                             │  /metrics        │
                             └────────┬─────────┘
                                      │
                                      │ HTTP GET /metrics
                                      │
                             ┌────────▼─────────┐
                             │   Autoscaler     │
                             │                  │
                             │  - Metrics poll  │
                             │  - AI Model      │
                             │  - Decision      │
                             │    engine        │
                             └────────┬─────────┘
                                      │
                    ┌─────────────────┼─────────────────┐
                    │                 │                 │
                    ▼                 ▼                 ▼
          ┌─────────────────┐  ┌──────────┐  ┌──────────────┐
          │  Data Logger    │  │ AI Model │  │   Decision   │
          │                 │  │          │  │  Controller  │
          │ metrics_log.csv │  │ Anomaly  │  │              │
          └─────────────────┘  │ Detector │  │  Scale up/   │
                               └──────────┘  │  down logic  │
                                             └──────────────┘
```

### Components:

#### 1. NestJS Service
- **Fast endpoint** (`/fast`): Returns immediately (low latency)
- **Slow endpoint** (`/slow`): Artificial delay 200-800ms (simulates heavy processing)
- **Metrics endpoint** (`/metrics`): Exposes p95, p99, RPS, inFlight requests

#### 2. Autoscaler
- Polls metrics from active instances every 10 seconds
- Aggregates metrics (max p99 across nodes)
- Uses AI model to classify system state
- Makes scaling decisions based on AI + thresholds

#### 3. AI Anomaly Detection Model
- Statistical model using z-score analysis
- Maintains history of last 200 metric points
- Classifies load as: `normal`, `warning`, or `overload`
- Provides confidence score (0-1)

#### 4. Data Logger
- Records metrics to CSV: `metrics_log.csv`
- Format: `ts,p99,rps,inFlight`
- Used for analysis and model training

#### 5. Synthetic Data Generator
- Generates labeled training data
- 2000 samples: 50% normal, 30% warning, 20% overload
- Output: `synthetic_dataset.csv`

#### 6. Load Generator
- Configurable request rate (RPS)
- Adjustable fast/slow endpoint ratio
- Reports success/failure statistics

#### 7. Node.js Cluster Manager
- Master process manages worker processes
- Automatic worker restart on crash
- Dynamic scaling based on load
- Health monitoring

#### 8. Load Balancer (Reverse Proxy)
- Built-in HTTP proxy server
- Multiple balancing strategies
- Health checks for backends
- Sticky sessions support

---

## Cluster Mode

The cluster module enables running multiple NestJS instances within a single Node.js process using the built-in `cluster` module.

### Features

- **Multi-core utilization**: Spawns worker processes across CPU cores
- **Automatic recovery**: Restarts crashed workers automatically
- **Graceful shutdown**: Handles SIGTERM for clean exits
- **Worker metrics**: Tracks request counts per worker
- **Dynamic scaling**: Can scale workers up/down at runtime

### Configuration

Environment variables:
```bash
PORT=3000              # Base port (workers get PORT+workerId)
MIN_WORKERS=1          # Minimum worker count
MAX_WORKERS=4          # Maximum worker count (default: CPU cores)
INITIAL_WORKERS=1      # Workers to start with
```

### Usage

```bash
# Start in cluster mode
npm run start:cluster

# Workers will be available at:
# - http://localhost:3000 (worker 0)
# - http://localhost:3001 (worker 1)
# - http://localhost:3002 (worker 2)
# ...
```

### Architecture

```
┌─────────────────────────────────────────┐
│           Master Process                │
│                                         │
│  - Worker management                    │
│  - Health monitoring                    │
│  - Graceful shutdown                    │
│  - Scale up/down control                │
└────────────┬────────────────────────────┘
             │
    ┌────────┼────────┬────────┐
    │        │        │        │
    ▼        ▼        ▼        ▼
┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐
│Worker │ │Worker │ │Worker │ │Worker │
│  0    │ │  1    │ │  2    │ │  3    │
│:3000  │ │:3001  │ │:3002  │ │:3003  │
└───────┘ └───────┘ └───────┘ └───────┘
```

---

## Load Balancer

The built-in load balancer provides a reverse proxy with multiple balancing strategies and sticky session support.

### Balancing Strategies

| Strategy | Description |
|----------|-------------|
| `round-robin` | Distributes requests evenly across backends |
| `least-connections` | Routes to backend with fewest active connections |
| `sticky-ip` | Routes based on client IP address |
| `sticky-cookie` | Routes based on session cookie |

### Sticky Sessions

Sticky sessions ensure that requests from the same client always go to the same backend. This is essential for:
- Session-based authentication
- Stateful applications
- WebSocket connections

#### IP-Based Sticky Sessions

```bash
# Uses client IP to determine backend
BALANCING_STRATEGY=sticky-ip npm run start:balancer
```

#### Cookie-Based Sticky Sessions

```bash
# Sets SERVERID cookie to track sessions
BALANCING_STRATEGY=sticky-cookie npm run start:balancer
```

### Configuration

Environment variables:
```bash
PROXY_PORT=8080                    # Load balancer port
BALANCING_STRATEGY=round-robin     # Balancing strategy
BACKEND_PORTS=3000,3001,3002       # Comma-separated backend ports
BACKEND_HOST=localhost             # Backend host
```

### Usage

```bash
# Start multiple NestJS instances first
PORT=3000 npm run start &
PORT=3001 npm run start &
PORT=3002 npm run start &

# Start load balancer
npm run start:balancer

# Or with sticky sessions
npm run start:balancer:sticky

# Send traffic through the balancer
curl http://localhost:8080/fast
```

### Endpoints

| Endpoint | Description |
|----------|-------------|
| `/*` | Proxied to backends |
| `/lb/health` | Load balancer health check |
| `/lb/stats` | Balancer statistics (JSON) |

### Example Stats Output

```json
{
  "strategy": "round-robin",
  "totalBackends": 3,
  "healthyBackends": 3,
  "stickySessions": 0,
  "backends": [
    {
      "id": "localhost:3000",
      "healthy": true,
      "activeConnections": 2,
      "totalRequests": 1523
    },
    {
      "id": "localhost:3001",
      "healthy": true,
      "activeConnections": 1,
      "totalRequests": 1520
    }
  ]
}
```

---

## How It Works

### 1. Metrics Collection

Each NestJS instance tracks:
- **Latency**: Time to process each request
- **RPS**: Requests per second (60-second sliding window)
- **inFlight**: Currently processing requests
- **p95/p99**: Latency percentiles

### 2. Autoscaler Flow

```
Every 10 seconds:
  1. Poll /metrics from all active instances
  2. Aggregate metrics (max p99, max RPS, max inFlight)
  3. Add to history buffer (last 200 points)
  4. Run AI model on history -> get LoadState
  5. Make scaling decision based on AI + thresholds
  6. Log decision and apply changes
  7. Record metrics to CSV
```

### 3. AI Model Classification

The model uses statistical analysis:

```typescript
1. Take last 30 metric points
2. Calculate mean and std of p99 values
3. Calculate z-score: (current - mean) / std
4. Apply classification rules:
   
   OVERLOAD: current > 300ms AND z-score > 2
   WARNING:  current > 150ms AND z-score > 1
   NORMAL:   everything else
   
5. Calculate confidence score based on deviation magnitude
```

---

## Data Collection

### Real Metrics Collection

During autoscaler operation, metrics are automatically logged to `metrics_log.csv`:

```csv
ts,p99,rps,inFlight
1702389120000,245.5,38.2,12
1702389130000,312.8,42.5,15
1702389140000,289.3,40.1,14
```

### Synthetic Dataset Generation

Generate training data for model development:

```bash
npm run gen:synthetic
```

Output: `synthetic_dataset.csv`
```csv
p99,rps,inFlight,label
45.23,12.45,2.11,normal
189.67,31.22,5.78,warning
512.34,67.89,11.45,overload
```

---

## AI Model

### Algorithm: Statistical Anomaly Detection

The model uses a **z-score based approach** to detect anomalies:

#### Z-Score Formula
```
z = (x - μ) / σ

where:
  x = current p99 value
  μ = mean of last 30 p99 values
  σ = standard deviation of last 30 p99 values
```

#### Classification Rules

| State | Condition | Confidence |
|-------|-----------|------------|
| **OVERLOAD** | p99 > 300ms AND z-score > 2 | 0.7 - 1.0 |
| **WARNING** | p99 > 150ms AND z-score > 1 | 0.4 - 0.7 |
| **NORMAL** | All other cases | 0.1 - 0.4 |

#### Why Z-Score?

- **Adaptive**: Works with any baseline performance
- **Fast**: O(n) computation, no external dependencies
- **Interpretable**: Clear statistical meaning
- **Robust**: Handles variance in load patterns

### Model Benefits

1. **No Training Required**: Statistical approach works out-of-the-box
2. **Lightweight**: Pure TypeScript, no ML libraries
3. **Real-time**: Instant classification on each cycle
4. **Self-adjusting**: Adapts to changing system behavior

---

## Autoscaler Decision Logic

### Priority-Based Decision System

The autoscaler uses a **priority-based approach** combining AI insights with threshold rules:

#### Decision Priorities

**Priority 1: AI OVERLOAD Detection**
```typescript
if (loadState.state === 'overload' && currentInstances < max)
  -> SCALE UP (immediate)
```
AI detected critical overload - highest priority action.

**Priority 2: AI WARNING + High P99**
```typescript
if (loadState.state === 'warning' && p99 > target && currentInstances < max)
  -> SCALE UP (preventive)
```
Preventive scaling to avoid imminent overload.

**Priority 3: Threshold-Based Scale Up**
```typescript
if (p99 > target * 1.2 && currentInstances < max)
  -> SCALE UP (threshold)
```
Traditional threshold-based scaling.

**Priority 4: AI NORMAL + Low P99**
```typescript
if (loadState.state === 'normal' && p99 < target * 0.7 && currentInstances > min)
  -> SCALE DOWN (AI-confirmed)
```
Safe scale-down confirmed by AI model.

**Priority 5: Threshold-Based Scale Down**
```typescript
if (p99 < target * 0.7 && currentInstances > min)
  -> SCALE DOWN (threshold)
```
Traditional scale-down rule.

### Configuration

```typescript
TARGET_P99_MS = 250           // Target p99 latency
SCALE_UP_THRESHOLD = 1.2      // Scale up at 120% of target (300ms)
SCALE_DOWN_THRESHOLD = 0.7    // Scale down at 70% of target (175ms)
MIN_INSTANCES = 1
MAX_INSTANCES = 5
POLL_INTERVAL = 10 seconds
```

---

## Local Demo Setup

### Prerequisites

```bash
node >= 18
npm >= 9
```

### Installation

```bash
# Install dependencies
npm install
```

### Running the Demo

You'll need **4 terminal windows**:

#### Terminal 1: Start NestJS Instance (Port 3000)

```bash
npm run start:dev
```

#### Terminal 2 (Optional): Start Additional Instances

```bash
# Instance on port 3001
PORT=3001 npm run start:dev

# Instance on port 3002
PORT=3002 npm run start:dev
```

#### Terminal 3: Start Load Generator

```bash
npm run load
```

This will generate load with:
- Target: `http://localhost:3000`
- 40 RPS
- 30% fast, 70% slow requests

Custom configuration:
```bash
TARGET_URL=http://localhost:3000 FAST_RATIO=0.5 RPS=50 ts-node load-generator/index.ts
```

#### Terminal 4: Start Autoscaler

```bash
npm run autoscaler
```

### Observing the System

Watch the autoscaler terminal for:
- Metric collection logs
- AI model classifications
- Scaling decisions

Example flow:
1. Load generator creates traffic
2. P99 latency increases on slow endpoints
3. AI model detects warning/overload
4. Autoscaler scales up
5. Load distributes across instances
6. P99 latency decreases
7. AI model returns to normal
8. Autoscaler scales down

---

## Example Logs

### Autoscaler Startup

```
=================================================================
Autoscaler started (with AI anomaly detection)
=================================================================
Target P99: 250ms
Scale up threshold: 120% of target
Scale down threshold: 70% of target
Poll interval: 10s
Instance range: 1-5
AI model history size: 200 points
=================================================================
```

### Normal Operation

```
[INFO] Collecting metrics from active instances...
       Active instances: 1/5
[METRICS] Aggregated P99: 68.50ms (target: 250ms)
          Collected from 1/1 nodes
[AI-MODEL] state=normal, score=0.152
[DECISION] STABLE: keeping 1 instances
```

### Detecting Overload

```
[INFO] Collecting metrics from active instances...
       Active instances: 2/5
[METRICS] Aggregated P99: 385.23ms (target: 250ms)
          Collected from 2/2 nodes
[AI-MODEL] state=overload, score=0.856
[DECISION] SCALE UP: 2 -> 3 instances (scale-up (AI: overload detected))
```

### Warning State

```
[INFO] Collecting metrics from active instances...
       Active instances: 2/5
[METRICS] Aggregated P99: 189.45ms (target: 250ms)
          Collected from 2/2 nodes
[AI-MODEL] state=warning, score=0.523
[DECISION] SCALE UP: 2 -> 3 instances (scale-up (AI: warning + high p99))
```

### Scaling Down

```
[INFO] Collecting metrics from active instances...
       Active instances: 3/5
[METRICS] Aggregated P99: 45.12ms (target: 250ms)
          Collected from 3/3 nodes
[AI-MODEL] state=normal, score=0.187
[DECISION] SCALE DOWN: 3 -> 2 instances (scale-down (AI: normal + low p99))
```

### Load Generator

```
=================================================================
Load Generator started
=================================================================
Target URL: http://localhost:3000
Fast ratio: 30% /fast, 70% /slow
Target RPS: ~40
=================================================================
[load] last 5s: total=200, ok=200, failed=0 | last 60s: total=2400, ok=2398, failed=2
```

---

## Project Structure

```
autoscale-nestjs/
├── src/                          # NestJS application
│   ├── main.ts                   # Application entry point
│   ├── cluster.ts                # Node.js Cluster manager
│   ├── app.module.ts             # Main module
│   ├── app.controller.ts         # Endpoints: /fast, /slow, /metrics
│   ├── balancer/                 # Load balancer module
│   │   ├── index.ts              # Module exports
│   │   ├── load-balancer.ts      # Load balancer with sticky sessions
│   │   └── proxy-server.ts       # Reverse proxy server
│   └── metrics/
│       ├── metrics.module.ts     # Metrics module
│       ├── metrics.service.ts    # In-memory metrics tracking
│       └── latency.interceptor.ts # Global HTTP interceptor
│
├── autoscaler/                   # Autoscaler component
│   ├── index.ts                  # Main autoscaler loop
│   ├── controller.ts             # Scaling decision logic
│   ├── dataLogger.ts             # CSV metrics logger
│   └── model/
│       ├── index.ts              # Model exports
│       └── anomalyDetector.ts    # AI anomaly detection (Z-score)
│
├── load-generator/               # Load testing tool
│   └── index.ts                  # Configurable load generator
│
├── model/                        # Dataset generation
│   ├── syntheticData.ts          # Synthetic data generator
│   └── saveSynthetic.ts          # Save to CSV
│
├── metrics_log.csv               # Real metrics log (generated)
├── synthetic_dataset.csv         # Synthetic dataset (generated)
│
├── package.json                  # Dependencies and scripts
├── tsconfig.json                 # TypeScript configuration
├── README.md                     # English documentation
└── README.ru.md                  # Russian documentation
```

---

## Scripts

```bash
# Build NestJS application
npm run build

# Start NestJS (development)
npm run start:dev

# Start NestJS (production)
npm run start:prod

# Start in Cluster mode (multi-process)
npm run start:cluster

# Start Load Balancer (round-robin)
npm run start:balancer

# Start Load Balancer (sticky sessions)
npm run start:balancer:sticky

# Run autoscaler
npm run autoscaler

# Run load generator (direct to NestJS)
npm run load

# Run load generator (through load balancer)
npm run load:balanced

# Generate synthetic dataset
npm run gen:synthetic
```

---

## Configuration

### Environment Variables

**NestJS Service:**
```bash
PORT=3000  # Application port
```

**Load Generator:**
```bash
TARGET_URL=http://localhost:3000  # Target service
FAST_RATIO=0.3                     # % of fast endpoint requests (0-1)
RPS=40                             # Requests per second
```

### Autoscaler Parameters

Edit `autoscaler/index.ts`:
```typescript
const TARGET_P99_MS = 250;           // Target p99 latency
const SCALE_UP_THRESHOLD = 1.2;      // 120% of target
const SCALE_DOWN_THRESHOLD = 0.7;    // 70% of target
const POLL_INTERVAL_MS = 10_000;     // 10 seconds
const MIN_INSTANCES = 1;
const MAX_INSTANCES = 5;
const MAX_HISTORY_SIZE = 200;        // AI model history
```

---

## Technical Details

### Metrics Calculation

**P99 Latency:**
```typescript
// 60-second sliding window
const sorted = latencies.sort((a, b) => a - b);
const index = Math.ceil(0.99 * sorted.length) - 1;
const p99 = sorted[index];
```

**RPS (Requests Per Second):**
```typescript
// 60-second sliding window
const recentRequests = timestamps.filter(ts => ts > now - 60000);
const rps = (recentRequests.length / 60000) * 1000;
```

### AI Model Implementation

- **Language**: Pure TypeScript
- **Dependencies**: None (built-in Node.js only)
- **Performance**: O(n) where n = history size (200)
- **Memory**: ~10KB for 200 points
- **Latency**: < 1ms per classification

---

## Future Enhancements

Possible improvements for production use:

1. **Machine Learning Model**: Replace statistical model with trained ML model
2. **Multi-Metric Analysis**: Consider CPU, memory, network alongside p99
3. **Predictive Scaling**: Forecast load based on time patterns
4. **Kubernetes Integration**: Real container orchestration
5. **Distributed Tracing**: Better insight into request flows
6. **Cost Optimization**: Factor in cloud costs in scaling decisions
7. **A/B Testing**: Compare different scaling strategies

---

## License

MIT

---

## Author

Demo project for tail latency autoscaling research.
