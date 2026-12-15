import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { prepareFixture, verifyFrozen, localDiagnostic, validateReturn } from '../foundation.mjs'

test('production v4 materializer and scientific contract bind a disconnected CPU cell', (t) => {
  const base = mkdtempSync(path.join(os.tmpdir(),'p516-offline-'))
  t.after(() => rmSync(base, {recursive:true,force:true}))
  const py = process.env.P516_PYTHON
  const code = path.join(base,'workspace/code')
  const input = path.join(base,'workspace/data')
  mkdirSync(code,{recursive:true})
  mkdirSync(input)
  copyFileSync(new URL('../probe_model.py',import.meta.url),path.join(code,'probe_model.py'))
  writeFileSync(path.join(code,'versions.json'),execFileSync(py,['-B','-c',
    'import json,sys;print(json.dumps(dict(python=".".join(map(str,sys.version_info[:3])),packages={})))']))
  const rows = [0,1,2,3].map(d=>({x:{a:d},y:d>1,split:'train',family:'f01.1'}))
  writeFileSync(path.join(input,'training.json.gz'),gzipSync(JSON.stringify(rows)))
  const f = prepareFixture(base,py)
  const g = prepareFixture(base,py)
  assert.deepEqual(f,g)
  assert.equal(f.bundle.permitted_scope,'local_process_diagnostic')
  assert.equal(f.bundle.execution_bundle_schema_version,'v4')
  assert.equal(f.request.attempts,1)
  verifyFrozen(f)
  const out = localDiagnostic(f)
  assert.equal(out.training_rows,4)
  assert.equal(out.disconnected,true)
  assert.equal(out.provider_submissions,0)
  assert.deepEqual(out,validateReturn(f))
  assert.throws(()=>localDiagnostic(f))
  const target=path.join(f.request.output_dir,'probe.json')
  writeFileSync(target,Buffer.concat([readFileSync(target),Buffer.of(32)]))
  assert.throws(()=>validateReturn(f))
  writeFileSync(path.join(input,'training.json.gz'),'drift')
  assert.throws(()=>verifyFrozen(f))
})
