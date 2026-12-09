// Where a request's time went: the database or Node. A signed-in response
// carries `Server-Timing: db;dur=…, dbn;desc=…, total;dur=…` (durations and a
// count only), a request slower than a second logs one line, and an event loop
// held up for more than 200 ms within a minute logs one line.
import { AsyncLocalStorage } from 'node:async_hooks';
import diagnostics from 'node:diagnostics_channel';
import type { ServerResponse } from 'node:http';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { log } from '../log';

interface Timing { start: number; dbMs: number; dbCalls: number; route: string | null; signedIn: boolean }

const SLOW_REQUEST_MS = 1000;
const SLOW_EVENT_LOOP_MS = 200;
const timings = new AsyncLocalStorage<Timing>();
const begun = new WeakMap<object, { timing: Timing; at: number }>();

// mysql2 publishes every query, execute and pool checkout on these channels,
// for every pool; the time ends when the answer arrives, before its callback.
for (const [name, counted] of [['mysql2:query', true], ['mysql2:execute', true], ['mysql2:pool:connect', false]] as const) {
  const channel = diagnostics.tracingChannel(name);
  channel.start.subscribe(context => {
    const timing = timings.getStore();
    if (timing) begun.set(context as object, { timing, at: performance.now() });
  });
  channel.asyncStart.subscribe(context => {
    const call = begun.get(context as object);
    if (!call) return;
    begun.delete(context as object);
    call.timing.dbMs += performance.now() - call.at;
    if (counted) call.timing.dbCalls++;
  });
}

// A request that queued for a free connection continues in its own store, not the store of whoever opened it.
diagnostics.tracingChannel('mysql2:pool:connect').asyncStart.bindStore(timings, context => begun.get(context as object)?.timing as Timing);

const ms = (value: number) => Math.round(value);

/** Runs `work` as one request on `res`: the header and the slow line are written with its head. */
function timeRequest<T>(method: string | undefined, res: ServerResponse, work: () => T) {
  const timing: Timing = { start: performance.now(), dbMs: 0, dbCalls: 0, route: null, signedIn: false };
  const writeHead = res.writeHead;
  // Node writes an implicit head through writeHead too, so every response passes here once.
  res.writeHead = function (this: ServerResponse, ...args: Parameters<ServerResponse['writeHead']>) {
    if (!this.headersSent) {
      const total = performance.now() - timing.start;
      if (timing.signedIn) this.setHeader('Server-Timing', `db;dur=${timing.dbMs.toFixed(1)}, dbn;desc=${timing.dbCalls}, total;dur=${total.toFixed(1)}`);
      if (total > SLOW_REQUEST_MS) {
        log.warn('TIMING', 'Slow request', { method, route: timing.route, status: args[0], totalMs: ms(total), dbMs: ms(timing.dbMs), dbCalls: timing.dbCalls });
      }
    }
    return writeHead.apply(this, args);
  } as ServerResponse['writeHead'];
  return timings.run(timing, work);
}

/** The request's route pattern (never the address with its ids) and whether it is signed in. */
function noteRequest(fields: Partial<Pick<Timing, 'route' | 'signedIn'>>) {
  const timing = timings.getStore();
  if (timing) Object.assign(timing, fields);
}

function watchEventLoop() {
  const delay = monitorEventLoopDelay();
  delay.enable();
  setInterval(() => {
    const max = delay.max / 1e6;
    if (max > SLOW_EVENT_LOOP_MS) {
      log.warn('TIMING', 'Event loop delayed', { p50Ms: ms(delay.percentile(50) / 1e6), p99Ms: ms(delay.percentile(99) / 1e6), maxMs: ms(max) });
    }
    delay.reset();
  }, 60_000).unref();
}

export { timeRequest, noteRequest, watchEventLoop };
