// Bun test preload: replaces vitest `setupFiles` + `environment: 'jsdom'`.
import { mock, expect, afterEach } from 'bun:test';
import * as bunTest from 'bun:test';
import { JSDOM, VirtualConsole } from 'jsdom';

// jsdom reports unimplemented APIs (navigation, requestSubmit) as console errors, which fail-on-console would turn into test failures.
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', (error: Error) => {
  if (!error.message.startsWith('Not implemented')) console.error(error);
});
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost',
  pretendToBeVisual: true,
  virtualConsole,
});
const g = globalThis as any;
g.window = dom.window;
const keep = new Set([
  'undefined',
  'console',
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'queueMicrotask',
  'performance',
  'fetch',
  'URL',
  'URLSearchParams',
  'TextEncoder',
  'TextDecoder',
  'Blob',
  'File',
  'Headers',
  'Request',
  'Response',
  'structuredClone',
  'crypto',
  'globalThis',
  'self',
  'top',
  'parent',
  'frames',
  'window',
]);
for (const key of Object.getOwnPropertyNames(dom.window)) {
  if (keep.has(key)) continue;
  // DOM interfaces and window APIs always come from jsdom so instanceof checks agree.
  if (
    /^[A-Z]/.test(key) ||
    !(key in g) ||
    [
      'document',
      'navigator',
      'getComputedStyle',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'matchMedia',
      'location',
      'history',
      'localStorage',
      'sessionStorage',
    ].includes(key)
  ) {
    try {
      g[key] = (dom.window as any)[key];
    } catch {}
  }
}
g.window = g;
// `document.defaultView` (ownerWindow) must be globalThis so vi.stubGlobal / vi.spyOn(window, ...) are seen.
Object.defineProperty(dom.window.document, 'defaultView', { configurable: true, get: () => g });
// `window === globalThis` here, but jsdom's Event only dispatches on jsdom's EventTarget.
for (const m of ['addEventListener', 'removeEventListener', 'dispatchEvent']) {
  g[m] = (dom.window as any)[m].bind(dom.window);
}
g.IS_REACT_ACT_ENVIRONMENT = true;
g.BASE_UI_ANIMATIONS_DISABLED = true;

// vitest passes a per-test context ({ expect, task, onTestFinished }) to hooks; bun:test does not.
// Hooks are wrapped with zero-arity functions (bun treats declared params as a done callback).
let current: { task: object; finished: Array<() => unknown> } = { task: {}, finished: [] };
const ctx = () => ({
  expect: bunTest.expect,
  task: current.task,
  onTestFinished: (cb: () => unknown) => {
    current.finished.push(cb);
  },
});
bunTest.beforeEach(() => {
  current = { task: {}, finished: [] };
});
// vitest passes the test context ({ expect, task, skip, onTestFinished }) to test functions; bun
// treats a declared parameter as a `done` callback, so wrap those into zero-arity functions.
const SKIP = Symbol('skip');
// vitest unmounts roots before late async updates (floating-ui `computePosition().then(setState)`)
// land; bun runs `afterEach` later, so those updates would warn about missing act(). Unmount as
// soon as the test function settles.
let rtlCleanup: (() => void) | undefined;
try {
  rtlCleanup = (
    await import((globalThis as any).Bun.resolveSync('@testing-library/react/pure.js', process.cwd()))
  ).cleanup;
} catch {}
const wrapTest = (orig: any) =>
  new Proxy(orig, {
    apply(target, _this, [name, fn, ...rest]: any[]) {
      if (typeof fn !== 'function') return target(name, fn, ...rest);
      return target(
        name,
        async function () {
          try {
            return await (fn.length > 0
              ? fn({
                  ...ctx(),
                  skip: () => {
                    throw SKIP;
                  },
                })
              : fn());
          } catch (e) {
            if (e === SKIP) return undefined;
            throw e;
          } finally {
            rtlCleanup?.();
          }
        },
        ...rest,
      );
    },
    get(target, key) {
      const v = target[key];
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
const wrapHook = (hook: (fn: () => unknown) => void) => (fn: (c: any) => unknown) =>
  hook(() => fn(ctx()));
const vitestShim: Record<string, unknown> = {};
for (const k of ['describe', 'it', 'test', 'expect', 'beforeAll', 'afterAll', 'mock', 'spyOn', 'jest', 'vi']) {
  vitestShim[k] = (bunTest as any)[k];
}
vitestShim.it = wrapTest(bunTest.it);
vitestShim.test = wrapTest(bunTest.test);
vitestShim.beforeEach = wrapHook(bunTest.beforeEach as any);
vitestShim.afterEach = wrapHook(bunTest.afterEach as any);
vitestShim.onTestFinished = ctx().onTestFinished;
vitestShim.vi = (bunTest as any).vi ?? (bunTest as any).jest;
mock.module('vitest', () => vitestShim);
bunTest.afterEach(async () => {
  for (const cb of current.finished.reverse()) await cb();
});

// @mui/internal-test-utils reads vitest's `expect.getState()`; bun:test has no equivalent.
if (!(expect as any).getState) {
  (expect as any).getState = () => ({ currentTestName: '', testPath: '', isNot: false });
}

// vitest `globals: true`
for (const [k, v] of Object.entries(bunTest)) {
  g[k] = v;
}
g.it = vitestShim.it;
g.test = vitestShim.test;
g.onTestFinished = ctx().onTestFinished;
g.beforeEach = vitestShim.beforeEach;
g.afterEach = vitestShim.afterEach;
g.vi = (bunTest as any).vi ?? (bunTest as any).jest;

// vitest `setupFiles`: chai plugins, RTL cleanup, fail-on-console, animation flags.
await import('./setupVitest');
