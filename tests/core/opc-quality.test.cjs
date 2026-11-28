'use strict';
const RUNTIME_SCRIPTS = require('node:path').resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
const TEST_TEMP = require('node:fs').realpathSync(require('node:os').tmpdir());
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process');
const state = require(RUNTIME_SCRIPTS + '/opc-state.cjs'), q = require(RUNTIME_SCRIPTS + '/opc-quality.cjs');
const {seedReviews}=require('./opc-plan-review.test-helper.cjs');
const root = fs.mkdtempSync(path.join(TEST_TEMP, 'opc-quality-v3-'));
let count = 0;
test.after(() => { assert.equal(path.dirname(path.resolve(root)), path.resolve(TEST_TEMP)); assert.ok(path.basename(root).startsWith('opc-quality-v3-')); fs.rmSync(root, {recursive:true,force:true}); });
function fixture({ approved = true, profile = 'standard', mode = 'build', broken = false } = {}) {
  const p = path.join(root, 'project ' + (++count)); fs.mkdirSync(p);
  fs.mkdirSync(path.join(p,'src')); fs.writeFileSync(path.join(p,'src/add.cjs'), 'module.exports=(a,b)=>a'+(broken?'-':'+')+'b;\n');
  fs.writeFileSync(path.join(p,'test.cjs'), "const assert=require('node:assert/strict');assert.equal(require('./src/add.cjs')(2,3),5);\n");
  const result = state.initTask(p, {'--title':'Example','--goal':'Addition','--id':'example','--mode':mode,'--quality-profile':profile});
  const d = result.taskDir;
  fs.writeFileSync(path.join(d,'proposal.md'), '# Proposal\nImplement tested addition.\n');
  if (!fs.existsSync(path.join(d,'quality.json'))) q.init(d, {});
  requirement(d);
  if(mode!=='review')seedReviews(d,{requirements:false});
  state.submitPlan(d, {'--plan':'proposal.md'});
  if (approved && mode === 'build') state.approvePlan(d, {'--by':'user','--message':'同意方案，开始实施'});

  return {p,d};
}
function requirement(d, checks='CHECK-001') { q.setRequirement(d, {'--id':'AC-001','--summary':'2+3 is 5','--architecture':'ARCH-001','--files':'src/add.cjs','--checks':checks}); }
function runCheck(d,p,id='CHECK-001',file='check.json') {
  fs.writeFileSync(path.join(d,file),JSON.stringify({command:[process.execPath,'test.cjs'],inputs:['test.cjs'],timeoutMs:20000}));
  return q.recordCheck(d,{'--id':id,'--stage':'qa','--spec':file});
}
function delivery(d) {
  fs.writeFileSync(path.join(d,'acceptance.md'),'# Acceptance\nChecked AC-001 and actual fixture command result.\n');
  return q.recordDelivery(d,{'--tier':'开发版','--entry':'node test.cjs','--reviewer':'director-review','--evidence':'acceptance.md'});
}
function raw(d) { return fs.readFileSync(path.join(d,'quality.json'),'utf8'); }

