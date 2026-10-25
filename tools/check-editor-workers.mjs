import assert from 'node:assert/strict';
import { source } from './correction-source.mjs';
import { saveContract } from './editor-contract.mjs';

const file = 'pages/functions/edit/video/[id].ts';
const fixes = ['4a6c53d', 'b99e48c', '0ab8b70', 'd3b979d', '39ffbe6'];

function verify(result) {
  assert.deepEqual(result.workerViolations, [], 'Worker bootstrap contract: keep the self-contained blob override active during construction and load');
  assert.equal(result.workers.length, 2, 'Worker bootstrap contract: exercise construction and load');
  assert.ok(result.restoredWorker, 'Worker bootstrap contract: restore the browser Worker after load');
}

verify(await saveContract(source(file)));
for (const fix of fixes) {
  const result = await saveContract(source(file, fix + '^'));
  assert.throws(() => verify(result), /Worker bootstrap contract/, `${fix}^ must reject the real broken worker bootstrap`);
  console.log(`${fix}^: rejected broken worker bootstrap`);
}
console.log('Editor workers: current contract and all historical controls passed');
