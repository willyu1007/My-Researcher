// Disconnected diagnostic. No app, database, queue, provider client or approval record.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import {
  computeLocalArtifactDigestV1, ExperimentFoundationLocalProcessPayloadV1Service
} from '../../../apps/backend/src/services/experiment-foundation-local-process-payload-v1-service.ts'
import {
  EXPERIMENT_FOUNDATION_SCIENTIFIC_RESULT_PARSER_VERSION_V1 as parser,
  EXPERIMENT_FOUNDATION_SCIENTIFIC_RESULT_PARSER_HASH_V1 as parserHash
} from '../../../apps/backend/src/services/experiment-foundation-scientific-source-v1-service.ts'
import {
  experimentFoundationProviderResultEnvelopeV1Schema as envelope,
  experimentFoundationExecutionBundleContentV4Schema as bundleSchema
} from '../../../packages/shared/src/research-lifecycle/experiment-foundation-real-provider-v2-contracts.ts'
import {
  experimentFoundationScientificResultPayloadV1Schema as scientificResult
} from '../../../packages/shared/src/research-lifecycle/experiment-foundation-scientific-source-v1-contracts.ts'
import {
  serverHashExperimentFoundationExecutionBundleRevisionV2 as bundleHash,
  serverHashExperimentFoundationLocalArtifactPinV1 as pinHash,
  canonicalizeExperimentV2Json as canon
} from '../../../packages/shared/src/research-lifecycle/experiment-v2-canonical-hash.ts'

const { Ajv } = createRequire(new URL('../../../apps/backend/package.json', import.meta.url))('ajv')
const ajv = new Ajv({strict:false})
const schema = [bundleSchema,envelope,scientificResult].map(x=>ajv.compile(x))
const check = (n,p) => assert.ok(schema[n](p), ajv.errorsText(schema[n].errors))
const hash = bytes => 'sha256:' + createHash('sha256').update(bytes).digest('hex')
const json = p => JSON.parse(readFileSync(p, 'utf8'))
const save = (p,bytes) => writeFileSync(p,bytes,{flag:'wx',mode:0o400})
const cellKey = 'synthetic-verifier'

// Synthetic IDs let the pure payload materializer check internal consistency. They have no owner identity.
export function prepareFixture(base,py) {
  assert.ok(path.isAbsolute(py))
  const workspaceRoot = realpathSync(path.join(base,'workspace'))
  const pin = relative_path => {
    const entry = {relative_path,content_digest:computeLocalArtifactDigestV1(path.join(workspaceRoot,relative_path))}
    return {...entry,pin_digest:pinHash(entry)}
  }
  const input = pin('data')
  const dataset = {asset_type:'Dataset',logical_id:'offline-p516-train',revision_id:'offline-p516-train-v1',
                   revision_sequence:1,content_hash:input.content_digest}
  // Diagnostic bundles have no registered scientific-result schema. Validate the payload separately.
  const contract = {result_envelope_schema:'ExperimentFoundationProviderResultEnvelope@v1',
    result_object_name:'result.json', parser_profile_version:parser, parser_profile_hash:parserHash}
  const bundle = {execution_bundle_schema_version:'v4',code_artifact:pin('code'),
    inputs:[{...input,ordinal:1,dataset_revision:dataset}],
    container_image:{runtime_kind:'local_python_venv',python_version:'3.12'},
    permitted_scope:'local_process_diagnostic',entrypoint:py,arguments:['-I','-B','probe_model.py'],
    dependency_lock_digest:hash(readFileSync(path.join(workspaceRoot,'code/versions.json'))),
    output_contract:contract}
  check(0,bundle)
  const ref = {execution_bundle_id:'offline-p516-code',execution_bundle_revision_id:'offline-p516-code-v1',
               revision_sequence:1,content_hash:bundleHash(bundle)}
  const work = {external_pi_work_order_revision_id:'offline-p516-spec',
                external_pi_work_order_revision_hash:hash(canon([cellKey,ref]))}
  const identity = {external_pi_cell_id:'offline-p516-cell-spec',external_pi_cell_hash:hash(canon([work,cellKey]))}
  const task = {...work,...identity,execution_bundle:ref,training_task_spec_id:'offline-p516-cpu',
    command_snapshot:{command:py,arguments:[...bundle.arguments,'--cell-key='+cellKey]},
    resource_snapshot:{execution_flavor:'local-cpu'},retry_snapshot:{timeout_seconds:120},
    io_snapshot:{...contract,input_mirror_ordinals:[1]}}
  const taskHash = hash(canon(task))
  const run = {...work,run_id:'offline-p516-diagnostic',run_manifest_hash:hash(canon([taskHash,work]))}
  const run_cell = {...identity,run_id:run.run_id,run_cell_id:'offline-p516-fit',
    cell_key:cellKey,training_task_spec_id:task.training_task_spec_id,training_task_spec_hash:taskHash}
  const configuration = {run,run_cell,task_spec:{...task,task_spec_hash:taskHash},
    execution_bundle_revision:{...ref,schema_version:'v4',revision_content:bundle},
    provider_idempotency_key:'offline-p516-'+taskHash}
  const profile = {schema_version:'LocalProcessRealProviderProfile@v1',provider:'local_process',
    namespace:'offline-p516-diagnostic',flavor:'local-cpu',timeout_seconds:120,python_executable:py,
    workspace_root:workspaceRoot,runs_root:path.join(realpathSync(base),'local-fixture')}
  const local = new ExperimentFoundationLocalProcessPayloadV1Service()
  const payload = local.materialize(configuration,profile)
  // No ProviderPayload record is persisted or passed to the transport.
  return {bundle,request:payload.run_request,bundle_digest:ref.content_hash,payload_digest:payload.record.payload_hash}
}