test('new build initializes standard or chosen profile and requires quality completion',()=>{
  for(const profile of ['light','standard','strict']) {
    const {d}=fixture({profile}); const task=state.readTask(d).task;
    assert.equal(task.qualityRequired,true); assert.equal(q.readLedger(d).profile,profile);
    assert.ok(fs.existsSync(path.join(d,'plan-review.json')));
    assert.equal(q.check(d,{'--stage':'delivery'}).passed,false);
    assert.throws(()=>state.updateTask(d,{'--status':'completed','--phase':'delivery'}),/Quality/);
  }
});
test('complete traced command evidence and director acceptance permits completion',()=>{
  const {d,p}=fixture();  assert.equal(q.check(d,{'--stage':'plan'}).passed,true);
  assert.equal(q.check(d,{'--stage':'architecture'}).passed,true);
  assert.equal(runCheck(d,p).check.exitCode,0); assert.equal(q.check(d,{'--stage':'qa'}).passed,true);
  assert.equal(q.check(d,{'--stage':'delivery'}).passed,false);
  delivery(d); assert.equal(q.check(d,{'--stage':'delivery'}).passed,true);
  assert.equal(state.updateTask(d,{'--status':'completed','--phase':'delivery'}).status,'completed');
});
test('failed check -> correct owner return -> repair -> new check -> mapping revision -> resolve -> delivery',()=>{
  const {d,p}=fixture({broken:true}); 
  assert.notEqual(runCheck(d,p).check.exitCode,0);
  assert.equal(q.check(d,{'--stage':'qa'}).passed,false);
  q.recordReturn(d,{'--code':'SOURCE_DEFECT','--ref':'AC-001','--evidence':'CHECK-001 exit 1 and mismatch','--fix':'Use addition rather than subtraction'});
  assert.equal(q.readLedger(d).returns[0].owner,'engineer');
  fs.writeFileSync(path.join(p,'src/add.cjs'),'module.exports=(a,b)=>a+b;\n');
  assert.equal(runCheck(d,p,'CHECK-002','retry.json').check.exitCode,0);
  q.reviseRequirement(d,{'--id':'AC-001','--reason':'Fix verified with fresh evidence','--checks':'CHECK-002'});
  assert.equal(q.check(d,{'--stage':'qa'}).passed,false);
  q.resolveReturn(d,{'--id':'RETURN-001','--check':'CHECK-002','--summary':'AC-001 now passes after root cause fix'});
  assert.equal(q.check(d,{'--stage':'qa'}).passed,true);
  assert.equal(q.readLedger(d).checks.length,2); assert.equal(q.readLedger(d).revisions.length,1);
  delivery(d); assert.equal(state.updateTask(d,{'--status':'completed','--phase':'delivery'}).status,'completed');
});
test('new build requires approval before recording command or observation evidence',()=>{
  const {d,p}=fixture({approved:false}); 
  fs.writeFileSync(path.join(d,'observation.txt'),'Evidence');
  const before=raw(d); assert.throws(()=>runCheck(d,p),/approved proposal/);
  assert.throws(()=>q.recordObservation(d,{'--id':'CHECK-002','--evidence':'observation.txt','--summary':'Observed'}),/approved proposal/);
  assert.equal(raw(d),before);
});
test('new preapproval findings cannot be misrecorded as build/test returns',()=>{
  const {d}=fixture({approved:false}),before=raw(d);
  assert.throws(()=>q.recordReturn(d,{'--code':'AC_UNTESTABLE','--ref':'AC-001','--evidence':'Specific ambiguity','--fix':'State an observable result'}),/opc-plan-review/);
  assert.equal(raw(d),before);
});
test('plan gate blocks unresolved existing quality returns before proposal submission',()=>{
  const {d}=fixture();
  q.recordReturn(d,{'--code':'AC_UNTESTABLE','--ref':'AC-001','--evidence':'Missing boundary','--fix':'Define the boundary'});
  const before=fs.readFileSync(path.join(d,'task.json'),'utf8');
  assert.equal(q.check(d,{'--stage':'plan'}).passed,false);
  assert.throws(()=>state.submitPlan(d,{'--plan':'proposal.md'}),/unresolved return/);
  assert.equal(fs.readFileSync(path.join(d,'task.json'),'utf8'),before);
});
test('preapproval legacy return closes only through exact adopted issue and original-reviewer recheck',()=>{
  const {d,p}=fixture({approved:false}),review=require(RUNTIME_SCRIPTS + '/opc-plan-review.cjs');
  // Model a v3.3 preapproval record; current recordReturn deliberately rejects it.
  const ledger=q.readLedger(d),item={id:'RETURN-001',code:'AC_UNTESTABLE',owner:'product',stage:'product',ref:'AC-001',evidence:'Legacy plan omitted zero boundary',fix:'Explicitly include the zero boundary',status:'open',at:new Date().toISOString()};
  ledger.returns.push(item);ledger.reworkCount=1;fs.writeFileSync(path.join(d,'quality.json'),JSON.stringify(ledger));
  function record(spec,kind){const name=spec.id+'.json';fs.writeFileSync(path.join(d,spec.reportFile),'Synthetic legacy migration evidence '+spec.id);fs.writeFileSync(path.join(d,name),JSON.stringify(spec));return review[kind](d,{'--spec':name});}
  record({id:'REVIEW-009',role:'qa',agentId:'fixture-qa-0',contextId:'fixture-context-qa-0',verdict:'revise',reportFile:'legacy-finding.md',summary:'Synthetic adoption of actual legacy record shape',basis:['Legacy return identifies the untestable boundary'],findings:[{id:'ISSUE-001',sourceReturnId:item.id,severity:'major',owner:item.owner,ref:item.ref,evidence:item.evidence,requestedChange:item.fix}]},'recordReview');
  const recheck={id:'RECHECK-001',issueId:'ISSUE-001',agentId:'fixture-qa-0',contextId:'fixture-context-qa-0',verdict:'resolved',reportFile:'legacy-recheck.md',summary:'Synthetic original reviewer confirms explicit zero case',basis:['Changed candidate includes zero result'],rationale:'Acceptance now explicitly states 0+0=0'};
  assert.throws(()=>record({...recheck,agentId:'fixture-product-0',contextId:'fixture-context-product-0'},'recheck'),/original/i);
  assert.throws(()=>record(recheck,'recheck'),/actual changes/i);
  fs.appendFileSync(path.join(d,'proposal.md'),'\nZero boundary: 0+0 must equal 0.\n');
  record(recheck,'recheck');seedReviews(d,{requirements:false});
  assert.equal(review.check(d,{}).passed,true);assert.equal(q.check(d,{'--stage':'plan'}).passed,false);
  assert.throws(()=>q.resolveReturn(d,{'--id':'RETURN-001','--plan-issue':'ISSUE-404','--summary':'Wrong mapping'}),/Unknown/);
  q.resolveReturn(d,{'--id':'RETURN-001','--plan-issue':'ISSUE-001','--summary':'Adopted issue revised and independently rechecked'});
  assert.equal(q.check(d,{'--stage':'plan'}).passed,true);
  state.submitPlan(d,{'--plan':'proposal.md'});state.approvePlan(d,{'--by':'user','--message':'Approved'});
  runCheck(d,p);assert.equal(q.check(d,{'--stage':'qa'}).passed,true);
  fs.appendFileSync(path.join(d,'legacy-recheck.md'),'changed');assert.equal(q.check(d,{'--stage':'qa'}).passed,false);
});
test('new approved build returns cannot use the legacy preapproval resolution route',()=>{
  const {d}=fixture();q.recordReturn(d,{'--code':'SOURCE_DEFECT','--ref':'AC-001','--evidence':'Actual build failure','--fix':'Repair source and rerun tests'});
  assert.equal(q.readLedger(d).returns[0].approvalWasCurrent,true);
  fs.appendFileSync(path.join(d,'proposal.md'),'\nChanged scope.');
  assert.throws(()=>q.resolveReturn(d,{'--id':'RETURN-001','--plan-issue':'ISSUE-001','--summary':'Try to bypass build checks'}),/may not replace QA evidence/);
});
test('missing, duplicate, invalid and dangling IDs cannot pass or overwrite records',()=>{
  const {d,p}=fixture(); 
  assert.throws(()=>requirement(d),/Duplicate/);
  assert.throws(()=>q.setRequirement(d,{'--id':'BAD-001','--summary':'x'}),/Requirement/);
  assert.equal(q.check(d,{'--stage':'qa'}).passed,false);
  runCheck(d,p); assert.throws(()=>runCheck(d,p),/Duplicate/);
  q.reviseRequirement(d,{'--id':'AC-001','--reason':'Test invalid reference','--checks':'CHECK-404'});
  assert.equal(q.check(d,{'--stage':'qa'}).passed,false);
});
test('source, test, command spec, output evidence and acceptance modifications make prior results stale',()=>{
  for(const file of ['source','test','spec','evidence','acceptance']) {
    const {d,p}=fixture();  runCheck(d,p); delivery(d);
    const ledger=q.readLedger(d);
    const target=file==='source'?path.join(p,'src/add.cjs'):file==='test'?path.join(p,'test.cjs'):file==='spec'?path.join(d,'check.json'):file==='evidence'?path.join(d,ledger.checks[0].evidence):path.join(d,'acceptance.md');
    fs.appendFileSync(target,'\nchanged\n');
    const result=q.check(d,{'--stage':'delivery'}); assert.equal(result.passed,false,file);
    assert.throws(()=>state.updateTask(d,{'--status':'completed'}),/Quality/);
  }
});
test('empty mapped files fail and source/plan changes cannot reuse old passing check',()=>{
  const {d,p}=fixture();  runCheck(d,p); delivery(d);
  fs.writeFileSync(path.join(p,'src/add.cjs'),'');
  assert.equal(q.check(d,{'--stage':'delivery'}).passed,false);
  fs.writeFileSync(path.join(p,'src/add.cjs'),'module.exports=(a,b)=>a+b;\n');
  fs.appendFileSync(path.join(d,'proposal.md'),'\nAdded new scope.');
  assert.equal(q.check(d,{'--stage':'delivery'}).passed,false);
});
test('show and check are read only including ledger timestamps',()=>{
  const {d,p}=fixture();  runCheck(d,p); delivery(d);
  const before=raw(d), modified=fs.statSync(path.join(d,'quality.json')).mtimeMs;
  assert.equal(q.check(d,{'--stage':'delivery'}).passed,true);
  const shown=cp.spawnSync(process.execPath,[path.join(RUNTIME_SCRIPTS,'opc-quality.cjs'),'show',d],{encoding:'utf8'});
  assert.equal(shown.status,0,shown.stderr);
  assert.equal(raw(d),before); assert.equal(fs.statSync(path.join(d,'quality.json')).mtimeMs,modified);
});
test('return requires concrete triple and rejects unknown ownership/refs',()=>{
  const {d}=fixture();  const before=raw(d);
  assert.throws(()=>q.recordReturn(d,{'--code':'SOURCE_DEFECT','--ref':'AC-001','--fix':'fix'}),/requires/);
  assert.throws(()=>q.recordReturn(d,{'--code':'UNKNOWN','--ref':'AC-001','--evidence':'proof','--fix':'fix'}),/code/);
  assert.throws(()=>q.recordReturn(d,{'--code':'SOURCE_DEFECT','--stage':'qa','--ref':'AC-001','--evidence':'proof','--fix':'fix'}),/match/);
  assert.throws(()=>q.recordReturn(d,{'--code':'SOURCE_DEFECT','--ref':'AC-404','--evidence':'proof','--fix':'fix'}),/current AC/);
  assert.equal(raw(d),before);
});
test('second return to same owner exceeds two total attempts and blocks automatic rework',()=>{
  const {d}=fixture(); 
  const options={'--code':'SOURCE_DEFECT','--ref':'AC-001','--evidence':'Mismatch in CHECK-001','--fix':'Repair function'};
  q.recordReturn(d,options); const result=q.recordReturn(d,options);
  assert.equal(result.status,'blocked-review'); assert.ok(fs.readFileSync(path.join(d,'ESCALATION.md'),'utf8').includes('返工预算'));
  const before=raw(d); assert.throws(()=>q.recordReturn(d,options),/blocked-review/); assert.equal(raw(d),before);
  assert.equal(q.check(d,{'--stage':'delivery'}).passed,false);
  assert.equal(state.updateTask(d,{'--status':'blocked'}).status,'blocked');
  assert.equal(state.updateTask(d,{'--status':'cancelled'}).status,'cancelled');
});
test('fourth return across owners exceeds global rework budget',()=>{
  const {d}=fixture(); 
  for(const code of ['INFEASIBLE','CONTRACT_CONFLICT','SOURCE_DEFECT','TEST_DEFECT'])q.recordReturn(d,{'--code':code,'--ref':'AC-001','--evidence':'Specific finding for '+code,'--fix':'Revise owned artifact'});
  assert.equal(q.readLedger(d).status,'blocked-review'); assert.equal(q.readLedger(d).reworkCount,4);
});
test('evidence/spec paths and junctions cannot escape task/project boundaries',context=>{
  const {d,p}=fixture();  fs.writeFileSync(path.join(p,'external.json'),'{}');
  assert.throws(()=>q.recordCheck(d,{'--id':'CHECK-001','--stage':'qa','--spec':path.join(p,'external.json')}),/escapes/);
  const outside=path.join(root,'outside'); fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside,'proof.txt'),'Outside');
  try{fs.symlinkSync(outside,path.join(d,'alias'),process.platform==='win32'?'junction':'dir');}
  catch(e){if(['EPERM','EACCES','ENOSYS'].includes(e.code)){context.skip('Directory links unavailable');return;}throw e;}
  assert.throws(()=>q.recordObservation(d,{'--id':'CHECK-001','--evidence':'alias/proof.txt','--summary':'test'}),/symbolic|link/);
});
test('observations are explicitly labelled and release tier needs current evidence',()=>{
  const {d,p}=fixture(); 
  fs.writeFileSync(path.join(d,'browser-proof.txt'),'Observed local result 5; no external service.');
  q.recordObservation(d,{'--id':'CHECK-001','--stage':'qa','--evidence':'browser-proof.txt','--summary':'Observed AC-001','--inputs':'test.cjs'});
  assert.equal(q.readLedger(d).checks[0].kind,'observation'); assert.equal(q.check(d,{'--stage':'qa'}).passed,true);
  fs.writeFileSync(path.join(d,'acceptance.md'),'Accepted observed result.');
  assert.throws(()=>q.recordDelivery(d,{'--tier':'已发布','--entry':'somewhere','--reviewer':'director','--evidence':'acceptance.md'}),/path/);
});
test('legacy tasks without qualityRequired remain compatible, no invented quality approval',()=>{
  const {d}=fixture(); const file=path.join(d,'task.json'),task=state.readTask(d).task; delete task.qualityRequired; fs.writeFileSync(file,JSON.stringify(task));
  assert.equal(state.updateTask(d,{'--status':'completed'}).status,'completed');
  assert.equal(state.readTask(d).task.qualityRequired,undefined);
});
test('plan/review tasks do not acquire build completion gates',()=>{
  for(const mode of ['plan','review']){const{d}=fixture({mode});assert.equal(state.readTask(d).task.qualityRequired,false);assert.equal(state.updateTask(d,{'--status':'completed'}).status,'completed');}
});
test('quality writer lock prevents concurrent ledger mutation',()=>{
  const{d}=fixture(); const lock=path.join(d,'.opc-quality.lock');fs.writeFileSync(lock,'owner');
  const before=raw(d);assert.throws(()=>requirement(d),/lock/);assert.equal(raw(d),before);fs.unlinkSync(lock);
});
test('legacy missing mode is treated as build and cannot collect evidence without approval',()=>{
  const {d,p}=fixture({approved:false});
  const file=path.join(d,'task.json'),task=state.readTask(d).task;
  task.schemaVersion=1;delete task.mode;delete task.approval;delete task.qualityRequired;
  fs.writeFileSync(file,JSON.stringify(task));
  assert.throws(()=>runCheck(d,p),/approved proposal/);
  assert.equal(q.check(d,{'--stage':'delivery'}).passed,false);
});
test('existing escalation card is preserved while budget stop is still recorded',()=>{
  const {d}=fixture();fs.writeFileSync(path.join(d,'ESCALATION.md'),'Original human decision card');
  const options={'--code':'SOURCE_DEFECT','--ref':'AC-001','--evidence':'CHECK-001 mismatch','--fix':'Repair root cause'};
  q.recordReturn(d,options);q.recordReturn(d,options);
  const ledger=q.readLedger(d);assert.equal(ledger.status,'blocked-review');
  assert.notEqual(ledger.escalationFile,'ESCALATION.md');
  assert.equal(fs.readFileSync(path.join(d,'ESCALATION.md'),'utf8'),'Original human decision card');
  assert.ok(fs.existsSync(path.join(d,ledger.escalationFile)));
});
test('CLI failed gate returns nonzero without changing ledger',()=>{
  const {d}=fixture();const before=raw(d);
  const result=cp.spawnSync(process.execPath,[path.join(RUNTIME_SCRIPTS,'opc-quality.cjs'),'check',d,'--stage','delivery'],{encoding:'utf8'});
  assert.equal(result.status,1,result.stderr);assert.equal(JSON.parse(result.stdout).passed,false);assert.equal(raw(d),before);
});
test('real state CLI can initialize and complete through quality module without circular export failure',()=>{
  const{d,p}=fixture();runCheck(d,p);delivery(d);
  const result=cp.spawnSync(process.execPath,[path.join(RUNTIME_SCRIPTS,'opc-state.cjs'),'update',d,'--phase','delivery','--status','completed'],{encoding:'utf8'});
  assert.equal(result.status,0,result.stderr);assert.equal(JSON.parse(result.stdout).status,'completed');
  const initialized=cp.spawnSync(process.execPath,[path.join(RUNTIME_SCRIPTS,'opc-state.cjs'),'init',p,'--id','cli-init-build','--title','CLI','--goal','check initialization'],{encoding:'utf8'});
  assert.equal(initialized.status,0,initialized.stderr);assert.equal(JSON.parse(initialized.stdout).qualityRequired,true);
});

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate, message, timeoutMs = 25000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) { if (predicate()) return; await delay(25); }
  throw new Error('Timed out waiting for ' + message);
}
function waitingSpec(p, d, suffix) {
  const runner = path.join(p, 'wait-command.cjs');
  if (!fs.existsSync(runner)) fs.writeFileSync(runner, "const fs=require('node:fs');fs.writeFileSync(process.argv[2],String(process.pid));const timer=setInterval(()=>{if(fs.existsSync(process.argv[3]))clearInterval(timer)},20);setTimeout(()=>{process.exitCode=2;clearInterval(timer)},20000).unref();\n");
  const marker = path.join(d, 'started-' + suffix + '.txt'), gate = path.join(d, 'continue-' + suffix + '.txt'), spec = 'wait-' + suffix + '.json';
  fs.writeFileSync(path.join(d, spec), JSON.stringify({ command: [process.execPath, runner, marker, gate], inputs: ['wait-command.cjs'], timeoutMs: 25000 }));
  return { marker, gate, spec };
}
function spawnCheck(t, d, id, spec) {
  const child = cp.spawn(process.execPath, [path.join(RUNTIME_SCRIPTS, 'opc-quality.cjs'), 'record-check', d, '--id', id, '--stage', 'qa', '--spec', spec], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = ''; child.stdout.on('data', data => { stdout += data; }); child.stderr.on('data', data => { stderr += data; });
  const result = new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', (status, signal) => resolve({ status, signal, stdout, stderr })); });
  t.after(async () => { if (child.exitCode === null && child.signalCode === null) { child.kill(); await result; } });
  return { child, result };
}
test('independent checks execute concurrently, merge results, and reject command/observation ID collisions', async t => {
  const { p, d } = fixture(), a = waitingSpec(p, d, 'A'), b = waitingSpec(p, d, 'B');
  const first = spawnCheck(t, d, 'CHECK-001', a.spec);
  await until(() => fs.existsSync(a.marker), 'first external command');
  assert.ok(!fs.existsSync(path.join(d, '.opc-quality.lock')), 'External execution must not retain the quality ledger lock');
  const second = spawnCheck(t, d, 'CHECK-002', b.spec);
  await until(() => fs.existsSync(b.marker), 'second independent external command');
  assert.throws(() => q.recordCheck(d, { '--id': 'CHECK-001', '--stage': 'qa', '--spec': a.spec }), /Duplicate check id/);
  fs.writeFileSync(path.join(d, 'observation.txt'), 'Concurrent observation evidence');
  assert.throws(() => q.recordObservation(d, { '--id': 'CHECK-001', '--evidence': 'observation.txt', '--summary': 'ID already reserved', '--inputs': 'test.cjs' }), /Duplicate check id/);
  q.recordObservation(d, { '--id': 'CHECK-003', '--evidence': 'observation.txt', '--summary': 'Independent concurrent observation', '--inputs': 'test.cjs' });
  fs.writeFileSync(a.gate, 'continue'); fs.writeFileSync(b.gate, 'continue');
  const outcomes = await Promise.all([first.result, second.result]);
  outcomes.forEach(outcome => assert.equal(outcome.status, 0, outcome.stderr));
  assert.deepEqual(q.readLedger(d).checks.map(check => check.id).sort(), ['CHECK-001', 'CHECK-002', 'CHECK-003']);
  assert.equal(q.check(d, { '--stage': 'qa' }).passed, true);
});
test('running check rejects changed source, spec, approval or ledger basis and leaves no accepted evidence', async t => {
  for (const change of ['source', 'spec', 'approval', 'requirements', 'return']) {
    const { p, d } = fixture(), run = waitingSpec(p, d, change), check = spawnCheck(t, d, 'CHECK-001', run.spec);
    await until(() => fs.existsSync(run.marker), 'external command before ' + change);
    if (change === 'source') fs.appendFileSync(path.join(p, 'src/add.cjs'), '\n// Changed while running\n');
    if (change === 'spec') fs.appendFileSync(path.join(d, run.spec), '\n ');
    if (change === 'approval') fs.appendFileSync(path.join(d, 'proposal.md'), '\nScope changed while running.');
    if (change === 'requirements') q.reviseRequirement(d, { '--id': 'AC-001', '--reason': 'Concurrent mapping correction', '--checks': 'CHECK-002' });
    if (change === 'return') q.recordReturn(d, { '--code': 'SOURCE_DEFECT', '--ref': 'AC-001', '--evidence': 'Concurrent root-cause evidence', '--fix': 'Repair before accepting the running check' });
    fs.writeFileSync(run.gate, 'continue');
    const outcome = await check.result; assert.equal(outcome.status, 1, outcome.stdout); assert.match(outcome.stderr, /changed|approved proposal/i);
    assert.equal(q.readLedger(d).checks.length, 0, change);
    assert.ok(!fs.existsSync(path.join(d, 'evidence', 'CHECK-001.json')), change);
    assert.ok(!fs.existsSync(path.join(d, '.opc-quality-check-CHECK-001.lock')), change);
  }
});
test('interrupted caller retains the per-ID reservation while its command is alive, then explicit recovery is audited', async t => {
  const locks = require(RUNTIME_SCRIPTS + '/opc-lock.cjs'), { p, d } = fixture(), run = waitingSpec(p, d, 'crash'), check = spawnCheck(t, d, 'CHECK-001', run.spec);
  await until(() => fs.existsSync(run.marker), 'external command before caller crash');
  const name = '.opc-quality-check-CHECK-001.lock', owner = locks.doctor(d, name).owner;
  await until(() => { try { return JSON.parse(fs.readFileSync(path.join(d, owner.details.executionFile), 'utf8')).phase === 'running'; } catch (_) { return false; } }, 'command identity publication before crash');
  check.child.kill(); await check.result;
  assert.equal(q.readLedger(d).checks.length, 0);
  const afterCrash = locks.doctor(d, name);
  // Some Windows job hosts terminate the entire spawned command tree. Recovery
  // is safe immediately only if every tracked process has actually exited.
  if (afterCrash.status !== 'stale') assert.throws(() => locks.recover(d, name, { ...owner, reason: 'Must refuse while supervised command is alive or unverifiable' }), /Refusing recovery/);
  else t.diagnostic('Host terminated the supervised process tree with its caller; no live dependent remained');
  fs.writeFileSync(run.gate, 'continue');
  await until(() => locks.doctor(d, name).status === 'stale', 'supervised command exit', 25000);
  const recovered = locks.recover(d, name, { ...owner, reason: 'Interrupted caller and supervised command both exited' });
  assert.equal(JSON.parse(fs.readFileSync(recovered.audit, 'utf8')).status, 'recovered');
  assert.equal(q.recordCheck(d, { '--id': 'CHECK-001', '--stage': 'qa', '--spec': run.spec }).check.exitCode, 0);
});
test('final commit rechecks sources and removes newly written evidence if an input changes during publication', () => {
  const { p, d } = fixture(), original = fs.writeFileSync; let changed = false;
  fs.writeFileSync = function (file, ...args) {
    const result = original.call(this, file, ...args);
    if (!changed && typeof file === 'string' && /^\.quality-.*\.tmp$/.test(path.basename(file))) { changed = true; fs.appendFileSync(path.join(p, 'src/add.cjs'), '\n// publication race fixture\n'); }
    return result;
  };
  try { assert.throws(() => runCheck(d, p), /inputs changed/); } finally { fs.writeFileSync = original; }
  assert.equal(changed, true); assert.equal(q.readLedger(d).checks.length, 0);
  assert.ok(!fs.existsSync(path.join(d, 'evidence', 'CHECK-001.json')));
});

function treeSnapshot(directory) {
  const out = [];
  function visit(base) {
    for (const name of fs.readdirSync(base).sort()) {
      const file = path.join(base, name), info = fs.lstatSync(file);
      if (info.isDirectory()) visit(file);
      else out.push({ file: path.relative(directory, file), bytes: fs.readFileSync(file).toString('base64'), mtimeMs: info.mtimeMs });
    }
  }
  visit(directory); return out;
}

test('inspect-check previews current approval, argv, cwd and covered inputs without executing, locking or writing', () => {
  for (const approved of [false, true]) {
    const { p, d } = fixture({ approved });
    fs.writeFileSync(path.join(p, 'preview-command.cjs'), "require('node:fs').writeFileSync('preview-was-executed.txt','unexpected');\n");
    fs.writeFileSync(path.join(d, 'preview.json'), JSON.stringify({ command: [process.execPath, 'preview-command.cjs'], inputs: ['preview-command.cjs'], timeoutMs: 4321 }));
    const options = { '--id': 'CHECK-001', '--stage': 'qa', '--spec': 'preview.json' }, before = treeSnapshot(p);
    const locks = require(RUNTIME_SCRIPTS + '/opc-lock.cjs'), originalLock = locks.acquire, originalSpawn = cp.spawnSync, originalWrite = fs.writeFileSync;
    let result;
    locks.acquire = () => { throw new Error('Preview must not acquire a lock'); };
    cp.spawnSync = () => { throw new Error('Preview must not launch a process'); };
    fs.writeFileSync = () => { throw new Error('Preview must not write'); };
    try { result = q.inspectCheck(d, options); } finally { locks.acquire = originalLock; cp.spawnSync = originalSpawn; fs.writeFileSync = originalWrite; }
    assert.equal(result.readOnly, true); assert.equal(result.executed, false); assert.equal(result.canExecute, approved);
    assert.equal(result.timeoutMs, 4321); assert.equal(result.cwd, p);
    assert.deepEqual(result.inputs.map(item => item.file), ['preview-command.cjs', 'src/add.cjs']);
    if (!approved) assert.ok(result.blockers.some(item => item.code === 'APPROVAL_REQUIRED'));
    assert.deepEqual(treeSnapshot(p), before);
    const cli = cp.spawnSync(process.execPath, [path.join(RUNTIME_SCRIPTS, 'opc-quality.cjs'), 'inspect-check', d, '--id', 'CHECK-001', '--stage', 'qa', '--spec', 'preview.json'], { encoding: 'utf8' });
    assert.equal(cli.status, 0, cli.stderr); assert.equal(JSON.parse(cli.stdout).executed, false);
    assert.deepEqual(treeSnapshot(p), before);
  }
});

test('credential-bearing argv is masked in previews and rejected before reservation or execution', () => {
  const { p, d } = fixture();
  fs.writeFileSync(path.join(d, 'credentials.json'), JSON.stringify({ command: [process.execPath, 'test.cjs', '--token', 'synthetic-argv-secret'], inputs: ['test.cjs'] }));
  const options = { '--id': 'CHECK-001', '--stage': 'qa', '--spec': 'credentials.json' }, before = treeSnapshot(p);
  const preview = q.inspectCheck(d, options);
  assert.equal(preview.canExecute, false); assert.ok(preview.blockers.some(item => item.code === 'CREDENTIALS_IN_ARGV'));
  assert.equal(JSON.stringify(preview).includes('synthetic-argv-secret'), false);
  assert.throws(() => q.recordCheck(d, options), /recognizable credentials/);
  assert.deepEqual(treeSnapshot(p), before);
});

test('command evidence redacts stdout and stderr, preserves raw stream hashes and still validates freshness', () => {
  const { p, d } = fixture(), crypto = require('node:crypto');
  const stdout = 'Authorization: Bearer synthetic-output-token\n{"password":"synthetic spaced password"}\ntoken=' + 'S'.repeat(15000) + '\npassed\n';
  const stderr = 'https://synthetic-user:synthetic-password@example.invalid/?api_key=synthetic-query-secret\n';
  fs.writeFileSync(path.join(p, 'secret-output.cjs'), 'process.stdout.write(' + JSON.stringify(stdout) + ');process.stderr.write(' + JSON.stringify(stderr) + ');\n');
  fs.writeFileSync(path.join(d, 'redaction.json'), JSON.stringify({ command: [process.execPath, 'secret-output.cjs'], inputs: ['secret-output.cjs'] }));
  assert.equal(q.recordCheck(d, { '--id': 'CHECK-001', '--stage': 'qa', '--spec': 'redaction.json' }).check.exitCode, 0);
  const check = q.readLedger(d).checks[0], evidence = fs.readFileSync(path.join(d, check.evidence), 'utf8');
  for (const secret of ['synthetic-output-token', 'synthetic spaced password', 'synthetic-password', 'synthetic-query-secret', 'S'.repeat(20)]) {
    assert.equal(evidence.includes(secret), false); assert.equal(raw(d).includes(secret), false);
  }
  assert.equal(check.redaction.applied, true);
  assert.equal(check.outputHashes.stdout, crypto.createHash('sha256').update(stdout).digest('hex'));
  assert.equal(check.outputHashes.stderr, crypto.createHash('sha256').update(stderr).digest('hex'));
  assert.equal(check.outputHashes.scope, 'observed-command-stream');
  assert.equal(q.check(d, { '--stage': 'qa' }).passed, true);
  fs.appendFileSync(path.join(p, 'secret-output.cjs'), '// changed\n');
  assert.equal(q.check(d, { '--stage': 'qa' }).passed, false);
});

test('one read-only check deduplicates shared CHECK validation and hashes while rechecking the final snapshot', () => {
  const { p, d } = fixture();
  for (let i = 2; i <= 20; i++) q.setRequirement(d, { '--id': 'AC-' + String(i).padStart(3, '0'), '--summary': 'Shared assertion ' + i, '--architecture': 'ARCH-001', '--files': 'src/add.cjs', '--checks': 'CHECK-001' });
  seedReviews(d, { requirements: false }); state.submitPlan(d, { '--plan': 'proposal.md' }); state.approvePlan(d, { '--by': 'user', '--message': 'Approved' });
  runCheck(d, p);
  const source = path.join(p, 'src/add.cjs'), original = fs.readFileSync; let reads = 0, result;
  fs.readFileSync = function (file, ...args) { if (typeof file === 'string' && path.resolve(file) === source) reads++; return original.call(this, file, ...args); };
  try { result = q.check(d, { '--stage': 'qa' }); } finally { fs.readFileSync = original; }
  assert.equal(result.passed, true, result.errors.join('; '));
  assert.equal(result.validationStats.uniqueChecks, 1); assert.equal(result.validationStats.approvalChecks, 2);
  assert.ok(result.validationStats.digestCacheHits >= 19); assert.equal(reads, 2, 'One source hash and one uncached boundary verification, independent of AC count');
  assert.equal(q.check(d, { '--stage': 'qa' }).passed, true, 'Cache must not escape its invocation');
});

test('invocation-local caches still reject source, proposal and review changes made during validation', () => {
  for (const target of ['source', 'proposal', 'review']) {
    const { p, d } = fixture(); runCheck(d, p);
    const source = path.join(p, 'src/add.cjs'), original = fs.readFileSync; let changed = false, result;
    fs.readFileSync = function (file, ...args) {
      const value = original.call(this, file, ...args);
      if (!changed && typeof file === 'string' && path.resolve(file) === source) {
        changed = true;
        const destination = target === 'source' ? source : path.join(d, target === 'proposal' ? 'proposal.md' : 'fixture-review-001.md');
        fs.appendFileSync(destination, '\nConcurrent ' + target + ' change\n');
      }
      return value;
    };
    try { result = q.check(d, { '--stage': 'qa' }); } finally { fs.readFileSync = original; }
    assert.equal(changed, true); assert.equal(result.passed, false, target);
    assert.ok(result.details.some(item => item.code === 'CONCURRENT_CHANGE' || item.code === 'APPROVAL_STALE'), target);
  }
});

