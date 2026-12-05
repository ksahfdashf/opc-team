#!/usr/bin/env node
'use strict';
// A trusted, injected host adapter controls this boundary. No native Codex adapter ships here.
// Main-chat record verification is not proof of client rendering or human readership.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const locks = require('./opc-lock.cjs'), control = require('./opc-relay-control.cjs');
const platformPaths = require('./opc-paths.cjs');
const FILE = 'relay-runtime.json', LOCK = '.opc-relay-runtime.lock', LIMIT = 4 * 1024 * 1024;
const METHODS = ['probe','dispatch','findDispatch','collect','appendMessage','findMessage','readMessage','closePhase'];
const queues = new Map(), assert = (ok, message) => { if (!ok) throw new Error(message); };
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const canonical = value => JSON.stringify(value, function(_key,item){return object(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item;});
const equal = (a,b) => platformPaths.same(a,b);
function string(value, label, max=512) { assert(typeof value === 'string' && value === value.trim() && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/u.test(value), 'Invalid '+label); return value; }
function stable(file, optional=false) {
  let a; try { a=fs.lstatSync(file); } catch(e) { if(optional && e.code==='ENOENT') return null; throw e; }
  assert(a.isFile() && !a.isSymbolicLink() && a.nlink===1 && a.size<=LIMIT && equal(fs.realpathSync(file),file), 'Runtime input must be an ordinary unlinked file');
  const bytes=fs.readFileSync(file), b=fs.lstatSync(file), raw=bytes.toString('utf8');
  assert(bytes.length<=LIMIT && Buffer.from(raw,'utf8').equals(bytes) && a.ino===b.ino && a.dev===b.dev && a.size===b.size && a.mtimeMs===b.mtimeMs, 'Runtime input changed or has invalid UTF-8'); return {raw};
}
function context(taskDir) {
  string(taskDir,'task directory',32768);assert(!taskDir.split(/[\\/]/).includes('..'),'Task traversal forbidden'); const directory=platformPaths.resolve(taskDir), info=fs.lstatSync(directory);
  assert(info.isDirectory() && !info.isSymbolicLink() && equal(fs.realpathSync(directory),directory), 'Runtime task directory must be real and without links');
  stable(path.join(directory,'task.json'));const task=require('./opc-state.cjs').readTask(directory).task; string(task.id,'task id'); string(task.projectPath,'project path',32768); return {directory,taskId:task.id,projectPath:task.projectPath};
}
function dispatchReceipt(result) { assert(object(result),'Invalid dispatch receipt'); string(result.agentId,'actual agent id'); string(result.name,'actual display name',60); if(result.dispatchId!==undefined)string(result.dispatchId,'actual dispatch id'); return {agentId:result.agentId,name:result.name,...(result.dispatchId===undefined?{}:{dispatchId:result.dispatchId})}; }
function reference(value,threadId) { assert(object(value),'Invalid main-chat reference'); string(value.messageId,'actual message id'); assert(value.threadId===threadId,'Main-chat reference belongs to another thread'); return {messageId:value.messageId,threadId:value.threadId}; }
function load(ctx) {
  const saved=stable(path.join(ctx.directory,FILE),true); if(!saved)return {raw:null,value:null}; const q=JSON.parse(saved.raw);
  assert(object(q) && q.schemaVersion===1 && q.taskId===ctx.taskId && equal(q.projectPath,ctx.projectPath),'Runtime ledger belongs to a different task');
  string(q.adapterId,'runtime adapter id'); string(q.mainThreadId,'runtime main thread');
  assert(Array.isArray(q.dispatches) && Array.isArray(q.sends) && object(q.cursors) && object(q.seals) && (q.pendingBatch===null || object(q.pendingBatch)),'Invalid runtime ledger');
  // Earlier incomplete runtime records cannot manufacture terminal host evidence.
  if(q.terminalOutcomes===undefined)q.terminalOutcomes={};assert(object(q.terminalOutcomes),'Invalid terminal host outcomes');
  // Legacy records cannot acquire source provenance merely from control entries.
  if(q.publicEvents===undefined)q.publicEvents=[];assert(Array.isArray(q.publicEvents)&&q.publicEvents.length<=10000,'Invalid runtime public event receipts');
  const receipts=new Set();for(const receipt of q.publicEvents){assert(object(receipt)&&Object.keys(receipt).every(key=>['eventId','assignmentId','sourceEventId','agentId','phase','versionHash','textHash','cursor'].includes(key)),'Invalid runtime public event receipt');for(const field of ['assignmentId','sourceEventId','agentId','phase','cursor'])string(receipt[field],'public receipt '+field,2048);assert(receipt.eventId==='RELAY-'+hash(receipt.assignmentId+'\0'+receipt.sourceEventId).slice(0,32)&&!receipts.has(receipt.eventId)&&/^[a-f0-9]{64}$/.test(receipt.versionHash)&&/^[a-f0-9]{64}$/.test(receipt.textHash),'Invalid or duplicate runtime public event receipt');receipts.add(receipt.eventId);}
  const assignments=new Set(),events=new Set();
  for(const d of q.dispatches) { string(d.assignmentId,'runtime assignment');string(d.phase,'runtime phase');string(d.key,'dispatch key'); assert(!assignments.has(d.assignmentId) && /^[a-f0-9]{64}$/.test(d.requestHash) && ['prepared','unknown','bound'].includes(d.status) && typeof d.attempted==='boolean','Invalid or duplicate runtime dispatch');assignments.add(d.assignmentId);if(d.result!==null)dispatchReceipt(d.result); }
  for(const s of q.sends) { string(s.eventId,'runtime event');string(s.key,'send key');assert(!events.has(s.eventId) && /^[a-f0-9]{64}$/.test(s.renderHash) && ['prepared','unknown','verified'].includes(s.status) && typeof s.attempted==='boolean','Invalid or duplicate runtime send');events.add(s.eventId);if(s.reference!==null)reference(s.reference,q.mainThreadId); }
  for(const [phase,cursor]of Object.entries(q.cursors)) {string(phase,'cursor phase');assert(cursor===null || typeof cursor==='string','Invalid cursor');}
  for(const [phase,seal]of Object.entries(q.seals)) {string(phase,'sealed phase');assert(object(seal) && typeof seal.cursor==='string' && /^[a-f0-9]{64}$/.test(seal.scopeHash),'Invalid runtime phase seal');}
  return {raw:saved.raw,value:q};
}
function save(ctx,saved) {
  const output=JSON.stringify(saved.value,null,2)+'\n',file=path.join(ctx.directory,FILE); assert(Buffer.byteLength(output)<=LIMIT,'Runtime ledger exceeds 4 MiB; preserve history');
  const latest=stable(file,true);assert((latest?latest.raw:null)===saved.raw,'Runtime ledger changed outside its writer lock');
  const temp=path.join(ctx.directory,'.opc-relay-runtime-'+crypto.randomBytes(12).toString('hex')+'.tmp');
  try {fs.writeFileSync(temp,output,{flag:'wx',mode:0o600});const current=stable(file,true);assert((current?current.raw:null)===saved.raw,'Runtime ledger changed before commit');fs.renameSync(temp,file);saved.raw=output;}finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}
}
function exclusive(ctx,fn) {
  const canonical=fs.realpathSync(ctx.directory),id=process.platform==='win32'?canonical.toLowerCase():canonical,prev=queues.get(id)||Promise.resolve();
  const next=prev.catch(()=>{}).then(async()=>{const release=locks.acquire(ctx.directory,LOCK,{purpose:'controlled relay runtime',waitMs:10000});try{return await fn();}finally{release();}});
  queues.set(id,next);next.then(()=>{if(queues.get(id)===next)queues.delete(id);},()=>{if(queues.get(id)===next)queues.delete(id);});return next;
}
function selected(view,phase) {return {assignments:(view.assignments||[]).filter(x=>!phase||x.phase===phase),events:(view.events||[]).filter(x=>!phase||x.phase===phase)};}
function scopeHash(view,phase) { assert(typeof view.scopeHash==='string','Relay control must expose the selected phase scopeHash');return view.scopeHash; }
function matchesDispatch(member,dispatched){return member&&dispatched&&dispatched.status==='bound'&&dispatched.result&&dispatched.result.agentId===member.agentId&&dispatched.result.name===member.name&&(dispatched.result.dispatchId??null)===member.dispatchId&&dispatched.phase===member.phase&&dispatched.role===member.role;}
function createRuntime(adapter,options={}) {
  assert(object(adapter),'Relay runtime unsupported: a trusted host adapter is required');string(adapter.id,'host adapter id');
  for(const method of METHODS)assert(typeof adapter[method]==='function','Relay runtime unsupported: adapter lacks '+method);
  const timeoutMs=options.timeoutMs===undefined?10000:options.timeoutMs;assert(Number.isSafeInteger(timeoutMs)&&timeoutMs>0&&timeoutMs<=120000,'Invalid adapter timeout');
  // The commit authorizer is private to this controller. A caller cannot turn a
  // read-only message verifier into a state gate by setting capability booleans.
  const connected=control.connectRuntime({id:adapter.id,...Object.fromEntries(METHODS.map(method=>[method,args=>call(method,args)])),authorizeCommit:async(taskDir,gateOptions,snapshot)=>{
    const ctx=context(taskDir),saved=prepare(ctx,await probe()),before=saved.raw;
    const result=await checked(ctx,saved,gateOptions.phase);
    assert(result.passed,'Controlled source and publication gate failed: '+result.errors.join('; '));
    assert(load(ctx).raw===before,'Controlled runtime changed during commit authorization');
    assert(control.inspect(ctx.directory,gateOptions.phase?{phase:gateOptions.phase}:{}).ledgerHash===snapshot.ledgerHash,'Control snapshot changed during commit authorization');
    return {passed:true,taskId:ctx.taskId,phase:gateOptions.phase||null,ledgerHash:snapshot.ledgerHash};
  }});
  async function call(method,args) {let timer;try{return await Promise.race([Promise.resolve().then(()=>adapter[method](args)),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Host adapter '+method+' outcome is unknown after timeout')),timeoutMs);})]);}finally{clearTimeout(timer);}}
  async function probe() {const p=await call('probe');assert(object(p)&&p.available===true,'Relay runtime unsupported: host adapter is unavailable');string(p.mainThreadId,'actual main thread');return p;}
  function prepare(ctx,p) {
    assert(control.inspect(ctx.directory).configured,'Configure relay control before using the runtime');const saved=load(ctx);
    if(!saved.value)saved.value={schemaVersion:1,taskId:ctx.taskId,projectPath:ctx.projectPath,adapterId:adapter.id,mainThreadId:p.mainThreadId,dispatches:[],sends:[],cursors:{},seals:{},terminalOutcomes:{},publicEvents:[],pendingBatch:null};
    assert(saved.value.adapterId===adapter.id&&saved.value.mainThreadId===p.mainThreadId,'Runtime adapter or main thread changed; reconcile the original runtime');return saved;
  }
  function request(ctx,extra) {return {taskId:ctx.taskId,projectPath:ctx.projectPath,...extra};}
  function idempotencyKey(ctx,kind,id) {return 'opc-relay-'+kind+'-'+hash(JSON.stringify([ctx.taskId,ctx.projectPath,adapter.id,id]));}
  function summary(ctx,saved,phase) {return {...control.inspect(ctx.directory,phase?{phase}:{}),runtime:{adapterId:adapter.id,mainThreadId:saved.value.mainThreadId,cursor:phase?saved.value.cursors[phase]||null:{...saved.value.cursors},seals:{...saved.value.seals},unknownDispatches:saved.value.dispatches.filter(x=>x.status!=='bound'&&(!phase||x.phase===phase)).map(x=>x.assignmentId),unknownSends:saved.value.sends.filter(x=>x.status!=='verified').map(x=>x.eventId),guaranteeScope:'trusted-adapter-managed-operations-only',nativeCodexIntegration:false}};}
  async function dispatch(taskDir,spec) {
    assert(object(spec),'Dispatch spec is required');for(const f of ['assignmentId','phase','role'])string(spec[f],f);const ctx=context(taskDir);
    for(const field of Object.keys(spec))assert(['assignmentId','phase','role','instructions'].includes(field),'Unknown dispatch field '+field);
    if(spec.instructions!==undefined)assert(typeof spec.instructions==='string'&&Buffer.byteLength(spec.instructions,'utf8')<=65536,'Invalid dispatch instructions');
    spec={assignmentId:spec.assignmentId,phase:spec.phase,role:spec.role,...(spec.instructions===undefined?{}:{instructions:spec.instructions})};
    return exclusive(ctx,async()=>{
      const p=await probe(),saved=prepare(ctx,p);control.registerAssignment(ctx.directory,{assignmentId:spec.assignmentId,phase:spec.phase,role:spec.role});
      const requestHash=hash(JSON.stringify(spec));let item=saved.value.dispatches.find(x=>x.assignmentId===spec.assignmentId);
      if(!item){item={assignmentId:spec.assignmentId,phase:spec.phase,role:spec.role,key:idempotencyKey(ctx,'dispatch',spec.assignmentId),requestHash,status:'prepared',attempted:false,result:null};saved.value.dispatches.push(item);delete saved.value.seals[spec.phase];save(ctx,saved);}
      assert(item.requestHash===requestHash,'Assignment ID already has a different dispatch request');
      if(!item.result&&item.attempted){const found=await call('findDispatch',request(ctx,{idempotencyKey:item.key,assignmentId:item.assignmentId}));assert(object(found)&&typeof found.found==='boolean','Invalid dispatch reconciliation');if(found.found){item.result=dispatchReceipt(found.result);item.status='bound';save(ctx,saved);}else assert(found.authoritative===true,'Dispatch outcome remains unknown; do not retry or invent another member');}
      if(!item.result){item.status='unknown';item.attempted=true;save(ctx,saved);item.result=dispatchReceipt(await call('dispatch',request(ctx,{...spec,mainThreadId:p.mainThreadId,idempotencyKey:item.key})));item.status='bound';save(ctx,saved);}
      control.bindAssignment(ctx.directory,{assignmentId:spec.assignmentId,...item.result});return {action:'dispatched',assignmentId:spec.assignmentId,...item.result,...summary(ctx,saved,spec.phase)};
    });
  }
  function normalizeBatch(ctx,saved,batch,phase) {
    assert(object(batch)&&Array.isArray(batch.events)&&Array.isArray(batch.completions)&&typeof batch.cursor==='string','Invalid host event batch');string(batch.cursor,'host event cursor',2048);
    const members=new Map((control.inspect(ctx.directory).assignments||[]).map(x=>[x.assignmentId,x])),events=[],completions=[];
    function actualMember(assignmentId,agentId){const member=members.get(assignmentId),dispatched=saved.value.dispatches.find(x=>x.assignmentId===assignmentId);return matchesDispatch(member,dispatched)&&member.agentId===agentId?member:null;}
    for(const event of batch.events){assert(object(event),'Invalid host event');if(event.public!==true)continue;const member=actualMember(event.assignmentId,event.agentId);assert(member&&member.phase===event.phase&&(!phase||phase===event.phase),'Public event does not match the actual assignment and agent');string(event.sourceEventId,'actual public event id');assert(typeof event.text==='string'&&event.text.trim()&&Buffer.byteLength(event.text,'utf8')<=65536&&Buffer.from(event.text,'utf8').toString('utf8')===event.text,'Public event has no valid explicit public text');events.push({assignmentId:event.assignmentId,agentId:event.agentId,sourceEventId:event.sourceEventId,phase:event.phase,public:true,text:event.text,...(event.source===undefined?{}:{source:event.source})});}
    for(const item of batch.completions){assert(object(item),'Invalid host completion');const member=actualMember(item.assignmentId,item.agentId);assert(member&&(!phase||member.phase===phase),'Completion does not match the actual assignment and agent');assert(['completed','failed','cancelled'].includes(item.outcome),'Invalid host completion outcome');if(item.reason!==undefined)string(item.reason,'terminal reason',4000);if(item.outcome!=='completed')string(item.reason,'failure/cancellation reason',4000);completions.push({assignmentId:item.assignmentId,agentId:item.agentId,outcome:item.outcome,...(item.reason===undefined?{}:{reason:item.reason})});}
    return {sourceVersion:1,phase:phase||null,cursor:batch.cursor,events,completions};
  }
  function ingest(ctx,saved,batch) {
    const before=control.inspect(ctx.directory).ledgerHash;for(const event of batch.events){const {agentId,...spec}=event,recorded=control.recordPublicEvent(ctx.directory,spec),receipt={eventId:recorded.eventId,assignmentId:recorded.assignmentId,sourceEventId:recorded.sourceEventId,agentId,phase:recorded.phase,versionHash:recorded.versionHash,textHash:recorded.textHash,cursor:batch.cursor},old=saved.value.publicEvents.find(item=>item.eventId===receipt.eventId);if(old){assert(canonical({...old,cursor:null})===canonical({...receipt,cursor:null}),'Host public event receipt differs from the original source');}else saved.value.publicEvents.push(receipt);}for(const completion of batch.completions){const {agentId,...spec}=completion;control.finishAssignment(ctx.directory,spec);saved.value.terminalOutcomes[completion.assignmentId]={outcome:completion.outcome,reason:completion.reason||null,cursor:batch.cursor};}
    if(control.inspect(ctx.directory).ledgerHash!==before){const phases=new Set(batch.events.map(x=>x.phase)),members=control.inspect(ctx.directory).assignments||[];for(const done of batch.completions){const member=members.find(x=>x.assignmentId===done.assignmentId);if(member)phases.add(member.phase);}for(const phase of phases)delete saved.value.seals[phase];}
    saved.value.cursors[batch.phase||'*']=batch.cursor;saved.value.pendingBatch=null;save(ctx,saved);
  }
  function recoverBatch(ctx,saved) {if(saved.value.pendingBatch){const pending=saved.value.pendingBatch;assert(pending.sourceVersion===1,'Legacy pending host batch needs a matching trusted replay through collect or closePhase; preserve the received batch');const normalized=normalizeBatch(ctx,saved,pending,pending.phase);assert(canonical(normalized)===canonical(pending),'Received host batch changed during recovery');ingest(ctx,saved,normalized);}}
  function legacyReplayMatches(pending,replayed) {
    assert(object(pending)&&Array.isArray(pending.events)&&Array.isArray(pending.completions)&&typeof pending.cursor==='string','Invalid legacy pending host batch');
    const withoutActor=item=>{assert(object(item),'Invalid legacy pending host item');const {agentId,...spec}=item;return canonical(spec);};
    const events=new Set(replayed.events.map(withoutActor)),completions=new Set(replayed.completions.map(withoutActor));
    assert(pending.events.every(item=>events.has(withoutActor(item)))&&pending.completions.every(item=>completions.has(withoutActor(item))),'Trusted host replay does not cover the received legacy pending batch; preserve it for recovery');
  }
  async function collectInto(ctx,saved,phase,closing=false) {
    if(saved.value.pendingBatch&&saved.value.pendingBatch.sourceVersion!==1){const pending=saved.value.pendingBatch,scope=pending.phase||null,replayed=await call('collect',request(ctx,{phase:scope,cursor:saved.value.cursors[scope||'*']||null,mainThreadId:saved.value.mainThreadId})),normalized=normalizeBatch(ctx,saved,replayed,scope);legacyReplayMatches(pending,normalized);saved.value.pendingBatch=normalized;save(ctx,saved);}
    recoverBatch(ctx,saved);const batch=await call(closing?'closePhase':'collect',request(ctx,{phase:phase||null,cursor:saved.value.cursors[phase||'*']||null,mainThreadId:saved.value.mainThreadId}));
    if(closing)assert(batch&&batch.closed===true,'Host did not establish a phase event barrier; phase remains open');
    const normalized=normalizeBatch(ctx,saved,batch,phase);if(closing&&normalized.events.length===0&&normalized.completions.length===0){const sourceErrors=publicEventErrors(saved,selected(control.inspect(ctx.directory),phase).events);assert(sourceErrors.length===0,'Public event source is not controlled: '+sourceErrors.join('; '));}saved.value.pendingBatch=normalized;save(ctx,saved);ingest(ctx,saved,normalized);return normalized;
  }
  async function collect(taskDir,options={}) {const ctx=context(taskDir);control.inspect(ctx.directory,options.phase?{phase:options.phase}:{});return exclusive(ctx,async()=>{const saved=prepare(ctx,await probe());await collectInto(ctx,saved,options.phase);return summary(ctx,saved,options.phase);});}
  async function sendOne(ctx,saved,event) {
    const view=control.inspect(ctx.directory),rendered=control.renderEvent(ctx.directory,{eventId:event.eventId}),member=view.assignments.find(item=>item.assignmentId===rendered.assignmentId),sourceErrors=[...dispatchErrors(saved,member?[member]:[]),...publicEventErrors(saved,[rendered])];assert(member&&sourceErrors.length===0,'Public event source is not controlled: '+sourceErrors.join('; '));let item=saved.value.sends.find(x=>x.eventId===event.eventId);
    if(!item){item={eventId:event.eventId,key:idempotencyKey(ctx,'message',event.eventId),renderHash:rendered.renderHash,status:'prepared',attempted:false,reference:null};saved.value.sends.push(item);save(ctx,saved);}
    assert(item.renderHash===rendered.renderHash,'Public rendering changed; preserve the old event and append a new version');
    if(!item.reference&&item.attempted){const found=await call('findMessage',request(ctx,{threadId:saved.value.mainThreadId,idempotencyKey:item.key}));assert(object(found)&&typeof found.found==='boolean','Invalid message reconciliation');if(found.found){item.reference=reference(found.reference,saved.value.mainThreadId);save(ctx,saved);}else assert(found.authoritative===true,'Message outcome remains unknown; do not resend without authoritative reconciliation');}
    if(!item.reference){item.status='unknown';item.attempted=true;save(ctx,saved);item.reference=reference(await call('appendMessage',request(ctx,{threadId:saved.value.mainThreadId,text:rendered.markdown,idempotencyKey:item.key,eventId:event.eventId})),saved.value.mainThreadId);save(ctx,saved);}
    control.declareSent(ctx.directory,{eventId:event.eventId,messageId:item.reference.messageId,threadId:item.reference.threadId});await connected.verify(ctx.directory,{eventId:event.eventId,reference:item.reference});item.status='verified';save(ctx,saved);
  }
  async function drainInto(ctx,saved,phase) {recoverBatch(ctx,saved);const view=selected(control.inspect(ctx.directory),phase),sourceErrors=[...dispatchErrors(saved,view.assignments),...publicEventErrors(saved,view.events)];assert(sourceErrors.length===0,'Public event source is not controlled: '+sourceErrors.join('; '));for(const event of view.events)await sendOne(ctx,saved,event);}
  async function drain(taskDir,options={}) {const ctx=context(taskDir);return exclusive(ctx,async()=>{const saved=prepare(ctx,await probe());await drainInto(ctx,saved,options.phase);return summary(ctx,saved,options.phase);});}
  function dispatchErrors(saved,assignments){const errors=[];for(const member of assignments)if(!matchesDispatch(member,saved.value.dispatches.find(item=>item.assignmentId===member.assignmentId)))errors.push('Assignment lacks a matching controlled host dispatch: '+member.assignmentId);return errors;}
  function provenanceErrors(saved,assignments){const errors=dispatchErrors(saved,assignments);for(const member of assignments){const terminal=saved.value.terminalOutcomes[member.assignmentId];if(!terminal||terminal.outcome!=='completed'||terminal.outcome!==member.status)errors.push('Assignment lacks a completed host terminal receipt: '+member.assignmentId);}return errors;}
  function publicEventErrors(saved,events){const errors=[];for(const event of events){const receipt=saved.value.publicEvents.find(item=>item.eventId===event.eventId);if(!receipt||['eventId','assignmentId','sourceEventId','agentId','phase','versionHash','textHash'].some(field=>receipt[field]!==event[field]))errors.push('Public event lacks a matching controlled host source receipt: '+event.eventId);}return errors;}
  async function checked(ctx,saved,phase) {
    const result=await connected.check(ctx.directory,phase?{phase}:{}),global=selected(control.inspect(ctx.directory)),scope=selected(control.inspect(ctx.directory),phase),phases=phase?(scope.assignments.length?[phase]:[]):[...new Set(global.assignments.map(x=>x.phase))],errors=[...(result.errors||[])];
    if(!global.assignments.length)errors.push('No actual member assignments exist; host-only or empty coverage cannot pass');
    if(saved.value.pendingBatch)errors.push('A received host event batch is not fully ingested');
    errors.push(...provenanceErrors(saved,scope.assignments));
    errors.push(...publicEventErrors(saved,scope.events));
    for(const item of saved.value.dispatches)if((!phase||item.phase===phase)&&item.status!=='bound')errors.push('Dispatch outcome is unknown: '+item.assignmentId);
    for(const p of phases){const seal=saved.value.seals[p],view=control.inspect(ctx.directory,{phase:p});if(!seal)errors.push('Phase has no verified host event barrier: '+p);else if(seal.cursor!==saved.value.cursors[p]||seal.scopeHash!==scopeHash(view,p))errors.push('Phase barrier is stale: '+p);}
    return {...result,passed:result.passed===true&&errors.length===0,errors,runtime:summary(ctx,saved,phase).runtime,guaranteeScope:'trusted-adapter-managed-operations-only',nativeCodexIntegration:false,clientRendered:false,userRead:false};
  }
  async function check(taskDir,options={}) {
    const ctx=context(taskDir),saved=prepare(ctx,await probe());if(saved.raw===null)return {passed:false,configured:true,errors:['No controlled runtime history or phase event barriers exist'],nativeCodexIntegration:false};
    const before=saved.raw,result=await checked(ctx,saved,options.phase);assert(load(ctx).raw===before,'Runtime changed during live verification; collect and check again');return result;
  }
  async function closePhase(taskDir,options) {
    assert(object(options),'Phase options are required');string(options.phase,'phase');const ctx=context(taskDir);
    return exclusive(ctx,async()=>{const saved=prepare(ctx,await probe());await collectInto(ctx,saved,options.phase,true);await drainInto(ctx,saved,options.phase);const live=await connected.check(ctx.directory,{phase:options.phase});assert(live.passed,'Phase relay is incomplete: '+JSON.stringify(live.missing||live.errors||[]));const view=selected(control.inspect(ctx.directory,{phase:options.phase}),options.phase),sourceErrors=[...provenanceErrors(saved,view.assignments),...publicEventErrors(saved,view.events)];assert(sourceErrors.length===0,'Phase source is not controlled: '+sourceErrors.join('; '));saved.value.seals[options.phase]={cursor:saved.value.cursors[options.phase],scopeHash:scopeHash(control.inspect(ctx.directory,{phase:options.phase}),options.phase)};save(ctx,saved);return checked(ctx,saved,options.phase);});
  }
  async function withGate(taskDir,options,operation) {
    if(typeof options==='function'){operation=options;options={};}options||={};assert(typeof operation==='function','A state operation is required');const ctx=context(taskDir);
    return exclusive(ctx,async()=>{const saved=prepare(ctx,await probe()),result=await checked(ctx,saved,options.phase);assert(result.passed,'Controlled relay gate failed: '+result.errors.join('; '));const runtimeHash=hash(saved.raw);return connected.withGate(ctx.directory,options.phase?{phase:options.phase}:{},async()=>{assert(hash(load(ctx).raw||'')===runtimeHash,'Controlled phase barriers changed before state operation');return operation();});});
  }
  return {dispatch,collect,drain,closePhase,check,withGate};
}
function main(argv) {
  if(!argv.length||argv.includes('--help')||argv.includes('-h')){console.log('Library: createRuntime(trustedAdapter) -> dispatch/collect/drain/closePhase/check/withGate. No native Codex adapter is bundled. Required methods: '+METHODS.join(', '));return;}
  throw new Error('Relay runtime unsupported from CLI: a trusted live host adapter is required; JSON capability flags cannot enable strict delivery');
}
module.exports={createRuntime,main,FILE,REQUIRED_METHODS:[...METHODS]};
if(require.main===module){try{main(process.argv.slice(2));}catch(error){process.stderr.write('opc-relay-runtime: '+error.message+'\n');process.exitCode=1;}}
