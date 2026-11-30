#!/usr/bin/env node
'use strict';
// Presentation bookkeeping only: no approval, quality budget, agent execution,
// or claim that a client actually displayed/delivered a registered message.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
// Reuse verified system aliases and platform file identity; never realpath an
// arbitrary caller path as a way to bypass the no-link checks below.
const platformPaths = require('./opc-paths.cjs');
const locks = require('./opc-lock.cjs');
const FILE = 'relay.json', LOCK = '.opc-relay.lock', MAX_BYTES = 2 * 1024 * 1024, MAX_TEXT = 64 * 1024;
const ID = /^[A-Za-z][A-Za-z0-9_-]{0,79}$/, HASH = /^[a-f0-9]{64}$/;
const PHASES = new Set(['intake','product','deliberation','proposal','architecture','engineering','qa','repair','acceptance','delivery']);
const MEMBER_KINDS = new Set(['review','attribution','handoff','recheck','acceptance']);
const KINDS = new Set([...MEMBER_KINDS,'progress','summary','opening','answer']);
const ROLES = Object.freeze({director:'交付负责人',product:'产品负责人',architect:'架构师',engineer:'工程师',qa:'质量负责人',delivery:'交付负责人'});
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/u;
const TEXT_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/u;
const assert = (ok,message) => { if (!ok) throw new Error(message); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const equalPath = (a,b) => platformPaths.same(a,b);
const iso = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
function keys(value,allowed,label) { assert(object(value),label+' must be an object'); for (const key of Object.keys(value)) assert(allowed.includes(key),'Unknown '+label+' field: '+key); }
function string(value,label,max=512) { assert(typeof value==='string' && value===value.trim() && value.length>0 && value.length<=max && !CONTROL.test(value),'Invalid '+label); return value; }
function displayName(value) {
  string(value,'display name',60);
  assert(Buffer.from(value,'utf8').toString('utf8')===value && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value),'Display name must be valid Unicode without control or format characters');
  assert(!/[\s|｜·<>\[\]()*_#\x60!\\]/u.test(value),'Display name contains Markdown, separators or whitespace'); return value;
}
function publicText(value) { assert(typeof value==='string' && Buffer.byteLength(value,'utf8')<=MAX_TEXT && Buffer.from(value,'utf8').toString('utf8')===value,'Invalid or oversized public text'); const text=value.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n'); assert(text.trim() && !TEXT_CONTROL.test(text),'Public text is empty or contains control characters'); return text; }
function directory(input) {
  string(input,'task directory',32768); assert(!input.split(/[\\/]/).includes('..'),'Task directory traversal is forbidden'); const d=platformPaths.resolve(input),info=fs.lstatSync(d);
  assert(info.isDirectory() && !info.isSymbolicLink() && equalPath(fs.realpathSync(d),d),'Task directory must be real and without links'); return d;
}
function local(d,input,exists=true) {
  string(input,'task-local path',2048); assert(!path.isAbsolute(input) && !path.win32.isAbsolute(input),'Path must be task-relative'); const parts=input.replace(/\\/g,'/').split('/');
  assert(parts.every(p=>p && p!=='.' && p!=='..' && !/[<>:"|?*]/u.test(p) && !/[. ]$/.test(p) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)),'Invalid task-local path');
  let current=d;
  for(let i=0;i<parts.length;i++) { current=path.join(current,parts[i]); let info; try { info=fs.lstatSync(current); } catch(e) { if(e.code!=='ENOENT') throw e; }
    if(!info) assert(!exists && i===parts.length-1,'Missing task-local file');
    else { assert(!info.isSymbolicLink() && equalPath(fs.realpathSync(current),current),'Task-local paths may not traverse links'); assert(i===parts.length-1 ? info.isFile() && info.nlink===1 : info.isDirectory(),'Expected ordinary unlinked task-local file/directory'); }
  } return {file:parts.join('/'),absolute:current};
}
function stableFile(file,limit=MAX_BYTES) {
  const before=fs.lstatSync(file); assert(before.isFile() && !before.isSymbolicLink() && before.nlink===1 && before.size<=limit && equalPath(fs.realpathSync(file),file),'Unsafe, linked or oversized file'); const fd=fs.openSync(file,'r');
  try { const opened=fs.fstatSync(fd); assert(opened.ino===before.ino && opened.dev===before.dev && opened.nlink===1,'File changed while opening'); const bytes=fs.readFileSync(fd),after=fs.lstatSync(file),final=fs.fstatSync(fd);
    assert(bytes.length<=limit && after.ino===opened.ino && after.dev===opened.dev && after.size===opened.size && after.mtimeMs===opened.mtimeMs && final.mtimeMs===opened.mtimeMs && after.nlink===1 && !after.isSymbolicLink(),'File changed while reading');
    const text=bytes.toString('utf8'); assert(Buffer.from(text,'utf8').equals(bytes),'File must use valid UTF-8'); return {text:text.replace(/^\ufeff/,''),hash:hash(bytes),info:after};
  } finally { fs.closeSync(fd); }
}
function context(input) { const d=directory(input); stableFile(local(d,'task.json').absolute); const value=require('./opc-state.cjs').readTask(d); assert(value && value.task && typeof value.task.id==='string' && typeof value.task.projectPath==='string','Unsupported readTask result'); return {directory:d,task:value.task}; }
function json(d,input) { const p=local(d,input),saved=stableFile(p.absolute); return {...saved,file:p.file,value:JSON.parse(saved.text)}; }
function sourceSnapshot(d,source) {
  keys(source,['file','startLine','endLine'],'source'); const p=local(d,source.file);
  assert(![FILE,'task.json','roster.json','quality.json','plan-review.json','collaboration.json'].includes(p.file.toLowerCase()) && !path.basename(p.file).toLowerCase().startsWith('.opc-'),'Source must be an actual public report, not internal or derived state');
  assert(Number.isSafeInteger(source.startLine) && Number.isSafeInteger(source.endLine) && source.startLine>0 && source.endLine>=source.startLine,'Invalid source line range');
  const saved=stableFile(p.absolute),lines=saved.text.replace(/\r\n?/g,'\n').split('\n'); assert(source.endLine<=lines.length,'Source line range exceeds file'); const text=publicText(lines.slice(source.startLine-1,source.endLine).join('\n'));
  return {file:p.file,startLine:source.startLine,endLine:source.endLine,fileHash:saved.hash,fragmentHash:hash(text),text};
}
function specValid(spec,standalone=false) {
  keys(spec,standalone ? ['id','phase','kind','origin','agentId','hostAgentId','name','role','public','identitySource','text'] : ['id','phase','kind','origin','agentId','hostAgentId','name','role','public','identitySource','source'],'relay spec');
  assert(ID.test(spec.id||''),'Invalid speech id'); assert(['host','member'].includes(spec.origin),'origin must be host or member'); assert(KINDS.has(spec.kind),'Invalid speech kind'); assert(PHASES.has(spec.phase) || (standalone && spec.phase===undefined),'Invalid speech phase');
  string(spec.agentId,'actual agent id'); displayName(spec.name); assert(Object.hasOwn(ROLES,spec.role),'Invalid role'); assert(spec.public===true,'Only explicitly public speech is accepted'); assert(spec.identitySource===undefined || ['reported','roster'].includes(spec.identitySource),'Invalid identitySource');
  if(spec.origin==='host') { string(spec.hostAgentId,'actual host agent id'); assert(spec.hostAgentId===spec.agentId && spec.role==='director','Host speech must use the explicitly supplied actual host ID and director role'); }
  else { assert(MEMBER_KINDS.has(spec.kind),'Host progress/opening/summary/answer must not be disguised as member speech'); assert(spec.hostAgentId===undefined,'Member speech may not declare a host identity'); }
  if(standalone) { assert(spec.origin==='host','Task-free formatting is only for the host own statements'); publicText(spec.text); } return spec;
}
function roster(ctx) {
  const p=local(ctx.directory,'roster.json',false); if(!fs.existsSync(p.absolute)) return null; const saved=json(ctx.directory,'roster.json'),r=saved.value;
  assert(r && r.schemaVersion===1 && r.taskId===ctx.task.id && Array.isArray(r.members),'Invalid or mismatched roster'); const ids=new Set(),names=new Set();
  for(const m of r.members) { string(m.actualAgentId,'roster agent id'); displayName(m.displayName); assert(Array.isArray(m.roles) && m.roles.length && m.roles.every(x=>Object.hasOwn(ROLES,x)) && !ids.has(m.actualAgentId) && !names.has(m.displayName),'Invalid or duplicate roster identity'); ids.add(m.actualAgentId); names.add(m.displayName); } return {value:r,hash:saved.hash};
}
function identity(ctx,spec,current) {
  if(current) { const m=current.value.members.find(x=>x.actualAgentId===spec.agentId); assert(m && m.displayName===spec.name && m.roles.includes(spec.role),'Speech identity does not match task roster'); return {kind:'roster',rosterHash:current.hash,authenticated:false}; }
  assert(spec.identitySource==='reported','Without roster.json explicitly set identitySource to reported for the real context mapping'); return {kind:'reported',rosterHash:null,authenticated:false};
}
function base(e) { return {id:e.id,phase:e.phase,kind:e.kind,origin:e.origin,agentId:e.agentId,hostAgentId:e.hostAgentId,name:e.name,role:e.role,public:true,identitySource:e.identitySource,source:e.source,identity:e.identity}; }
function validateLedger(ctx,q) {
  keys(q,['schemaVersion','taskId','projectPath','hostAgentId','createdAt','updatedAt','entries'],'relay ledger'); assert(q.schemaVersion===1 && q.taskId===ctx.task.id && typeof q.projectPath==='string' && equalPath(q.projectPath,ctx.task.projectPath) && iso(q.createdAt) && iso(q.updatedAt) && Array.isArray(q.entries) && q.entries.length<=2000,'Invalid relay schema, task binding or timestamps'); if(q.hostAgentId!==null) string(q.hostAgentId,'recorded host id');
  const ids=new Set(),agents=new Map(),names=new Map();
  for(const e of q.entries) {
    keys(e,['id','phase','kind','origin','agentId','hostAgentId','name','role','public','identitySource','source','identity','recordHash','createdAt','status','acknowledgement'],'relay entry');
    const original={...base(e),source:{file:e.source&&e.source.file,startLine:e.source&&e.source.startLine,endLine:e.source&&e.source.endLine}}; delete original.identity; if(e.hostAgentId===null) delete original.hostAgentId; specValid(original); assert(e.public===true,'Stored speech is not explicitly public'); assert(!ids.has(e.id),'Duplicate immutable speech id'); ids.add(e.id);
    keys(e.source,['file','startLine','endLine','fileHash','fragmentHash'],'stored source'); assert(HASH.test(e.source.fileHash||'') && HASH.test(e.source.fragmentHash||'') && Number.isSafeInteger(e.source.startLine) && e.source.startLine>0 && Number.isSafeInteger(e.source.endLine) && e.source.endLine>=e.source.startLine,'Invalid stored source'); local(ctx.directory,e.source.file,false);
    keys(e.identity,['kind','rosterHash','authenticated'],'identity provenance'); assert(['roster','reported'].includes(e.identity.kind) && e.identity.authenticated===false && (e.identity.kind==='roster' ? HASH.test(e.identity.rosterHash||'') : e.identity.rosterHash===null),'Invalid identity provenance');
    assert(!agents.has(e.agentId) || agents.get(e.agentId)===e.name,'An actual agent must retain the same task-local name'); assert(!names.has(e.name) || names.get(e.name)===e.agentId,'A display name may not identify different agents'); agents.set(e.agentId,e.name); names.set(e.name,e.agentId);
    if(e.origin==='host') assert(q.hostAgentId===e.agentId,'Recorded host identity changed'); else assert(q.hostAgentId===null || q.hostAgentId!==e.agentId,'The host may not be disguised as a member');
    assert(HASH.test(e.recordHash||'') && hash(JSON.stringify(base(e)))===e.recordHash && iso(e.createdAt),'Invalid immutable record hash or timestamp'); assert(['pending','host-registered'].includes(e.status),'Invalid relay status');
    if(e.status==='pending') assert(e.acknowledgement===null,'Pending speech may not contain acknowledgement'); else { keys(e.acknowledgement,['renderHash','messageId','registeredAt','deliveryProof'],'acknowledgement'); assert(HASH.test(e.acknowledgement.renderHash||'') && iso(e.acknowledgement.registeredAt) && e.acknowledgement.deliveryProof===false,'Invalid host registration'); if(e.acknowledgement.messageId!==null) string(e.acknowledgement.messageId,'actual host message id',1024); }
  } return q;
}
function readLedger(ctx) { const p=local(ctx.directory,FILE,false); if(!fs.existsSync(p.absolute)) return {value:null,raw:null,info:null}; const saved=json(ctx.directory,FILE); return {value:validateLedger(ctx,saved.value),raw:saved.text,info:saved.info}; }
function empty(ctx) { const now=new Date().toISOString(); return {schemaVersion:1,taskId:ctx.task.id,projectPath:ctx.task.projectPath,hostAgentId:null,createdAt:now,updatedAt:now,entries:[]}; }
function fresh(ctx,e) { const current=sourceSnapshot(ctx.directory,{file:e.source.file,startLine:e.source.startLine,endLine:e.source.endLine}); assert(current.fileHash===e.source.fileHash && current.fragmentHash===e.source.fragmentHash,'Public source is stale; append a new speech ID and source version'); const r=roster(ctx); assert(e.identity.kind!=='roster' || r,'Recorded identity roster is missing'); identity(ctx,e,r); return current.text; }
function formatted(spec,text) {
  const title=(spec.origin==='member'?'主持人转播':'主持人播报')+'｜'+spec.name+'·'+ROLES[spec.role]+'·'+spec.id;
  // Add only the outer quote marker. Public source Markdown, nested quotes,
  // code fences and indentation remain literal and retain their semantics.
  const quoted=text.split('\n').map(line=>'> '+line).join('\n');
  const markdown=title+'\n\n'+quoted+'\n'; return {markdown,renderHash:hash(markdown)};
}
function atomic(ctx,saved,q,verify) {
  validateLedger(ctx,q); const output=JSON.stringify(q,null,2)+'\n'; assert(Buffer.byteLength(output)<=MAX_BYTES,'Relay ledger exceeds 2 MiB; preserve history rather than deleting it'); const temp=path.join(ctx.directory,'.opc-relay-'+crypto.randomBytes(12).toString('hex')+'.tmp');
  try { fs.writeFileSync(temp,output,{flag:'wx',mode:0o600}); const latest=readLedger(ctx); assert(latest.raw===saved.raw && (!saved.info || (latest.info.ino===saved.info.ino && latest.info.dev===saved.info.dev)),'relay.json changed outside its writer lock'); verify(); local(ctx.directory,FILE,false); fs.renameSync(temp,path.join(ctx.directory,FILE)); } finally { if(fs.existsSync(temp)) fs.unlinkSync(temp); }
}
function record(taskDir,options) {
  const ctx=context(taskDir); keys(options,['spec'],'record options'); const specPath=local(ctx.directory,options.spec); assert(specPath.file.toLowerCase()!==FILE && !path.basename(specPath.file).toLowerCase().startsWith('.opc-'),'Reserved relay spec path'); const release=locks.acquire(ctx.directory,LOCK,{purpose:'record public relay source',waitMs:10000});
  try { const savedSpec=json(ctx.directory,specPath.file),spec=specValid(savedSpec.value),source=sourceSnapshot(ctx.directory,spec.source),proof=identity(ctx,spec,roster(ctx)),saved=readLedger(ctx),q=saved.value||empty(ctx);
    const e={id:spec.id,phase:spec.phase,kind:spec.kind,origin:spec.origin,agentId:spec.agentId,hostAgentId:spec.hostAgentId||null,name:spec.name,role:spec.role,public:true,identitySource:spec.identitySource||'roster',source:{file:source.file,startLine:source.startLine,endLine:source.endLine,fileHash:source.fileHash,fragmentHash:source.fragmentHash},identity:proof}; e.recordHash=hash(JSON.stringify(base(e)));
    const old=q.entries.find(x=>x.id===e.id); if(old) { const comparable=value=>{const b=base(value);delete b.identity;return hash(JSON.stringify(b));}; assert(comparable(old)===comparable(e),'Speech ID already exists with different content/source; append a new ID'); fresh(ctx,old); return {action:'unchanged',id:old.id,status:old.status,deliveryProof:false}; }
    if(e.origin==='host') { assert(q.hostAgentId===null || q.hostAgentId===e.agentId,'Task host identity is already fixed'); q.hostAgentId=e.agentId; }
    Object.assign(e,{createdAt:new Date().toISOString(),status:'pending',acknowledgement:null}); q.entries.push(e); q.updatedAt=new Date().toISOString(); atomic(ctx,saved,q,()=>{assert(json(ctx.directory,specPath.file).hash===savedSpec.hash,'Relay spec changed before commit');fresh(ctx,e);});
    return {action:'recorded',id:e.id,status:e.status,identitySource:proof.kind,deliveryProof:false};
  } finally { release(); }
}
function render(taskDir,options) { keys(options,['id'],'render options'); assert(ID.test(options.id||''),'Invalid speech id'); const ctx=context(taskDir),q=readLedger(ctx).value,e=q&&q.entries.find(x=>x.id===options.id); assert(e,'Speech is not recorded'); return {id:e.id,origin:e.origin,name:e.name,role:e.role,status:e.status,identitySource:e.identity.kind,...formatted(e,fresh(ctx,e)),deliveryProof:false,notice:'Read-only rendering; host registration is not client delivery proof'}; }
function markRelayed(taskDir,options) {
  keys(options,['id','renderHash','messageId'],'mark-relayed options'); assert(ID.test(options.id||'') && HASH.test(options.renderHash||''),'An ID and exact render hash are required'); if(options.messageId!==undefined) string(options.messageId,'actual host message id',1024); const ctx=context(taskDir),release=locks.acquire(ctx.directory,LOCK,{purpose:'register host relay declaration',waitMs:10000});
  try { const saved=readLedger(ctx),q=saved.value,e=q&&q.entries.find(x=>x.id===options.id); assert(e,'Speech is not recorded'); assert(formatted(e,fresh(ctx,e)).renderHash===options.renderHash,'Render hash does not match current public source');
    if(e.acknowledgement) { assert(e.acknowledgement.renderHash===options.renderHash && e.acknowledgement.messageId===(options.messageId||null),'Host registration already exists with different evidence'); return {action:'unchanged',id:e.id,status:e.status,deliveryProof:false}; }
    e.status='host-registered'; e.acknowledgement={renderHash:options.renderHash,messageId:options.messageId||null,registeredAt:new Date().toISOString(),deliveryProof:false}; q.updatedAt=new Date().toISOString(); atomic(ctx,saved,q,()=>assert(formatted(e,fresh(ctx,e)).renderHash===options.renderHash,'Public source changed before host registration'));
    return {action:'host-registered',id:e.id,status:e.status,deliveryProof:false,notice:'Host declaration only; not proof of client display, delivery or user receipt'};
  } finally { release(); }
}
function show(taskDir) { const ctx=context(taskDir),q=readLedger(ctx).value,entries=q?q.entries.map(e=>{let error=null;try{const text=fresh(ctx,e);if(e.acknowledgement)assert(formatted(e,text).renderHash===e.acknowledgement.renderHash,'Registered rendering is stale');}catch(value){error=value.message;}return {...e,fresh:error===null,error};}):[];return {action:'read',exists:Boolean(q),taskId:ctx.task.id,hostAgentId:q?q.hostAgentId:null,entries,pending:entries.filter(e=>e.status==='pending').map(e=>e.id),registered:entries.filter(e=>e.status==='host-registered').map(e=>e.id),stale:entries.filter(e=>!e.fresh).map(e=>e.id),deliveryProof:false}; }
function check(taskDir) { const shown=show(taskDir),errors=[];if(!shown.exists)errors.push('No relay ledger exists');for(const e of shown.entries){if(!e.fresh)errors.push(e.id+': '+e.error);if(e.status==='pending')errors.push(e.id+': host has not registered relay');}return {...shown,action:'checked',passed:errors.length===0&&shown.entries.length>0,errors,notice:'Presentation bookkeeping only; not a business approval or quality gate'}; }
function formatHost(spec) { specValid(spec,true);assert(spec.identitySource==='reported','Task-free identity must be explicitly reported, not authenticated');return {id:spec.id,origin:'host',identitySource:'reported',...formatted(spec,publicText(spec.text)),deliveryProof:false,notice:'Pure formatting: no task, ledger, source registration or delivery proof is created'}; }
function parse(args,allowed) { const value={};for(let i=0;i<args.length;i+=2){assert(allowed.includes(args[i])&&args[i+1]&&!Object.hasOwn(value,args[i]),'Unknown, duplicate or missing argument');value[args[i]]=args[i+1];}return value; }
function main(argv) {
  const command=argv[0];if(!command||['--help','-h'].includes(command)){console.log('opc-relay.cjs record <taskDir> --spec <task-local.json> | render <taskDir> --id <id> [--format json|markdown] | mark-relayed <taskDir> --id <id> --render-hash <hash> [--message-id <actual-id>] | show|check <taskDir> | format --spec <local-host.json> [--format json|markdown]');return;}
  let result,format='json';
  if(command==='format'){const o=parse(argv.slice(1),['--spec','--format']);assert(o['--spec'],'--spec required');result=formatHost(JSON.parse(stableFile(platformPaths.resolve(o['--spec']),MAX_TEXT+8192).text));format=o['--format']||format;}
  else {assert(['record','render','mark-relayed','show','check'].includes(command)&&argv[1],'Supported command and task directory required');
    if(command==='record'){const o=parse(argv.slice(2),['--spec']);result=record(argv[1],{spec:o['--spec']});}
    if(command==='render'){const o=parse(argv.slice(2),['--id','--format']);result=render(argv[1],{id:o['--id']});format=o['--format']||format;}
    if(command==='mark-relayed'){const o=parse(argv.slice(2),['--id','--render-hash','--message-id']);result=markRelayed(argv[1],{id:o['--id'],renderHash:o['--render-hash'],...(o['--message-id']===undefined?{}:{messageId:o['--message-id']})});}
    if(command==='show'||command==='check'){assert(argv.length===2,'show/check accept only task directory');result=command==='show'?show(argv[1]):check(argv[1]);}
  }
  assert(['json','markdown'].includes(format)&&(format!=='markdown'||typeof result.markdown==='string'),'Unsupported output format');process.stdout.write(format==='markdown'?result.markdown:JSON.stringify(result,null,2)+'\n');if(command==='check'&&!result.passed)process.exitCode=1;return result;
}
module.exports={record,render,markRelayed,show,check,formatHost,main,ROLES};
if(require.main===module){try{main(process.argv.slice(2));}catch(e){process.stderr.write('opc-relay: '+e.message+'\n');process.exitCode=1;}}
