'use strict';
// These contract/fault-injection tests use a synthetic host, never the native client.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process');
const scriptsPath=path.resolve(__dirname,'../../plugins/opc-team/skills/opc-team/scripts');
const state=require(path.join(scriptsPath,'opc-state.cjs')),control=require(path.join(scriptsPath,'opc-relay-control.cjs')),{createRuntime,FILE}=require(path.join(scriptsPath,'opc-relay-runtime.cjs'));
const temporary=fs.realpathSync(os.tmpdir());
const root=fs.mkdtempSync(path.join(temporary,'opc-relay-runtime-'));let sequence=0;
test.after(()=>{assert.equal(path.dirname(root),temporary);assert.ok(path.basename(root).startsWith('opc-relay-runtime-'));fs.rmSync(root,{recursive:true,force:true});});
function fixture(){const project=path.join(root,'project-'+(++sequence));fs.mkdirSync(project);const d=state.initTask(project,{'--id':'relay-runtime','--title':'Synthetic runtime contract','--goal':'Verify all public events in a controlled synthetic host','--mode':'review'}).taskDir;control.init(d,{mode:'strict'});return d;}
function runtimeLedger(d){return JSON.parse(fs.readFileSync(path.join(d,FILE),'utf8'));}
function snapshot(d){return Object.fromEntries(fs.readdirSync(d).filter(f=>fs.statSync(path.join(d,f)).isFile()).sort().map(f=>[f,{bytes:fs.readFileSync(path.join(d,f)).toString('base64'),mtime:fs.statSync(path.join(d,f)).mtimeMs}]));}
class SyntheticHost {
  constructor(d){this.id='synthetic-contract-host';this.mainThreadId='synthetic-main-thread';this.directory=d;this.jobs=new Map();this.assignmentJobs=new Map();this.messages=new Map();this.records=[];this.sequence=0;this.dispatchCalls=0;this.appendCalls=0;this.available=true;this.authoritativeAbsence=true;this.nextDispatchFailure=null;this.nextAppendFailure=null;this.closeAllowed=true;}
  async probe(){return {available:this.available,mainThreadId:this.mainThreadId};}
  async dispatch(request){
    this.dispatchCalls++;assert.ok(control.inspect(this.directory).assignments.some(a=>a.assignmentId===request.assignmentId),'dispatch obligation must be persisted first');
    if(this.nextDispatchFailure==='before'){this.nextDispatchFailure=null;throw new Error('dispatch disconnected before confirmation');}
    let result=this.jobs.get(request.idempotencyKey);
    if(!result){const names=['沈岚','顾行','林川','周予安','方知林','陈宁'];result={agentId:'synthetic-agent-'+request.assignmentId,name:names[this.jobs.size%names.length],dispatchId:'synthetic-dispatch-'+request.assignmentId};this.jobs.set(request.idempotencyKey,result);this.assignmentJobs.set(request.assignmentId,{...result,phase:request.phase});}
    if(this.nextDispatchFailure==='after'){this.nextDispatchFailure=null;throw new Error('dispatch disconnected after host accepted');}return result;
  }
  async findDispatch(request){const result=this.jobs.get(request.idempotencyKey);return result?{found:true,result}:{found:false,authoritative:this.authoritativeAbsence};}
  emit(assignmentId,text,sourceEventId,publicValue=true){const job=this.assignmentJobs.get(assignmentId);assert.ok(job);this.records.push({seq:++this.sequence,type:'event',phase:job.phase,value:{assignmentId,agentId:job.agentId,phase:job.phase,sourceEventId,public:publicValue,text}});}
  complete(assignmentId,outcome='completed',reason){const job=this.assignmentJobs.get(assignmentId);assert.ok(job);this.records.push({seq:++this.sequence,type:'completion',phase:job.phase,value:{assignmentId,agentId:job.agentId,outcome,...(reason?{reason}:{})}});}
  async collect(request){const items=this.records.filter(x=>x.seq>Number(request.cursor||0)&&(!request.phase||x.phase===request.phase));return {cursor:String(this.sequence),events:items.filter(x=>x.type==='event').map(x=>x.value),completions:items.filter(x=>x.type==='completion').map(x=>x.value)};}
  async closePhase(request){if(this.beforeClose){const fn=this.beforeClose;this.beforeClose=null;await fn(request);}return {...await this.collect(request),closed:this.closeAllowed};}
  async appendMessage(request){
    this.appendCalls++;if(this.nextAppendFailure==='before'){this.nextAppendFailure=null;throw new Error('send disconnected before confirmation');}
    let message=[...this.messages.values()].find(x=>x.idempotencyKey===request.idempotencyKey);
    if(!message){message={messageId:'synthetic-message-'+(this.messages.size+1),threadId:request.threadId,author:'assistant',text:request.text,idempotencyKey:request.idempotencyKey};this.messages.set(message.messageId,message);}
    if(this.nextAppendFailure==='after'){this.nextAppendFailure=null;throw new Error('send disconnected after host appended');}return {messageId:message.messageId,threadId:message.threadId};
  }
  async findMessage(request){const message=[...this.messages.values()].find(x=>x.idempotencyKey===request.idempotencyKey&&x.threadId===request.threadId);return message?{found:true,reference:{messageId:message.messageId,threadId:message.threadId}}:{found:false,authoritative:this.authoritativeAbsence};}
  async readMessage(reference){const message=this.messages.get(reference.messageId);if(!message)throw new Error('message unavailable');return {...message};}
}
const spec=(id='work-1',phase='qa',role='qa')=>({assignmentId:id,phase,role,instructions:'Synthetic contract task, no native client work'});
async function ready(d,host,runtime,id='work-1',phase='qa',role='qa'){await runtime.dispatch(d,spec(id,phase,role));host.emit(id,'我已完成本轮复验，公开结论与待验证范围均已列出。','public-'+id);host.complete(id);return runtime.collect(d,{phase});}
test('unsupported or unavailable hosts cannot create runtime history or enable strict CLI delivery',async()=>{
  assert.throws(()=>createRuntime(),/trusted host adapter/);assert.throws(()=>createRuntime({id:'incomplete',probe(){}}),/lacks dispatch/);
  const d=fixture(),host=new SyntheticHost(d),before=snapshot(d);host.available=false;await assert.rejects(createRuntime(host).dispatch(d,spec()),/unavailable/);assert.deepEqual(snapshot(d),before);
  const result=cp.spawnSync(process.execPath,[path.join(scriptsPath,'opc-relay-runtime.cjs'),'strict','--capabilities','true'],{encoding:'utf8',windowsHide:true});assert.equal(result.status,1);assert.match(result.stderr,/trusted live host adapter/);assert.ok(!fs.existsSync(path.join(d,FILE)));
});
test('dispatch, public ingestion, exact message verification, phase barrier and live gate form one controlled path',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);
  assert.equal((await runtime.check(d)).passed,false);const closed=await runtime.closePhase(d,{phase:'qa'});assert.equal(closed.passed,true,JSON.stringify(closed));
  const messages=[...host.messages.values()];assert.equal(messages.length,1);assert.match(messages[0].text,/^主持人转播｜沈岚·/);assert.ok(messages[0].text.includes('我已完成本轮复验'));
  assert.equal((await runtime.check(d)).passed,true);assert.equal(await runtime.withGate(d,{},()=> 'controlled-operation-ran'),'controlled-operation-ran');
  assert.equal(runtimeLedger(d).sends[0].status,'verified');assert.equal(closed.nativeCodexIntegration,false);assert.equal(closed.clientRendered,false);assert.equal(closed.userRead,false);
  state.configureRelay(d,{'--mode':'strict'});assert.throws(()=>state.updateTask(d,{'--status':'completed'}),/Relay presentation gate/);
  await assert.rejects(control.connectRuntime(host).withGate(d,{},()=>state.updateTask(d,{'--status':'completed'})),/authoriz|controlled|commit|runtime/i);
  await runtime.withGate(d,{},()=>state.updateTask(d,{'--status':'completed'}));assert.equal(state.readTask(d).task.status,'completed');
});
test('a completed member without explicit public text blocks the phase and private text is never persisted',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await runtime.dispatch(d,spec());host.emit('work-1','PRIVATE-SUPPORT-CONTENT','private-1',false);host.complete('work-1');await runtime.collect(d,{phase:'qa'});
  assert.equal(control.inspect(d).events.length,0);assert.ok(!fs.readFileSync(path.join(d,FILE),'utf8').includes('PRIVATE-SUPPORT-CONTENT'));await assert.rejects(runtime.closePhase(d,{phase:'qa'}),/incomplete/);assert.equal(host.messages.size,0);
});
test('each subsequent public response is a separate obligation and invalidates an earlier phase seal',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);await runtime.closePhase(d,{phase:'qa'});
  host.emit('work-1','这是后续复验原文，前一次转播不能抵扣。','public-second');await runtime.collect(d,{phase:'qa'});assert.equal((await runtime.check(d)).passed,false);await runtime.closePhase(d,{phase:'qa'});
  assert.equal(host.messages.size,2);assert.equal(control.inspect(d).events.length,2);assert.equal((await runtime.check(d)).passed,true);
});
test('dispatch acknowledgement loss recovers the original actual agent without spawning a replacement',async()=>{
  const d=fixture(),host=new SyntheticHost(d);host.nextDispatchFailure='after';await assert.rejects(createRuntime(host).dispatch(d,spec()),/after host accepted/);assert.equal(runtimeLedger(d).dispatches[0].status,'unknown');
  const resumed=createRuntime(host);await resumed.dispatch(d,spec());assert.equal(host.dispatchCalls,1);assert.equal(host.jobs.size,1);assert.equal(control.inspect(d).assignments[0].agentId,'synthetic-agent-work-1');
});
test('ambiguous dispatch with no authoritative lookup remains unknown and cannot be retried blindly',async()=>{
  const d=fixture(),host=new SyntheticHost(d);host.nextDispatchFailure='before';host.authoritativeAbsence=false;const runtime=createRuntime(host);await assert.rejects(runtime.dispatch(d,spec()),/disconnected/);await assert.rejects(runtime.dispatch(d,spec()),/outcome remains unknown/);assert.equal(host.dispatchCalls,1);assert.equal((await runtime.check(d)).passed,false);
});
test('message acknowledgement loss resumes by idempotency lookup and does not duplicate the public message',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);host.nextAppendFailure='after';await assert.rejects(runtime.drain(d,{phase:'qa'}),/after host appended/);assert.equal(host.messages.size,1);assert.equal(runtimeLedger(d).sends[0].status,'unknown');
  const resumed=createRuntime(host);await resumed.drain(d,{phase:'qa'});assert.equal(host.appendCalls,1);assert.equal(host.messages.size,1);await resumed.closePhase(d,{phase:'qa'});assert.equal((await resumed.check(d)).passed,true);
});
test('a nonauthoritative missing message is not treated as permission to resend',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);host.nextAppendFailure='before';host.authoritativeAbsence=false;await assert.rejects(runtime.drain(d),/disconnected/);await assert.rejects(runtime.drain(d),/outcome remains unknown/);assert.equal(host.appendCalls,1);assert.equal((await runtime.check(d)).passed,false);
});
test('verified messages must still match the actual assistant, main thread and public rendering',async()=>{
  for(const changed of [{author:'user'},{threadId:'another-thread'},{text:'主持人播报｜这是摘要而不是成员原文'}]){
    const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);await runtime.closePhase(d,{phase:'qa'});Object.assign([...host.messages.values()][0],changed);const result=await runtime.check(d);assert.equal(result.passed,false,JSON.stringify(changed));
  }
});
test('live publication verification alone cannot bypass an unsealed source-event phase',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);await runtime.drain(d);assert.equal((await runtime.check(d)).passed,false);let called=false;await assert.rejects(runtime.withGate(d,{},()=>{called=true;}),/barrier/);assert.equal(called,false);
});
test('global completion requires every participating phase to have its own current source barrier',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);await runtime.closePhase(d,{phase:'qa'});await ready(d,host,runtime,'work-2','engineering','engineer');await runtime.drain(d,{phase:'engineering'});
  assert.equal((await runtime.check(d,{phase:'qa'})).passed,true,'unrelated phase work should not stale the QA seal');assert.equal((await runtime.check(d)).passed,false);await runtime.closePhase(d,{phase:'engineering'});assert.equal((await runtime.check(d)).passed,true);
});
test('phase barrier collects the final race-window response before it may pass',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);host.beforeClose=()=>host.emit('work-1','阶段封口前最后返回的公开补充。','last-race-event');await runtime.closePhase(d,{phase:'qa'});assert.equal(host.messages.size,2);assert.equal((await runtime.check(d)).passed,true);
});
test('host failure to establish a barrier cannot be disguised as a sealed phase',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);host.closeAllowed=false;await assert.rejects(runtime.closePhase(d,{phase:'qa'}),/did not establish/);assert.deepEqual(runtimeLedger(d).seals,{});assert.equal((await runtime.check(d)).passed,false);
});
test('failed and cancelled assignments remain visible and never count as full-member success',async()=>{
  for(const outcome of ['failed','cancelled']){const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await runtime.dispatch(d,spec());host.emit('work-1','本成员工作未完成，公开说明失败范围。','failure-public');host.complete('work-1',outcome,'synthetic terminal failure');await runtime.collect(d,{phase:'qa'});await runtime.drain(d);await assert.rejects(runtime.closePhase(d,{phase:'qa'}),/incomplete/);assert.equal((await runtime.check(d)).passed,false);}
});
test('forged public actor or completion cannot advance the source cursor',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await runtime.dispatch(d,spec());host.emit('work-1','不能冒充其他代理的公开原文。','forged');host.records[0].value.agentId='impostor';await assert.rejects(runtime.collect(d,{phase:'qa'}),/actual assignment and agent/);assert.equal(control.inspect(d).events.length,0);assert.deepEqual(runtimeLedger(d).cursors,{});
});
test('same-process concurrent dispatches serialize without blocking their own async host calls',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await Promise.all([runtime.dispatch(d,spec('one')),runtime.dispatch(d,spec('two'))]);assert.equal(host.jobs.size,2);assert.equal(control.inspect(d).assignments.length,2);
});
test('runtime and live checks are read only after stable verification and recovery never renumbers events',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);await runtime.closePhase(d,{phase:'qa'});const before=snapshot(d),ids=control.inspect(d).events.map(x=>x.eventId);assert.equal((await createRuntime(host).check(d)).passed,true);assert.deepEqual(snapshot(d),before);assert.deepEqual(control.inspect(d).events.map(x=>x.eventId),ids);
});
test('host-only or zero-assignment history never establishes whole-task relay coverage',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host),before=snapshot(d);assert.equal((await runtime.check(d)).passed,false);assert.deepEqual(snapshot(d),before);assert.ok(!fs.existsSync(path.join(d,FILE)));
});
test('a crash during batch ingestion replays only the received public batch and never loses the later event',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await runtime.dispatch(d,spec());host.emit('work-1','第一条公开回报。','batch-one');host.emit('work-1','第二条公开回报。','batch-two');host.complete('work-1');
  const original=control.recordPublicEvent;let interrupted=false;control.recordPublicEvent=(directory,event)=>{if(event.sourceEventId==='batch-two'&&!interrupted){interrupted=true;throw new Error('synthetic interruption between records');}return original(directory,event);};
  try{await assert.rejects(runtime.collect(d,{phase:'qa'}),/between records/);}finally{control.recordPublicEvent=original;}
  assert.equal(control.inspect(d).events.length,1);assert.ok(runtimeLedger(d).pendingBatch);assert.equal(runtimeLedger(d).pendingBatch.sourceVersion,1);assert.equal(runtimeLedger(d).publicEvents.length,0);assert.deepEqual(runtimeLedger(d).cursors,{});
  const resumed=createRuntime(host);await resumed.collect(d,{phase:'qa'});assert.equal(control.inspect(d).events.length,2);assert.equal(runtimeLedger(d).pendingBatch,null);assert.equal(runtimeLedger(d).publicEvents.length,2);assert.equal(new Set(runtimeLedger(d).publicEvents.map(item=>item.eventId)).size,2);for(const event of control.inspect(d).events){const receipt=runtimeLedger(d).publicEvents.find(item=>item.eventId===event.eventId);assert.equal(receipt.versionHash,event.versionHash);assert.equal(receipt.agentId,event.agentId);}await resumed.closePhase(d,{phase:'qa'});assert.equal(host.messages.size,2);
});
test('an append timeout preserves unknown state and recovery reads the original message before any retry',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);const append=host.appendMessage.bind(host);host.appendMessage=async request=>{const ref=await append(request);await new Promise(resolve=>setTimeout(resolve,100));return ref;};
  await assert.rejects(createRuntime(host,{timeoutMs:20}).drain(d),/outcome is unknown after timeout/);assert.equal(host.messages.size,1);await createRuntime(host).drain(d);assert.equal(host.appendCalls,1);assert.equal(runtimeLedger(d).sends[0].status,'verified');
});
test('manual control records cannot be promoted to a controlled dispatch or terminal receipt by closing a phase',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);await runtime.closePhase(d,{phase:'qa'});
  control.registerAssignment(d,{assignmentId:'manual-work',phase:'engineering',role:'engineer'});control.bindAssignment(d,{assignmentId:'manual-work',agentId:'manually-asserted-agent',name:'手工成员'});const event=control.recordPublicEvent(d,{assignmentId:'manual-work',sourceEventId:'manual-public',phase:'engineering',public:true,text:'手工填写的成员资料不能冒充受控派工。'});control.finishAssignment(d,{assignmentId:'manual-work',outcome:'completed'});
  await assert.rejects(runtime.closePhase(d,{phase:'engineering'}),/source is not controlled/);assert.equal(runtimeLedger(d).seals.engineering,undefined);const result=await runtime.check(d);assert.equal(result.passed,false);assert.ok(result.errors.some(x=>/controlled host dispatch/.test(x)));assert.ok(result.errors.some(x=>/host terminal receipt/.test(x)));assert.ok(event.eventId);
});
test('runtime validates the business task binding before locks, adapter calls or ledger writes',async()=>{
  const d=fixture(),foreign=path.join(root,'copied-runtime-task');fs.mkdirSync(foreign);fs.copyFileSync(path.join(d,'task.json'),path.join(foreign,'task.json'));const host=new SyntheticHost(foreign);let probes=0;host.probe=async()=>{probes++;return {available:true,mainThreadId:host.mainThreadId};};const runtime=createRuntime(host),before=snapshot(foreign);
  await assert.rejects(runtime.dispatch(foreign,spec()),/Task directory must be/);assert.equal(probes,0);assert.equal(host.dispatchCalls,0);assert.deepEqual(snapshot(foreign),before);
  const original=snapshot(d);await assert.rejects(runtime.dispatch(d+path.sep+'..'+path.sep+path.basename(d),spec()),/traversal/);assert.deepEqual(snapshot(d),original);
});
test('linked runtime task directories are rejected before a host dispatch',async t=>{
  const d=fixture(),linked=path.join(root,'linked-runtime-task');try{fs.symlinkSync(d,linked,process.platform==='win32'?'junction':'dir');}catch(error){if(['EPERM','EACCES','ENOSYS'].includes(error.code)){t.skip('Directory links are unavailable');return;}throw error;}
  const host=new SyntheticHost(d),before=snapshot(d);await assert.rejects(createRuntime(host).dispatch(linked,spec()),/real and without links/);assert.equal(host.dispatchCalls,0);assert.deepEqual(snapshot(d),before);
});
test('case aliases of one actual directory share the same asynchronous runtime queue',async t=>{
  const d=fixture(),alias=d.replace(/project-([0-9]+)/,'PROJECT-$1');if(alias===d||!fs.existsSync(alias)){t.skip('Volume does not support a case alias for the same directory');return;}const original=fs.statSync(d),other=fs.statSync(alias);if(original.dev!==other.dev||original.ino!==other.ino){t.skip('Case-only paths refer to different directories');return;}
  const host=new SyntheticHost(d),runtime=createRuntime(host);await Promise.all([runtime.dispatch(d,spec('case-one')),runtime.dispatch(alias,spec('case-two'))]);assert.equal(host.dispatchCalls,2);assert.equal(control.inspect(d).assignments.length,2);assert.equal(runtimeLedger(d).dispatches.length,2);
});
test('runtime accepts a verified macOS system alias for an ordinary task',async t=>{
  if(process.platform!=='darwin'){t.skip('Requires real macOS system aliases');return;}const d=fixture(),alias=d.replace(/^\/private\/(tmp|var|etc)(?=\/)/,'/$1');if(alias===d||!fs.existsSync(alias)){t.skip('Temporary fixture has no verified macOS system alias');return;}
  const host=new SyntheticHost(d),runtime=createRuntime(host);await runtime.dispatch(alias,spec());assert.equal(host.dispatchCalls,1);assert.equal(runtimeLedger(d).dispatches[0].status,'bound');
});
test('a manual event on an actual completed member cannot be sent, sealed or committed as host history',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);await runtime.closePhase(d,{phase:'qa'});const messages=host.appendCalls;
  const forged=control.recordPublicEvent(d,{assignmentId:'work-1',sourceEventId:'not-in-host-history',phase:'qa',public:true,text:'FORGED PUBLIC TEXT absent from trusted host'});
  await assert.rejects(runtime.drain(d,{phase:'qa'}),/matching controlled host source receipt/);assert.equal(host.appendCalls,messages);await assert.rejects(runtime.closePhase(d,{phase:'qa'}),/matching controlled host source receipt/);assert.equal(host.appendCalls,messages);
  const checked=await runtime.check(d);assert.equal(checked.passed,false);assert.ok(checked.errors.some(message=>message.includes(forged.eventId)&&/source receipt/.test(message)));let committed=false;await assert.rejects(runtime.withGate(d,{},()=>{committed=true;}),/source receipt/);assert.equal(committed,false);
  assert.ok(!runtimeLedger(d).publicEvents.some(item=>item.eventId===forged.eventId));assert.ok(!runtimeLedger(d).sends.some(item=>item.eventId===forged.eventId));assert.ok([...host.messages.values()].every(item=>!item.text.includes('FORGED PUBLIC TEXT')));
});
test('prefilling a real host event ID with different manual text preserves the received batch and never publishes it',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await runtime.dispatch(d,spec());control.recordPublicEvent(d,{assignmentId:'work-1',sourceEventId:'same-host-id',phase:'qa',public:true,text:'MANUAL PRE-FILL'});host.emit('work-1','ACTUAL HOST ORIGINAL','same-host-id');host.complete('work-1');
  await assert.rejects(runtime.collect(d,{phase:'qa'}),/different public content/);assert.equal(runtimeLedger(d).pendingBatch.events[0].text,'ACTUAL HOST ORIGINAL');assert.equal(runtimeLedger(d).publicEvents.length,0);assert.deepEqual(runtimeLedger(d).cursors,{});
  await assert.rejects(runtime.drain(d),/different public content/);assert.equal(host.appendCalls,0);assert.equal((await runtime.check(d)).passed,false);
});
test('phase drain excludes unrelated manual events while global drain rejects them before any new send',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);await runtime.closePhase(d,{phase:'qa'});await ready(d,host,runtime,'engineering-work','engineering','engineer');
  control.recordPublicEvent(d,{assignmentId:'engineering-work',sourceEventId:'manual-engineering-event',phase:'engineering',public:true,text:'NOT IN THE HOST HISTORY'});const sent=host.appendCalls;await runtime.drain(d,{phase:'qa'});assert.equal((await runtime.check(d,{phase:'qa'})).passed,true);
  await assert.rejects(runtime.drain(d),/matching controlled host source receipt/);assert.equal(host.appendCalls,sent);assert.equal((await runtime.check(d)).passed,false);
});
test('legacy history without public event receipts remains read-only and cannot gain provenance from an empty host barrier',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);await runtime.closePhase(d,{phase:'qa'});const file=path.join(d,FILE),legacy=runtimeLedger(d);delete legacy.publicEvents;fs.writeFileSync(file,JSON.stringify(legacy));const before=snapshot(d),sent=host.appendCalls;
  const result=await createRuntime(host).check(d);assert.equal(result.passed,false);assert.ok(result.errors.some(message=>/source receipt/.test(message)));assert.deepEqual(snapshot(d),before);
  await assert.rejects(createRuntime(host).closePhase(d,{phase:'qa'}),/source receipt/);assert.equal(host.appendCalls,sent);assert.deepEqual(snapshot(d),before);assert.equal(Object.hasOwn(runtimeLedger(d),'publicEvents'),false);assert.equal((await createRuntime(host).check(d)).passed,false);
});
test('public source receipts bind the exact immutable event version rather than only its event or assignment ID',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);await runtime.closePhase(d,{phase:'qa'});const file=path.join(d,FILE),saved=runtimeLedger(d);saved.publicEvents[0].versionHash='0'.repeat(64);fs.writeFileSync(file,JSON.stringify(saved));const before=snapshot(d),sent=host.appendCalls;
  assert.equal((await runtime.check(d)).passed,false);assert.deepEqual(snapshot(d),before);await assert.rejects(runtime.drain(d),/source receipt/);assert.equal(host.appendCalls,sent);assert.deepEqual(snapshot(d),before);
});
test('legacy pending batches require a matching trusted host replay and preserve every received event across recovery',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await runtime.dispatch(d,spec());host.emit('work-1','Legacy received first original','legacy-one');host.emit('work-1','Legacy received second original','legacy-two');host.complete('work-1');const record=control.recordPublicEvent;let interrupted=false;control.recordPublicEvent=(directory,event)=>{if(event.sourceEventId==='legacy-two'&&!interrupted){interrupted=true;throw new Error('legacy recovery interruption');}return record(directory,event);};try{await assert.rejects(runtime.collect(d,{phase:'qa'}),/legacy recovery interruption/);}finally{control.recordPublicEvent=record;}
  const file=path.join(d,FILE),legacy=runtimeLedger(d);delete legacy.publicEvents;delete legacy.pendingBatch.sourceVersion;for(const event of legacy.pendingBatch.events)delete event.agentId;for(const completion of legacy.pendingBatch.completions)delete completion.agentId;fs.writeFileSync(file,JSON.stringify(legacy));const before=snapshot(d);
  await assert.rejects(createRuntime(host).drain(d),/Legacy pending host batch/);assert.equal(host.appendCalls,0);assert.deepEqual(snapshot(d),before);
  const collect=host.collect.bind(host);host.collect=async request=>{const batch=await collect(request);return {...batch,events:batch.events.slice(1)};};await assert.rejects(createRuntime(host).collect(d,{phase:'qa'}),/does not cover the received legacy pending batch/);assert.deepEqual(snapshot(d),before);
  host.collect=collect;const resumed=createRuntime(host);await resumed.collect(d,{phase:'qa'});assert.equal(runtimeLedger(d).pendingBatch,null);assert.equal(runtimeLedger(d).publicEvents.length,2);assert.equal(control.inspect(d).events.length,2);await resumed.closePhase(d,{phase:'qa'});assert.equal((await resumed.check(d)).passed,true);assert.equal(host.messages.size,2);
});
test('pending source actors are normalized again before crash recovery can grant event provenance',async()=>{
  const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await runtime.dispatch(d,spec());host.emit('work-1','Pending actual host original','pending-source');host.complete('work-1');const record=control.recordPublicEvent;control.recordPublicEvent=()=>{throw new Error('received batch interruption');};try{await assert.rejects(runtime.collect(d,{phase:'qa'}),/received batch interruption/);}finally{control.recordPublicEvent=record;}
  const file=path.join(d,FILE),saved=runtimeLedger(d);saved.pendingBatch.events[0].agentId='different-member';fs.writeFileSync(file,JSON.stringify(saved));const before=snapshot(d);await assert.rejects(createRuntime(host).drain(d),/actual assignment and agent/);assert.deepEqual(snapshot(d),before);assert.equal(host.appendCalls,0);assert.equal(runtimeLedger(d).publicEvents.length,0);
});
test('a prebound actual agent with a conflicting name or dispatch receipt cannot ingest or publish under that identity',async()=>{
  for(const conflict of [{name:'手工假名',dispatchId:'synthetic-dispatch-work-1'},{name:'沈岚',dispatchId:'wrong-dispatch'}]){
    const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);control.registerAssignment(d,{assignmentId:'work-1',phase:'qa',role:'qa'});control.bindAssignment(d,{assignmentId:'work-1',agentId:'synthetic-agent-work-1',...conflict});await assert.rejects(runtime.dispatch(d,spec()),/binding is immutable/);assert.equal(runtimeLedger(d).dispatches[0].status,'bound');
    host.emit('work-1','An actual host original must retain its actual host identity','identity-conflict');host.complete('work-1');const before=snapshot(d);await assert.rejects(runtime.collect(d,{phase:'qa'}),/actual assignment and agent/);assert.deepEqual(snapshot(d),before);assert.equal(runtimeLedger(d).publicEvents.length,0);
    await assert.rejects(runtime.drain(d),/matching controlled host dispatch/);assert.equal(host.appendCalls,0);assert.equal(host.messages.size,0);assert.equal((await runtime.check(d)).passed,false);
  }
});
test('existing event receipts cannot permit sends when the complete controlled assignment receipt no longer matches',async()=>{
  for(const conflict of [{name:'different-host-name'},{dispatchId:'different-host-dispatch'},{agentId:'different-host-agent'},{role:'engineer'},{phase:'engineering'}]){
    const d=fixture(),host=new SyntheticHost(d),runtime=createRuntime(host);await ready(d,host,runtime);const file=path.join(d,FILE),saved=runtimeLedger(d);if(conflict.role||conflict.phase)Object.assign(saved.dispatches[0],conflict);else Object.assign(saved.dispatches[0].result,conflict);fs.writeFileSync(file,JSON.stringify(saved));const before=snapshot(d);
    await assert.rejects(createRuntime(host).drain(d),/matching controlled host dispatch/);assert.equal(host.appendCalls,0);assert.deepEqual(snapshot(d),before);assert.equal((await createRuntime(host).check(d)).passed,false);
  }
});
