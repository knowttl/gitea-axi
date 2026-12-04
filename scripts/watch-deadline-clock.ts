import assert from 'node:assert/strict';
import { syncBuiltinESMExports } from 'node:module';
import timers from 'node:timers/promises';

const args = process.argv.slice(2);
if (args.includes('--watch') && args[args.indexOf('--timeout') + 1] === '1') {
  const start = Date.now();
  let now = start;
  const timeouts: { deadline: number; controller: AbortController }[] = [];

  Date.now = () => now;
  AbortSignal.timeout = milliseconds => {
    const controller = new AbortController();
    timeouts.push({ deadline: now + milliseconds, controller });
    return controller.signal;
  };
  const delay = timers.setTimeout;
  timers.setTimeout = (milliseconds, value, options) => {
    options?.signal?.throwIfAborted();
    assert.equal(milliseconds, 1000, 'The pending poll must wait for the remaining watch deadline');
    now += milliseconds;
    for (const { deadline, controller } of timeouts) {
      if (now >= deadline) controller.abort(new DOMException('The operation timed out', 'TimeoutError'));
    }
    return delay(0, value, options);
  };
  syncBuiltinESMExports();
  process.once('exit', code => {
    if (code === 8 && now - start !== 1000) {
      process.exitCode = 1;
      assert.equal(now - start, 1000, 'The pending watch must reach its deadline after one poll');
    }
  });
}
