#!/usr/bin/env node
'use strict';
const platformPaths = require('./opc-paths.cjs');
// Public collaboration records only. Never launches agents or approves a plan.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const state = require('./opc-state.cjs');
const FILE = 'collaboration.json', BOARD = '团队看板.md', OPTIONS = '方案对比.md', LOCK = '.opc-visibility.lock';
const RESERVED = new Set([FILE, BOARD, OPTIONS, LOCK]);
const MAX_LEDGER_BYTES = 2 * 1024 * 1024;
const ROLES = {director:'交付负责人',product:'产品',architect:'架构',engineer:'工程',qa:'QA',delivery:'交付验收'};
const TYPES = new Set(['assignment','report','question','response','decision','progress','test','acceptance']);
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/, HASH = /^[a-f0-9]{64}$/;
function assert(ok, message) { if (!ok) throw new Error(message); }
function object(x) { return x && typeof x === 'object' && !Array.isArray(x); }
function str(x, name, max = 2000) { assert(typeof x === 'string' && x.trim() && x.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(x), 'Invalid ' + name); return x.trim(); }
function keys(x, allowed, name) { assert(object(x), name + ' must be an object'); for (const k of Object.keys(x)) assert(allowed.includes(k), 'Unknown ' + name + ' field: ' + k); }
function digest(bytes) { return crypto.createHash('sha256').update(bytes).digest('hex'); }
function iso(x) { return typeof x === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(x) && Number.isFinite(Date.parse(x)); }
function equalPath(a,b) { return platformPaths.same(a, b); }
function context(taskDir) {
  const ctx = state.readTask(taskDir);
  assert(!fs.lstatSync(ctx.directory).isSymbolicLink() && equalPath(fs.realpathSync(ctx.directory), ctx.directory), 'Task directory may not be a symbolic link');
  return ctx;
}
function safe(ctx, input, mustExist = true) {
  str(input, 'task-local path', 1000);
  assert(!path.isAbsolute(input) && !path.win32.isAbsolute(input), 'Path must be task-relative');
  const parts = input.replace(/\\/g, '/').split('/');
  assert(parts.every(p => p && p !== '.' && p !== '..' && !p.includes(':')), 'Invalid task-local path');
  const relative = parts.join('/'); let current = ctx.directory;
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]);
    let info; try { info=fs.lstatSync(current); } catch(e) { if(e.code!=='ENOENT') throw e; }
    if (!info) assert(!mustExist && i === parts.length - 1, 'Missing task-local file: ' + relative);
    else {
      assert(!info.isSymbolicLink(), 'Symbolic link is not allowed');
      assert(i === parts.length - 1 ? info.isFile() : info.isDirectory(), 'Expected real file/directory: ' + relative);
    }
  }
  return {file:relative, absolute:current};
}
function bytes(ctx, input, max = 2 * 1024 * 1024) { const p=safe(ctx,input); assert(fs.statSync(p.absolute).size<=max,'File too large: '+p.file); return {...p,data:fs.readFileSync(p.absolute)}; }
function json(ctx, input) { const p=bytes(ctx,input); return {...p,value:JSON.parse(p.data.toString('utf8').replace(/^\uFEFF/,''))}; }
function actor(x) {
  keys(x,['kind','id','independence'],'actor');
  assert(['main','subagent','user'].includes(x.kind),'Invalid actor kind');
  assert(['independent','shared-context','not-applicable'].includes(x.independence),'Invalid independence');
  assert(x.kind==='subagent'||x.independence==='not-applicable','Only a real subagent can be recorded as independent/shared-context');
  return {kind:x.kind,id:str(x.id,'actor id',300),independence:x.independence};
}
function snapshots(ctx, files) {
  assert(Array.isArray(files)&&files.length<=30,'evidence must be a list (at most 30 files)'); const seen=new Set();
  return files.map(f=>{
    const p=bytes(ctx,f); assert(!RESERVED.has(p.file),'Derived visibility files cannot be evidence');
    assert(p.data.toString('utf8').trim(),'Evidence is empty: '+f); assert(!seen.has(p.file),'Duplicate evidence path'); seen.add(p.file);
    return {file:p.file,hash:digest(p.data)};
  });
}
function validateSnapshot(x) { keys(x,['file','hash'],'snapshot');str(x.file,'snapshot file',1000);assert(HASH.test(x.hash),'Invalid evidence hash'); }
function validateLog(ctx,log) {
  keys(log,['schemaVersion','taskId','createdAt','updatedAt','events','optionSets'],'ledger');
  assert(log.schemaVersion===1&&log.taskId===ctx.task.id,'Invalid collaboration ledger identity/schema');
  assert(iso(log.createdAt)&&iso(log.updatedAt),'Invalid ledger timestamps');
  assert(Array.isArray(log.events)&&Array.isArray(log.optionSets),'Invalid ledger collections'); const seen=new Set();
  for(const e of log.events) {
    keys(e,['id','type','role','actor','summary','stance','status','relatedTo','evidence','createdAt'],'event');
    assert(typeof e.id==='string'&&ID.test(e.id)&&!seen.has(e.id),'Invalid/duplicate event id'); assert(TYPES.has(e.type)&&Object.hasOwn(ROLES,e.role),'Invalid event type/role');
    actor(e.actor);str(e.summary,'summary');
    assert(e.stance===null||['support','concern','oppose','neutral'].includes(e.stance),'Invalid stance');
    assert(e.status===null||['queued','running','completed','blocked'].includes(e.status),'Invalid event status');
    assert(e.relatedTo===null||seen.has(e.relatedTo),'relatedTo must reference an earlier event');
    assert(e.type!=='response'||e.relatedTo!==null,'Response needs relatedTo');
    assert(Array.isArray(e.evidence)&&(['assignment','progress'].includes(e.type)||e.evidence.length>0),'Public conclusions require evidence');
    e.evidence.forEach(validateSnapshot);assert(iso(e.createdAt),'Invalid event timestamp');seen.add(e.id);
  }
  const optionIds=new Set();
  for(const o of log.optionSets) {
    keys(o,['id','actor','proposal','alternatives','recommended','rationale','unresolved','createdAt'],'option set');
    assert(typeof o.id==='string'&&ID.test(o.id)&&!optionIds.has(o.id),'Invalid/duplicate option-set id');optionIds.add(o.id);actor(o.actor);
    keys(o.proposal,['file','hash','version'],'proposal');validateSnapshot({file:o.proposal.file,hash:o.proposal.hash});
    assert(Number.isSafeInteger(o.proposal.version)&&o.proposal.version>0,'Options require a submitted plan');
    assert(Array.isArray(o.alternatives)&&o.alternatives.length>=1&&o.alternatives.length<=6,'Expected 1-6 genuine alternatives');const ids=new Set();
    for(const a of o.alternatives) {
      keys(a,['id','title','benefits','effort','risks','feasibility','evidence'],'alternative');
      assert(typeof a.id==='string'&&ID.test(a.id)&&!ids.has(a.id),'Invalid/duplicate alternative id');ids.add(a.id);
      for(const k of ['title','benefits','effort','risks','feasibility'])str(a[k],k);
      assert(Array.isArray(a.evidence)&&a.evidence.length>0,'Alternative requires evidence');a.evidence.forEach(validateSnapshot);
    }
    assert(typeof o.recommended==='string'&&ids.has(o.recommended),'Recommended option must exist');str(o.rationale,'rationale');
    assert(Array.isArray(o.unresolved)&&o.unresolved.length<=20,'Invalid unresolved list');o.unresolved.forEach(x=>str(x,'unresolved item'));assert(iso(o.createdAt),'Invalid option timestamp');
  }
  return log;
}
function readLog(ctx) { const p=safe(ctx,FILE,false);return fs.existsSync(p.absolute)?validateLog(ctx,json(ctx,FILE).value):null; }
function fresh(ctx,s) {try{return digest(bytes(ctx,s.file).data)===s.hash;}catch(_){return false;}}
function plan(ctx) {const a=ctx.task.approval;if(!a||!a.planFile||!a.planVersion)return null;return {file:a.planFile,hash:a.planHash,version:a.planVersion,current:fresh(ctx,{file:a.planFile,hash:a.planHash})};}
function optionFresh(ctx,o) {const p=plan(ctx);return Boolean(p&&p.current&&p.file===o.proposal.file&&p.hash===o.proposal.hash&&p.version===o.proposal.version&&o.alternatives.every(a=>a.evidence.every(s=>fresh(ctx,s))));}
function md(x) {return String(x).replace(/\\/g,'\\\\').replace(/[\r\n]+/g,' / ').replace(/([\x60*_[\]<>|])/g,'\\$1');}
function link(s) {return '['+md(s.file)+'](./'+s.file.split('/').map(x=>encodeURIComponent(x).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())).join('/')+')';}
function links(ctx,list) {return list.length?list.map(s=>link(s)+(fresh(ctx,s)?'':' **[已变更/缺失]**')).join('、'):'—';}
function board(ctx,log) {
  const a=ctx.task.approval,p=plan(ctx),current=state.approvalCurrent(ctx.task,ctx.directory);
  const approval=ctx.task.mode&&ctx.task.mode!=='build'?'分析任务，无实施审批':current?'当前版本已获明确批准':a&&a.status==='approved'?'旧批准已失效，需当前版本拍板':'待老板明确拍板（若尚未提交方案，先完成论证）';
  const out=['# 团队看板 · '+md(ctx.task.title),'','> 最近记录快照，非实时进程监控。只展示实际公开结论、依据与决策；岗位名称和登记的代理 ID 不构成身份或独立性认证。','','- 视图生成时间：'+new Date().toISOString()+'（不是任务更新时间）','- 任务：'+md(ctx.task.id),'- 任务记录：'+ctx.task.updatedAt+'；阶段：'+ctx.task.phase+'；状态：'+ctx.task.status,'- 协作记录：'+(log?log.updatedAt:'尚无记录'),'- 方案：'+(p?'v'+p.version+'，'+(p.current?'摘要匹配':'文件已变更/缺失'):'尚未提交'),'- 拍板：'+approval,'','## 岗位与最近事实','','| 岗位 | 最近记录 | 实际执行者 / 上下文独立性 | 公开摘要 |','| --- | --- | --- | --- |'];
  for(const [role,label]of Object.entries(ROLES)) {
    const e=log&&log.events.filter(x=>x.role===role).at(-1);
    out.push('| '+label+' | '+(e?md((e.status||e.type)+' · '+e.createdAt):'尚未记录')+' | '+(e?md(e.actor.kind+': '+e.actor.id+' / '+e.actor.independence):'—')+' | '+(e?md(e.summary):'无来源，不推断已派工')+' |');
  }
  out.push('','## 决策与方案','','[方案对比](./'+encodeURIComponent(OPTIONS)+')');const last=log&&log.optionSets.at(-1);
  out.push(last?'- 最新比较：'+md(last.id)+'；'+(optionFresh(ctx,last)?'当前依据匹配':'**比较依据已过期，需复核**')+'；推荐：'+md(last.recommended):'- 尚无方案比较记录。');
  out.push('- 看板记录的 decision 仅表示论证结论，不能代替真实用户批准。','','## 讨论与执行时间线','');
  if(!log||!log.events.length)out.push('尚无事件。团队未实际执行的活动不会自动生成。');
  for(const e of log?log.events:[])out.push('### '+md(e.id)+' · '+ROLES[e.role]+' · '+e.type,'',e.createdAt+' · '+md(e.actor.id)+' · '+e.actor.independence+(e.stance?' · 立场 '+e.stance:'')+(e.status?' · 记录状态 '+e.status:'')+(e.relatedTo?' · 关联 '+md(e.relatedTo):''),'',md(e.summary),'','依据：'+links(ctx,e.evidence),'');
  return out.join('\n')+'\n';
}
function optionsView(ctx,log) {
  const out=['# 方案对比 · '+md(ctx.task.title),'','> 保留每次比较与推荐的历史。比较记录不能批准方案；成本、工期和可行性只填写有依据的结论，不确定项明确标记。',''];
  if(!log||!log.optionSets.length)out.push('尚无方案比较。先形成真实评估并提交方案，不为凑选项编造替代方案。');
  for(const o of log?log.optionSets:[]) {
    out.push('## '+md(o.id)+' · 方案 v'+o.proposal.version,'',o.createdAt+' · '+md(o.actor.id)+' · '+(optionFresh(ctx,o)?'当前依据匹配':'**历史/已过期，勿据此实施**'),'','方案来源：'+link(o.proposal),'','| 选项 | 收益与范围 | 投入/依赖 | 风险 | 可行性 | 证据 |','| --- | --- | --- | --- | --- | --- |');
    for(const a of o.alternatives)out.push('| '+md(a.id+' · '+a.title)+(a.id===o.recommended?' **[推荐]**':'')+' | '+md(a.benefits)+' | '+md(a.effort)+' | '+md(a.risks)+' | '+md(a.feasibility)+' | '+links(ctx,a.evidence)+' |');
    out.push('','推荐依据：'+md(o.rationale),'','未决事项：'+(o.unresolved.length?o.unresolved.map(md).join('；'):'无已记录的业务未决项（不代表用户已批准）'),'');
  }
  return out.join('\n')+'\n';
}
function atomic(ctx,name,contents) {
  const p=safe(ctx,name,false),temp=path.join(ctx.directory,'.opc-visibility-'+crypto.randomBytes(8).toString('hex')+'.tmp');
  try{fs.writeFileSync(temp,contents,{flag:'wx'});fs.renameSync(temp,p.absolute);}finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}
}
function saveLedger(ctx,log) {
  const text=JSON.stringify(log,null,2)+'\n';
  assert(Buffer.byteLength(text,'utf8')<=MAX_LEDGER_BYTES,'Collaboration ledger exceeds 2 MiB; preserve and explicitly archive records before adding more');
  atomic(ctx,FILE,text);
}
function render(ctx,log) {safe(ctx,BOARD,false);safe(ctx,OPTIONS,false);atomic(ctx,BOARD,board(ctx,log));atomic(ctx,OPTIONS,optionsView(ctx,log));}
function lock(ctx,fn) {
  safe(ctx,LOCK,false);const release=require('./opc-lock.cjs').acquire(ctx.directory,LOCK,{purpose:'collaboration update'});
  try{return fn();}finally{release();}
}
function empty(ctx) {const now=new Date().toISOString();return {schemaVersion:1,taskId:ctx.task.id,createdAt:now,updatedAt:now,events:[],optionSets:[]};}
function spec(ctx,file) {assert(!RESERVED.has(file),'Reserved spec path');return json(ctx,file).value;}
function eventFrom(ctx,s) {
  keys(s,['id','type','role','actor','summary','stance','status','relatedTo','evidence'],'event spec');
  return {id:s.id,type:s.type,role:s.role,actor:actor(s.actor),summary:str(s.summary,'summary'),stance:s.stance??null,status:s.status??null,relatedTo:s.relatedTo??null,evidence:snapshots(ctx,s.evidence||[])};
}
function optionsFrom(ctx,s) {
  keys(s,['id','actor','alternatives','recommended','rationale','unresolved'],'option spec');const p=plan(ctx);assert(p&&p.current,'Submit the current proposal before recording options');assert(Array.isArray(s.alternatives),'alternatives must be a list');
  return {id:s.id,actor:actor(s.actor),proposal:{file:p.file,hash:p.hash,version:p.version},alternatives:s.alternatives.map(a=>{keys(a,['id','title','benefits','effort','risks','feasibility','evidence'],'alternative spec');return {...a,evidence:snapshots(ctx,a.evidence)};}),recommended:s.recommended,rationale:s.rationale,unresolved:s.unresolved||[]};
}
function run(command,taskDir,args={}) {
  assert(['init','record','set-options','render','show'].includes(command),'Unknown visibility command');const ctx=context(taskDir);
  if(command==='show') {keys(args,['view'],'arguments');const log=readLog(ctx),view=args.view||'board';assert(['board','options','events'].includes(view),'Invalid view');return view==='board'?board(ctx,log):view==='options'?optionsView(ctx,log):JSON.stringify(log,null,2)+'\n';}
  return lock(ctx,()=>{
    let log=readLog(ctx);
    if(command==='render'){keys(args,[],'arguments');render(ctx,log);return {action:'rendered',taskDir:ctx.directory};}
    if(command==='init'){keys(args,[],'arguments');if(log)return {action:'unchanged',taskDir:ctx.directory};log=empty(ctx);safe(ctx,BOARD,false);safe(ctx,OPTIONS,false);saveLedger(ctx,log);render(ctx,log);return {action:'initialized',taskDir:ctx.directory};}
    keys(args,['spec'],'arguments');const s=spec(ctx,args.spec);log=log||empty(ctx);const isEvent=command==='record',candidate=isEvent?eventFrom(ctx,s):optionsFrom(ctx,s),collection=isEvent?log.events:log.optionSets,existing=collection.find(x=>x.id===candidate.id);
    if(existing){const {createdAt,...old}=existing;assert(JSON.stringify(old)===JSON.stringify(candidate),'ID already exists with different content; append a new ID');return {action:'unchanged',id:candidate.id};}
    const now=new Date().toISOString();collection.push({...candidate,createdAt:now});log.updatedAt=now;validateLog(ctx,log);safe(ctx,BOARD,false);safe(ctx,OPTIONS,false);saveLedger(ctx,log);render(ctx,log);return {action:'recorded',id:candidate.id,taskDir:ctx.directory};
  });
}
function main(argv) {
  const [command,taskDir,...rest]=argv;assert(taskDir,'Usage: opc-visibility <init|record|set-options|render|show> <taskDir> [--spec task-local.json | --view board|options|events]');const args={};
  for(let i=0;i<rest.length;i+=2){assert(['--spec','--view'].includes(rest[i])&&rest[i+1]&&!Object.hasOwn(args,rest[i].slice(2)),'Invalid/duplicate option');args[rest[i].slice(2)]=rest[i+1];}
  const result=run(command,taskDir,args);process.stdout.write(typeof result==='string'?result:JSON.stringify(result,null,2)+'\n');return result;
}
module.exports={run,main};
if(require.main===module){try{main(process.argv.slice(2));}catch(e){process.stderr.write('opc-visibility: '+e.message+'\n');process.exitCode=1;}}
