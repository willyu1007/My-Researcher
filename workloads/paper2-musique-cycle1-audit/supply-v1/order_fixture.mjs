// Reuse the disconnected foundation and its checks with a separate workspace and new payload.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { prepareFixture, verifyFrozen, validateReturn, localDiagnostic } from './foundation.mjs'
import {
  canonicalizeExperimentV2Json as canon
} from '../../../packages/shared/src/research-lifecycle/experiment-v2-canonical-hash.ts'

const hash = data => createHash('sha256').update(data).digest('hex')
const load = file => JSON.parse(readFileSync(file,'utf8'))
const save = (file,data) => writeFileSync(file,data,{flag:'wx',mode:0o400})
const action = process.argv[2]
assert.ok(['check','fit','verify'].includes(action))
const root = process.env.P516_SUPPLY
const base = join(root,'private/order')
const pins = load(join(root,'checks/training-year.json'))
assert.equal(pins.task,'year-order-v1')
for (const [name,pin] of Object.entries(pins.inputs)) {
  assert.equal(hash(readFileSync(join(base,'workspace',name))),pin)
}
for (const name of ['foundation.mjs','order_fixture.mjs','order_model.py','year_words.py','order_fit.py']) {
  assert.equal(hash(readFileSync(new URL('./'+name, import.meta.url))), pins.definitions[name])
}
assert.equal(pins.definitions['order_model.py'],pins.inputs['code/probe_model.py'])
const info=prepareFixture(base,process.env.P516_PYTHON)
verifyFrozen(info)
const key=join(base,'input-lock.json')
const sealed=join(root,'checks/ef-calendar.json')
const fitted=join(base,'fitted.json')
const lock={task:pins.task,bundle:info.bundle,request_digest:info.payload_digest}
if (action==='check') {
  console.log('Verified independent year-test workspace', info.bundle_digest)
} else {
  if (action==='fit') {
    assert.ok(!existsSync(sealed) && !existsSync(fitted))
    save(key,canon(lock))
    const result=localDiagnostic(info)
    save(sealed,canon({...result,task:pins.task}))
    save(fitted,readFileSync(join(info.request.output_dir,'probe.json')))
  }
  const verified={...validateReturn(info),task:pins.task}
  assert.deepEqual(load(key),lock)
  assert.deepEqual(load(sealed),verified)
  assert.equal('sha256:'+hash(readFileSync(fitted)),verified.model_digest)
  assert.equal(load(fitted).task,pins.task)
  assert.equal(verified.training_rows,320)
  assert.equal(verified.provider_submissions,0)
  console.log('Verified direct CPU payload and held artifact',verified.training_rows,verified.model_digest)
}
