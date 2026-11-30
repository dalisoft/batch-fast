import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getFastEnv } from '../src/utils/env.js';

describe('getFastEnv', () => {
  it('prefers BATCH_FAST_* over legacy AGY_FAST_* and falls back when unset or blank', () => {
    assert.equal(
      getFastEnv({ AGY_FAST_SPILL: 'off', BATCH_FAST_SPILL: '1' }, 'SPILL'),
      '1'
    );
    assert.equal(getFastEnv({ AGY_FAST_SPILL: 'off' }, 'SPILL'), 'off');
    assert.equal(
      getFastEnv({ AGY_FAST_SPILL: 'off', BATCH_FAST_SPILL: '  ' }, 'SPILL'),
      'off'
    );
    assert.equal(getFastEnv({}, 'SPILL'), undefined);
  });

  it('matches names case-insensitively on win32', () => {
    assert.equal(
      getFastEnv({ batch_fast_tools: 'batch_search' }, 'TOOLS', 'win32'),
      'batch_search'
    );
    assert.equal(
      getFastEnv({ batch_fast_tools: 'batch_search' }, 'TOOLS', 'linux'),
      undefined
    );
  });
});
