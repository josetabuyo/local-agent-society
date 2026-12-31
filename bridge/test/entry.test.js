import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as index from '../src/index.js';

// v1.22.0 shipped a bridge that could not start: bin/las-bridge.js imported a name src/index.js did not export, and
// every other test imports the modules directly. No new session could connect.
test('everything the bridge program imports from src/index.js is exported there', () => {
  const src = readFileSync(new URL('../bin/las-bridge.js', import.meta.url), 'utf8');
  const names = [...src.matchAll(/import \{([^}]*)\} from '\.\.\/src\/index\.js'/g)].flatMap((m) => m[1].split(','))
    .map((n) => n.replace(/\/\/.*$/gm, '').trim().split(/\s+as\s+/)[0]).filter(Boolean);
  assert.ok(names.length > 5, 'the import is still found');
  assert.deepEqual(names.filter((n) => !(n in index)), []);
});