export function verifyFrozen(f) {
  const r=f.request
  check(0,f.bundle)
  assert.equal(f.bundle_digest,bundleHash(f.bundle))
  assert.equal(f.bundle.permitted_scope,'local_process_diagnostic')
  assert.equal(f.bundle.code_artifact.content_digest,computeLocalArtifactDigestV1(r.code_dir))
  assert.equal(r.code_digest,f.bundle.code_artifact.content_digest)
  assert.equal(r.input_mounts.length,1)
  assert.equal(f.bundle.inputs[0].content_digest,computeLocalArtifactDigestV1(r.input_mounts[0].resolved_dir))
  assert.equal(r.environment.EXPERIMENT_FOUNDATION_INPUT_1_DIR,r.input_mounts[0].resolved_dir)
  assert.equal(r.flavor,'local-cpu')
  assert.equal(r.attempts,1)
  assert.deepEqual(r.command,[r.environment.EXPERIMENT_FOUNDATION_PYTHON,'-I','-B','probe_model.py','--cell-key='+cellKey])
  assert.equal(r.cwd,r.code_dir)
  assert.equal(r.output_dir,r.environment.EXPERIMENT_FOUNDATION_OUTPUT_DIR)
  assert.equal(r.timeoutSeconds,120)
}

export function validateReturn(f) {
  verifyFrozen(f)
  const r=f.request
  const text=readFileSync(path.join(r.output_dir,'result.json'),'utf8')
  const payload=JSON.parse(text)
  assert.equal(text,canon(payload))
  check(1,payload)
  const {outputs,...source}=payload
  assert.deepEqual(source,JSON.parse(r.environment.EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON))
  const main=outputs.scientific_result
  check(2,main)
  assert.equal(main.artifacts.length,1)
  const model=readFileSync(path.join(r.output_dir,'probe.json'))
  assert.equal(main.artifacts[0].byte_size,model.length)
  assert.equal(main.artifacts[0].content_hash,hash(model))
  const body=JSON.parse(model)
  assert.equal(body.disconnected,true)
  assert.equal(body.cell,cellKey)
  assert.equal(main.observations[0].value,body.training_correct)
  assert.equal(main.observations[0].statistic.sample_size,body.model.examples)
  assert.equal('sha256:'+body.feature_digest,hash(readFileSync(path.join(r.input_mounts[0].resolved_dir,'training.json.gz'))))
  return {disconnected:true,provider_submissions:0,registered_runs:0,training_rows:body.model.examples,
    training_correct:body.training_correct,code_digest:r.code_digest,training_digest:r.input_mounts[0].content_digest,
    model_digest:hash(model),bundle_digest:f.bundle_digest,request_digest:f.payload_digest,parser_hash:parserHash,
    envelope_digest:hash(text),cell_key:cellKey,scope:f.bundle.permitted_scope,transport:'none'}
}

export function localDiagnostic(f) {
  verifyFrozen(f)
  const r=f.request
  assert.ok(!existsSync(r.output_dir),'refusing second local calculation')
  const [program,...args]=r.command
  execFileSync(program,args,{cwd:r.cwd,timeout:1000*r.timeoutSeconds,env:{
    ...r.environment,PATH:'/usr/bin:/bin',VECLIB_MAXIMUM_THREADS:'1',OPENBLAS_NUM_THREADS:'1',
    OMP_NUM_THREADS:'1',MKL_NUM_THREADS:'1',LC_ALL:'C',PYTHONDONTWRITEBYTECODE:'1'}})
  return validateReturn(f)
}

function main(action) {
  assert.ok(['check','fit','verify'].includes(action))
  const root=process.env.P516_SUPPLY
  const base=path.join(root,'private/probe')
  const pins=json(path.join(root,'checks/training-inputs.json'))
  const integrated=path.join(base,'workspace')
  for (const [name,pin] of Object.entries(pins.inputs)) {
    assert.equal(hash(readFileSync(path.join(integrated,name))),'sha256:'+pin)
  }
  assert.equal(hash(readFileSync(new URL('./probe_model.py',import.meta.url))),'sha256:'+pins.inputs['code/probe_model.py'])
  const f=prepareFixture(base,process.env.P516_PYTHON)
  verifyFrozen(f)
  if (action==='check') {
    console.log('Verified local v4 payload',f.bundle_digest)
    return
  }
  const pathReceipt=path.join(root,'checks/ef-offline.json')
  const model=path.join(base,'fitted.json')
  const dir=f.request.output_dir
  if (action==='fit') {
    assert.ok(!existsSync(pathReceipt) && !existsSync(model))
    save(path.join(base,'input-lock.json'),canon({bundle:f.bundle,request_digest:f.payload_digest}))
    const receipt=localDiagnostic(f)
    save(pathReceipt,canon(receipt))
    save(model,readFileSync(path.join(dir,'probe.json')))
  }
  assert.deepEqual(json(path.join(base,'input-lock.json')),{bundle:f.bundle,request_digest:f.payload_digest})
  const accepted=validateReturn(f)
  assert.deepEqual(json(pathReceipt),accepted)
  assert.equal(hash(readFileSync(model)),accepted.model_digest)
  console.log('Verified disconnected training rows',accepted.training_rows,accepted.model_digest)
}

if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) main(process.argv[2])
