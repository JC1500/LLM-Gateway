import { AppError,ProviderError } from "../lib/errors.js";


export function getBackOffDelay(retryNumber:number,BaseDelay:number=2.0,maxDelay:number=10.0){
    const expDelay=Math.min(maxDelay,BaseDelay*Math.pow(2,retryNumber-1));
    return Math.random()*expDelay;
}


export function parseRetryAfter(value?:string){
    if (!value) return undefined;
    const seconds = Number(value);

    if (Number.isFinite(seconds)&& seconds>=0) {
        return seconds*1000;
    }
    
    const timestamp=Date.parse(value);

    if (!Number.isNaN(timestamp)) {
        return Math.max(0,timestamp-Date.now());
    }
    return undefined;
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function withRetry<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: { maxAttempts?: number; budgetMs?: number } = {},): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  const budgetMs = options.budgetMs ?? 30_000;
  const deadline = performance.now() + budgetMs;
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) break;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), remaining);
    try {
      return await operation(controller.signal);
    } catch (error) {
      lastError = error;
      if (!(error instanceof AppError) || !error.retryable) {
        throw error;
      }
      if (attempt === maxAttempts) break;
      const backoff = getBackOffDelay(attempt);
      const delay = Math.max(error.retryAfterMS ?? 0, backoff);
      const timeLeft = deadline - performance.now();
      if(delay>=timeLeft)break;
      await sleep(delay);
    } finally {
      clearTimeout(timeout);
    }
  }

  if (lastError instanceof AppError) throw lastError;
  throw new ProviderError("Request time budget exceeded", false);
}


export async function* withStreamRetry<T>(
  operation: (signal: AbortSignal) => AsyncIterable<T>,
  options: {
    signal?: AbortSignal;
    maxAttempts?: number;
    budgetMs?: number;
  } = {},
): AsyncGenerator<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  const deadline = performance.now() + (options.budgetMs ?? 30_000);
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (options.signal?.aborted) {
      throw options.signal.reason ?? new Error("Stream cancelled");
    }
    const remaining = deadline - performance.now();
    if (remaining <= 0) break;
    const controller = new AbortController();
    const abortFromCaller = () =>
      controller.abort(options.signal?.reason);
    options.signal?.addEventListener("abort", abortFromCaller, { once: true });
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, remaining);
    let iterator: AsyncIterator<T>;
    let first: IteratorResult<T>;

    try {
      iterator = operation(controller.signal)[Symbol.asyncIterator]();
      first = await iterator.next();
    } catch (error) {
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", abortFromCaller);

      if (options.signal?.aborted) {
        throw options.signal.reason ?? error;
      }

      controller.abort();

      const failure = timedOut
        ? new ProviderError("Timed out before the stream started", true)
        : error;
      lastError = failure;

      if (
        !(failure instanceof AppError) ||
        !failure.retryable ||
        attempt === maxAttempts
      ) {
        throw failure;
      }

      const delay = Math.max(
        failure.retryAfterMS ?? 0,
        getBackOffDelay(attempt),
      );

      if (performance.now() + delay >= deadline) throw failure;
      await sleep(delay);
      continue;
    }

    // The first item arrived: do not retry this attempt after this point.
    clearTimeout(timeout);

    try {
      if (!first.done) {
        yield first.value;

        while (true) {
          const next = await iterator.next();
          if (next.done) break;
          yield next.value;
        }
      }
      return;
    } finally {
      options.signal?.removeEventListener("abort", abortFromCaller);
      try{
        if(!options.signal?.aborted)controller.abort();
      }catch(e){
        console.log("OK")
      }
        await iterator.return?.();
    }
  }

  if (lastError instanceof Error) throw lastError;
  throw new ProviderError("Stream startup time budget exceeded", false);
}