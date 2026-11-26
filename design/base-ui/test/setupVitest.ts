import { beforeAll, vi } from 'vitest';
import setupVitest from '@mui/internal-test-utils/setupVitest';
// eslint-disable-next-line import/no-relative-packages
import '../packages/react/test/addVitestMatchers';
import '@testing-library/jest-dom/vitest';
import { reset as resetBuiltError } from '@base-ui/utils/error';
import { resetAnimationFrameScheduler as resetBuiltScheduler } from '@base-ui/utils/useAnimationFrame';

declare global {
  // eslint-disable-next-line vars-on-top
  var BASE_UI_ANIMATIONS_DISABLED: boolean;
}

let resetSourceError = () => {};
let resetSourceScheduler = () => {};

setupVitest();

beforeAll(async () => {
  // In compiler tests with workspace aliases disabled, the source module and package entry
  // can be loaded as separate instances, so reset the source copy too.
  // eslint-disable-next-line import/no-relative-packages
  ({ reset: resetSourceError } = await import('../packages/utils/src/error'));
  ({ resetAnimationFrameScheduler: resetSourceScheduler } = await import(
    // eslint-disable-next-line import/no-relative-packages
    '../packages/utils/src/useAnimationFrame'
  ));
});

afterEach(() => {
  vi.resetAllMocks();
  globalThis.BASE_UI_ANIMATIONS_DISABLED = true;
  // `warn` and `error` share one log-once store, so this also clears deduplicated warnings.
  resetBuiltError();
  resetSourceError();
  // Drop animation frame callbacks that were scheduled but never ran (e.g. under fake timers torn
  // down before the frame fired). The scheduler is process-global, so without this they would leak
  // into a later test and run there against stale state.
  resetBuiltScheduler();
  resetSourceScheduler();
});

globalThis.BASE_UI_ANIMATIONS_DISABLED = true;

if (typeof window !== 'undefined' && window?.navigator?.userAgent?.includes('jsdom')) {
  globalThis.requestAnimationFrame = (cb) => {
    setTimeout(() => cb(0), 0);
    return 0;
  };
}

// Bridge @mui/internal-test-utils chai matchers to bun:test expect.extend (in vitest they override jest-dom).
if ((globalThis as any).Bun) {
  const { expect: bunExpect } = await import('bun:test');
  const chai = await import(
    (globalThis as any).Bun.resolveSync(
      'chai',
      (globalThis as any).Bun.resolveSync('@mui/internal-test-utils/package.json', process.cwd())
        .replace(/package\.json$/, ''),
    )
  );
  const matchers: Record<string, any> = {};
  for (const name of [
    'toBeInaccessible',
    'toHaveVirtualFocus',
    'toHaveInlineStyle',
    'toHaveComputedStyle',
    'toThrowMinified',
    'toWarnDev',
    'toErrorDev',
    'toBeHidden',
    'toBeVisible',
    'toHaveFocus',
    'toHaveAccessibleName',
    'toHaveAccessibleDescription',
  ]) {
    matchers[name] = function bridged(this: any, received: any, ...args: any[]) {
      let a = chai.expect(received);
      if (this?.isNot) a = a.not;
      let message = '';
      let ok = true;
      try {
        (a as any)[name](...args);
      } catch (error: any) {
        ok = false;
        message = String(error?.message ?? error);
      }
      return { pass: this?.isNot ? !ok : ok, message: () => message || `${name} matched` };
    };
  }
  bunExpect.extend(matchers);
}
