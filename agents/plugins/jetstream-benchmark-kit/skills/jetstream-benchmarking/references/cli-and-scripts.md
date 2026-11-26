# WebKit/JetStream CLI Flags & Scripts (5fb9b4915f47)

## `cli.js` Flags (pass after `--` for `jsc` / `d8`)

| Flag | Parameter | Purpose |
|---|---|---|
| `--help` | `help` | Print driver help, available tags, and available test names |
| `--iteration-count=<n>` | `testIterationCount` | Override default iteration count (`120`) |
| `--worst-case-count=<n>` | `testWorstCaseCount` | Override default worst-case sample count (`4`) |
| `--dump-json-results` | `dumpJSONResults` | Print summary JSON to stdout |
| `--dump-test-list` | `dumpTestList` | Print selected test list without running |
| `--ramification` | `RAMification` | Enable `RAMification.py` run mode |
| `--no-prefetch` | `prefetchResources` | Disable resource prefetching (requires `npm run decompress`) |
| `--group-details` | `groupDetails` | Print detailed per-group items |
| `--test=<a,b>` | `test` | Comma-separated workloads (e.g., `8bitbench-wasm,web-ssr`) |
| `--exclude=<a,b>` | `exclude` | Comma-separated workloads to exclude |
| `--tag=<tags>` | `tag` | Filter workloads by tag |
| `--start-automatically` | `startAutomatically` | Auto-start benchmark |
| `--start-delay=<ms>` | `startDelay` | Delay before starting |
| `--report=<url>` | `report` | Report results to a collection server |
| `--custom-pre-iteration-code=<js>` | `customPreIterationCode` | Custom JS before each iteration |
| `--custom-post-iteration-code=<js>` | `customPostIterationCode` | Custom JS after each iteration |
| `--force-gc` | `forceGC` | Call `globalThis.gc()` before each benchmark |

## Package Scripts (`WebKit/JetStream/package.json`)

```json
{
    "name": "jetstream",
    "version": "3.0.0-alpha",
    "description": "An open source repository for the JetStream benchmark.",
    "engines": {
        "node": ">=22.0.0",
        "npm": ">=8.19.3"
    },
    "repository": {
        "type": "git",
        "url": "git+https://github.com/WebKit/JetStream.git"
    },
    "bugs": {
        "url": "https://github.com/WebKit/JetStream/issues"
    },
    "license": "SEE LICENSE IN LICENSE",
    "scripts": {
        "prepare": "node utils/version-check.mjs",
        "server": "npm run prepare --silent && node tests/server.mjs",
        "compress": "npm run prepare --silent && node utils/compress.mjs",
        "decompress": "npm run prepare --silent && node utils/compress.mjs --decompress --keep",
        "lint:check": "npm run prepare --silent && eslint **/*.{js,mjs,jsx,ts,tsx}",
        "pretty:check": "npm run prepare --silent && prettier --check ./",
        "pretty:format": "npm run prepare --silent && prettier --write ./",
        "format:check": "npm run prepare --silent && npm run pretty:check && npm run lint:check",
        "test:prepare": "npm run prepare --silent && npm run decompress -- --quiet",
        "test:chrome": "npm run test:prepare && node tests/run-browser.mjs --browser chrome",
        "test:firefox": "npm run test:prepare && node tests/run-browser.mjs --browser firefox",
        "test:safari": "npm run test:prepare && node tests/run-browser.mjs --browser safari",
        "test:edge": "npm run test:prepare && node tests/run-browser.mjs --browser edge",
        "test:shell": "npm run test:prepare && npm run test:v8 && npm run test:jsc && npm run test:spidermonkey",
        "test:v8": "npm run test:prepare && node tests/run-shell.mjs --shell v8",
        "test:jsc": "npm run test:prepare && node tests/run-shell.mjs --shell jsc",
        "test:spidermonkey": "npm run test:prepare && node tests/run-shell.mjs --shell spidermonkey",
        "test:build": "npm run test:prepare && node tests/run-build.mjs",
        "test:license": "npm run test:prepare && node tests/run-license.mjs",
        "test:in-depth": "npm run test:prepare && node tests/run-in-depth.mjs"
    },
    "devDependencies": {
        "@actions/core": "^1.11.1",
        "command-line-args": "^5.2.1",
        "command-line-usage": "^6.1.3",
        "es-main": "^1.3.0",
        "eslint": "^8.38.0",
        "glob": "^11.0.3",
        "jsdom": "^28.0.0",
        "jsvu": "^2.5.1",
        "local-web-server": "^5.4.0",
        "prettier": "^2.8.8",
        "selenium-webdriver": "^4.36.0"
    }
}
```
