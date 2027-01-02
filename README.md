[![Release](https://img.shields.io/badge/release-v0.0.0--alpha-orange)](https://github.com/JC1500/LLM-Gateway/releases/tag/v.0.0.0-alpha)
# LLM Gateway

A unified gateway for interacting with multiple Large Language Model (LLM) providers through a single API.
LLM Gateway is an infrastructure project designed to simplify how applications communicate with different LLM providers. It provides a centralized interface for model routing, authentication, rate limiting, response caching, streaming, and provider-level resilience.
Instead of integrating and managing multiple provider APIs independently, applications can communicate with a single gateway.

## Key Features

- **Multi-Provider Integration:** A unified provider interface for OpenRouter, Google Gemini, and Hugging Face.
- **Intelligent Model Routing:** Route requests directly to a specified model or use predefined model tiers (`cheap` and `smart`).
- **Provider Fallback:** Automatically attempt alternative eligible models when a provider request fails.
- **API Key Authentication:** Secure API access using Bearer tokens, with hashed API key storage and revocation support.
- **Rate Limiting:** Per-API-key rate limiting using Redis and atomic operations.
- **Response Caching:** Redis-based caching for eligible deterministic, non-streaming requests.
- **Streaming Responses:** Real-time LLM responses using Server-Sent Events (SSE).
- **Retry Mechanism:** Retry handling with configurable time budgets and exponential backoff.
- **Model Catalog Synchronization:** Background model catalog synchronization using BullMQ.
- **Request Validation:** Runtime request validation using Zod.
- **Structured Logging:** Request-level logging using Pino.

## Architecture

The gateway follows a modular architecture that separates API handling, authentication, routing, provider communication, caching, and background processing.

```text
                   Client Application
                          |
                          v
                    Express API
                          |
                  Request Validation
                          |
                 API Key Authentication
                          |
                    Rate Limiter
                          |
                          v
                    Gateway Service
                          |
                    Model Router
                          |
              +-----------+-----------+
              |                       |
        Explicit Model           Model Tier
              |                       |
              +-----------+-----------+
                          |
                    Provider Registry
                          |
          +---------------+---------------+
          |               |               |
      OpenRouter        Gemini        Hugging Face
          |               |               |
          +---------------+---------------+
                          |
                    LLM Response
                          |
               Cache / SSE Streaming
                          |
                       Client
```

### Background Model Synchronization

```text
          BullMQ Scheduler
                 |
                 v
          Redis Queue
                 |
                 v
         Catalog Sync Worker
                 |
                 v
         Provider Model API
                 |
                 v
          Model Validation
                 |
                 v
       PostgreSQL Model Catalog
```

The model synchronization worker runs independently of the API server, keeping catalog synchronization separate from request handling.

## Technology Stack

| Component | Technology |
|---|---|
| Runtime | Node.js |
| Language | TypeScript |
| Backend | Express.js |
| Database | PostgreSQL |
| ORM | Drizzle ORM |
| Cache | Redis |
| Background Jobs | BullMQ |
| Validation | Zod |
| Logging | Pino |
| Testing | Vitest, Supertest |
| LLM Providers | OpenRouter, Gemini, Hugging Face |

## API Reference

All protected endpoints require an API key in the Authorization header.

```http
Authorization: Bearer YOUR_API_KEY
```

### 1. Chat Completions

**Endpoint**

```http
POST /v1/chat/completions
```

Send a request to a specific model or let the gateway select a model based on the requested tier.

**Example Request**

```json
{
  "model": "YOUR_MODEL_ID",
  "messages": [
    {
      "role": "user",
      "content": "Explain how Redis caching works."
    }
  ],
  "temperature": 0,
  "maxTokens": 500,
  "stream": false
}
```

You can also omit `model` and specify a tier:

```json
{
  "tier": "cheap",
  "messages": [
    {
      "role": "user",
      "content": "Explain database indexing."
    }
  ]
}
```

Available tiers:

- `cheap` – Models assigned to the cheap tier.
- `smart` – Models assigned to the smart tier.

### 2. Streaming Responses

Set `stream` to `true` to receive incremental responses using Server-Sent Events.

```json
{
  "model": "YOUR_MODEL_ID",
  "messages": [
    {
      "role": "user",
      "content": "Explain the CAP theorem."
    }
  ],
  "stream": true
}
```

The gateway streams response chunks as SSE events and sends a `[DONE]` marker when the stream finishes.

### 3. List Available Models

**Endpoint**

```http
GET /v1/models
```

Returns the currently enabled models from the model catalog, including their provider, context length, and pricing information.

## Caching Strategy

The gateway uses Redis to cache eligible chat responses.

Caching is restricted to deterministic requests with a temperature of `0`, avoiding incorrect reuse of responses for requests that may produce different outputs.

The cache key is generated using:

- API key identifier
- Model identifier
- Messages
- Temperature
- Maximum token configuration

Request data is canonicalized before generating a SHA-256 hash, ensuring consistent cache keys.

**Cache TTL:** 1 hour.

Cache failures are logged without making response caching a hard dependency for successful model requests.

## Model Catalog Synchronization

The gateway maintains a model catalog in PostgreSQL.

A BullMQ-based background worker periodically synchronizes model metadata from providers.

The catalog stores information such as:

- Provider and upstream model identifier.
- Context length and output limits.
- Supported input modalities and parameters.
- Input, output, and cache-read pricing.
- Model tier, priority, and enabled status.

The model catalog is used by the routing layer to resolve model identifiers and select eligible fallback candidates.

## Getting Started

### Prerequisites

Make sure you have the following installed:

- Node.js
- PostgreSQL
- Redis
- npm

You will also need API credentials for the LLM providers you intend to use.

### 1. Clone the Repository

```bash
git clone https://github.com/JC1500/LLM-Gateway.git

cd LLM-Gateway
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure Environment Variables

Create a `.env` file in the project root.

```env
PORT=3000
NODE_ENV=development
LOG_LEVEL=info

DATABASE_URL=your_postgresql_connection_string
REDIS_URL=your_redis_connection_string

OPENROUTER_API_KEY=your_openrouter_api_key
GEMINI_API_KEY=your_gemini_api_key
HUGGINGFACE_ACCESS_TOKEN=your_huggingface_token

OPENROUTER_PAGE_LIMIT=100
OPENROUTER_MAX_PAGES=100
OPENROUTER_MAX_MODELS=10000
```

Ensure that your PostgreSQL and Redis instances are running.

### 4. Run Database Migrations

Generate migrations when the schema changes:

```bash
npm run db:generate
```

Apply migrations:

```bash
npm run migrate
```

### 5. Start the API Server

```bash
npm run dev
```

The API server will start on the configured port (default: `3000`).

### 6. Start the Background Worker

In a separate terminal:

```bash
npm run worker:dev
```

This starts the BullMQ worker responsible for scheduled model catalog synchronization.

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the development API server |
| `npm start` | Start the API server |
| `npm run worker:dev` | Start the catalog synchronization worker |
| `npm test` | Run tests |
| `npm run test:watch` | Run tests in watch mode |
| `npm run db:generate` | Generate database migrations |
| `npm run migrate` | Apply database migrations |
| `npm run seed:models` | Seed model data |

## Project Structure

```text
LLM-Gateway/
│
├── scripts/
│   └── seed-models.ts
│
├── src/
│   ├── cache/
│   ├── config/
│   ├── db/
│   ├── jobs/
│   ├── lib/
│   ├── middleware/
│   ├── providers/
│   ├── resilience/
│   ├── router/
│   ├── routes/
│   ├── schemas/
│   ├── services/
│   └── workers/
│
├── drizzle/
├── server.ts
├── worker.ts
├── package.json
└── README.md
```

## Design Goals

The project is being developed with the following engineering principles in mind:

- **Provider abstraction:** Keep provider-specific implementations separate from gateway logic.
- **Separation of concerns:** Keep routing, caching, authentication, and provider communication modular.
- **Resilience:** Handle transient provider failures, timeouts, and retries.
- **Scalability:** Use Redis for shared infrastructure and BullMQ for background processing.
- **Extensibility:** Make adding new LLM providers and routing strategies easier.
- **Security:** Protect API access through authentication, key hashing, and rate limiting.

## Project Status

This project is under active development.

The current focus is improving the reliability of model synchronization, request handling, streaming, and provider fallback before expanding into more advanced routing and usage-management capabilities.
