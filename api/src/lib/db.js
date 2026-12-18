// Shared Azure SQL connection pool with retries for serverless cold starts.
// The free serverless database pauses when idle; the first connection after a
// pause fails with error 40613 (or times out) for up to about a minute.
import sql from 'mssql';

export { sql };

// SQL error numbers / driver codes that mean "try again shortly".
const TRANSIENT_NUMBERS = new Set([40613, 40197, 40501, 49918, 49919, 49920, 4060, 10928, 10929]);
const TRANSIENT_CODES = new Set(['ETIMEOUT', 'ESOCKET', 'ECONNRESET', 'ECONNCLOSED']);

export function isTransient(err) {
  if (!err) return false;
  const number = err.number ?? err.originalError?.number ?? err.originalError?.info?.number;
  if (TRANSIENT_NUMBERS.has(number)) return true;
  const code = err.code ?? err.originalError?.code;
  return TRANSIENT_CODES.has(code);
}

/**
 * Run `fn` and retry transient failures with growing delays.
 * Total wait is capped around `maxWaitMs` (default 60 s).
 */
export async function withRetry(fn, { maxWaitMs = 60000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let waited = 0;
  let delay = 2000;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      if (!isTransient(err) || waited >= maxWaitMs) throw err;
      const wait = Math.min(delay, maxWaitMs - waited);
      await sleep(wait);
      waited += wait;
      delay = Math.min(delay * 2, 10000);
    }
  }
}

let poolPromise = null;

/** Returns a connected pool, creating it on first use. */
export function getPool() {
  if (!poolPromise) {
    const connectionString = process.env.SQL_CONNECTION_STRING;
    if (!connectionString) {
      return Promise.reject(new Error('SQL_CONNECTION_STRING is not set'));
    }
    poolPromise = withRetry(() => new sql.ConnectionPool(connectionString).connect()).catch((err) => {
      poolPromise = null; // allow a fresh attempt on the next request
      throw err;
    });
  }
  return poolPromise;
}

/**
 * Run `fn(newRequest)` inside one transaction; commits on success, rolls back on error.
 * `newRequest()` returns a request bound to the transaction.
 */
export async function transaction(fn) {
  return withRetry(async () => {
    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const result = await fn(() => new sql.Request(tx));
      await tx.commit();
      return result;
    } catch (err) {
      try { await tx.rollback(); } catch { /* already rolled back */ }
      throw err;
    }
  });
}

/**
 * Run a parameterized query.
 * Usage: query('SELECT ... WHERE Id = @id', (r) => r.input('id', sql.Int, 5))
 */
export async function query(text, bind = () => {}) {
  return withRetry(async () => {
    const pool = await getPool();
    const request = pool.request();
    bind(request);
    return request.query(text);
  });
}
