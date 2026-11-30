'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process'),crypto=require('node:crypto');
const scripts=path.resolve(__dirname,'../../plugins/opc-team/skills/opc-team/scripts');
const relay=require(path.join(scripts,'opc-relay.cjs')),state=require(path.join(scripts,'opc-state.cjs'));
const temporary=fs.realpathSync(os.tmpdir());
const root=fs.mkdtempSync(path.join(temporary,'opc-relay-'));let sequence=0;
test.after(()=>{assert.equal(path.dirname(root),temporary);assert.ok(path.basename(root).startsWith('opc-relay-'));fs.rmSync(root,{recursive:true,force:true});});
function fixture(){const p=path.join(root,'project 项目 '+(++sequence));fs.mkdirSync(p);const result=state.initTask(p,{'--id':'relay-demo','--title':'Relay fixture','--goal':'Actual public Markdown provenance','--mode':'review'});return {p,d:result.taskDir};}
function spec(overrides={}){return {id:'M-Q01',phase:'qa',kind:'recheck',origin:'member',agentId:'runtime-qa-001',name:'方知林',role:'qa',public:true,identitySource:'reported',source:{file:'public.txt',startLine:2,endLine:5},...overrides};}
function source(d,text='私有上下文，不选取\r\n我已复验超时边界。\r\n  保留相对缩进。\r\n\r\n下一步核对真实入口。\r\n附录'){fs.writeFileSync(path.join(d,'public.txt'),text);}
function record(d,value=spec(),file='record.json'){fs.writeFileSync(path.join(d,file),JSON.stringify(value));return relay.record(d,{spec:file});}
function ledger(d){return JSON.parse(fs.readFileSync(path.join(d,'relay.json'),'utf8'));}
function snapshot(d){const result={};function visit(current,prefix){for(const name of fs.readdirSync(current).sort()){const file=path.join(current,name),info=fs.lstatSync(file);if(info.isSymbolicLink()){result[prefix+name]={link:fs.readlinkSync(file)};}else if(info.isDirectory())visit(file,prefix+name+'/');else result[prefix+name]={data:fs.readFileSync(file).toString('base64'),modified:info.mtimeMs};}}visit(d,'');return result;}
function host(overrides={}){return {id:'M-D01',kind:'progress',origin:'host',agentId:'runtime-main-001',hostAgentId:'runtime-main-001',name:'周谨',role:'director',public:true,identitySource:'reported',text:'正在运行回归。\n\n完成后核对原始证据。',...overrides};}
function run(args){return cp.spawnSync(process.execPath,[path.join(scripts,'opc-relay.cjs'),...args],{encoding:'utf8',windowsHide:true});}
test('task-free host opening, progress, summary and answers share the fixed blockquote layout without IO',()=>{
  const before=snapshot(root);
  for(const kind of ['opening','progress','summary','answer']){const result=relay.formatHost(host({kind}));assert.equal(result.markdown,'主持人播报｜周谨·交付负责人·M-D01\n\n> 正在运行回归。\n> \n> 完成后核对原始证据。\n');assert.equal(result.deliveryProof,false);assert.match(result.renderHash,/^[a-f0-9]{64}$/);}
  assert.deepEqual(snapshot(root),before);
});
test('member rendering binds the actual selected source, name, role, number and both source digests',()=>{
  const {p,d}=fixture();source(d);const core=fs.readFileSync(path.join(d,'task.json'),'utf8');
  assert.equal(record(d).status,'pending');const rendered=relay.render(d,{id:'M-Q01'});
  assert.equal(rendered.markdown,'主持人转播｜方知林·质量负责人·M-Q01\n\n> 我已复验超时边界。\n>   保留相对缩进。\n> \n> 下一步核对真实入口。\n');assert.ok(!rendered.markdown.includes('私有上下文'));assert.ok(!rendered.markdown.includes('附录'));
  const entry=ledger(d).entries[0],hash=value=>crypto.createHash('sha256').update(value).digest('hex');assert.equal(entry.source.fileHash,hash(fs.readFileSync(path.join(d,'public.txt'))));assert.equal(entry.source.fragmentHash,hash('我已复验超时边界。\n  保留相对缩进。\n\n下一步核对真实入口。'));assert.equal(entry.identity.kind,'reported');assert.equal(entry.identity.authenticated,false);assert.equal(Object.hasOwn(entry,'text'),false);assert.equal(fs.readFileSync(path.join(d,'task.json'),'utf8'),core);assert.ok(!fs.existsSync(path.join(d,'quality.json')));assert.ok(!fs.existsSync(path.join(p,'relay.json')));
});
test('code fences, operators, nested quotes and relative indentation remain exact public Markdown',()=>{
  const {d}=fixture(),fence=String.fromCharCode(96).repeat(3),text='> 原始嵌套引用\n\n'+fence+'js\nif (a < b && c > d) {\n  return "<&>";\n}\n'+fence+'\n    原有四空格缩进';source(d,text);
  record(d,spec({source:{file:'public.txt',startLine:1,endLine:8}}));const result=relay.render(d,{id:'M-Q01'});assert.equal(result.markdown,'主持人转播｜方知林·质量负责人·M-Q01\n\n'+text.split('\n').map(line=>'> '+line).join('\n')+'\n');assert.ok(!result.markdown.includes('&lt;'));
});
test('show and check on missing records are read only and never create a task ledger',()=>{
  const {p,d}=fixture(),before=snapshot(p);assert.equal(relay.show(d).exists,false);assert.equal(relay.check(d).passed,false);assert.throws(()=>relay.render(d,{id:'M-Q01'}),/not recorded/);assert.deepEqual(snapshot(p),before);
});
test('render, show and pending check never acknowledge or mutate any file',()=>{
  const {p,d}=fixture();source(d);record(d);const before=snapshot(p);assert.equal(relay.render(d,{id:'M-Q01'}).status,'pending');assert.deepEqual(relay.show(d).pending,['M-Q01']);assert.equal(relay.check(d).passed,false);assert.deepEqual(snapshot(p),before);
});
test('host registration requires the exact rendering, is idempotent and never claims client delivery',()=>{
  const {p,d}=fixture();source(d);record(d);const rendered=relay.render(d,{id:'M-Q01'}),before=snapshot(p);
  assert.throws(()=>relay.markRelayed(d,{id:'M-Q01',renderHash:'0'.repeat(64)}),/hash/);assert.deepEqual(snapshot(p),before);
  assert.equal(relay.markRelayed(d,{id:'M-Q01',renderHash:rendered.renderHash,messageId:'actual-message-001'}).status,'host-registered');assert.equal(relay.check(d).passed,true);const registered=snapshot(p);
  assert.equal(relay.markRelayed(d,{id:'M-Q01',renderHash:rendered.renderHash,messageId:'actual-message-001'}).action,'unchanged');assert.deepEqual(snapshot(p),registered);assert.equal(ledger(d).entries[0].acknowledgement.deliveryProof,false);assert.throws(()=>relay.markRelayed(d,{id:'M-Q01',renderHash:rendered.renderHash,messageId:'different-message'}),/different evidence/);
});
test('duplicate IDs preserve pending/registered records and conflicting content is rejected',()=>{
  const {d}=fixture();source(d);const value=spec();record(d,value);const before=fs.readFileSync(path.join(d,'relay.json'),'utf8'),mtime=fs.statSync(path.join(d,'relay.json')).mtimeMs;assert.equal(relay.record(d,{spec:'record.json'}).action,'unchanged');assert.equal(fs.readFileSync(path.join(d,'relay.json'),'utf8'),before);assert.equal(fs.statSync(path.join(d,'relay.json')).mtimeMs,mtime);
  assert.throws(()=>record(d,{...value,phase:'repair'}),/already exists/);assert.equal(fs.readFileSync(path.join(d,'relay.json'),'utf8'),before);
});
test('whole-source changes outside the chosen fragment still make rendering and registration stale',()=>{
  const {d}=fixture();source(d);record(d);const rendered=relay.render(d,{id:'M-Q01'});fs.appendFileSync(path.join(d,'public.txt'),'\nChanged appendix');
  assert.throws(()=>relay.render(d,{id:'M-Q01'}),/stale/);assert.throws(()=>relay.markRelayed(d,{id:'M-Q01',renderHash:rendered.renderHash}),/stale/);assert.deepEqual(relay.show(d).stale,['M-Q01']);assert.equal(relay.check(d).passed,false);assert.equal(ledger(d).entries[0].status,'pending');assert.throws(()=>record(d),/different content/);
  record(d,spec({id:'M-Q02'}),'second.json');assert.equal(relay.render(d,{id:'M-Q02'}).status,'pending');
});
test('a registered message retains history but no longer passes after its source changes or disappears',()=>{
  const {d}=fixture();source(d);record(d);const r=relay.render(d,{id:'M-Q01'});relay.markRelayed(d,{id:'M-Q01',renderHash:r.renderHash});fs.unlinkSync(path.join(d,'public.txt'));const shown=relay.show(d);assert.deepEqual(shown.registered,['M-Q01']);assert.deepEqual(shown.stale,['M-Q01']);assert.equal(relay.check(d).passed,false);
});
test('host progress uses the same task layout but a distinct origin and fixed explicit main agent',()=>{
  const {d}=fixture();source(d);const value=host();delete value.text;record(d,{...value,phase:'engineering',source:{file:'public.txt',startLine:2,endLine:3}});const r=relay.render(d,{id:'M-D01'});assert.match(r.markdown,/^主持人播报｜周谨·交付负责人·M-D01\n\n> /);assert.equal(ledger(d).hostAgentId,'runtime-main-001');
  assert.throws(()=>record(d,spec({agentId:'runtime-main-001',name:'周谨',id:'M-X01'}),'disguise.json'),/host may not be disguised/);
  assert.throws(()=>record(d,{...value,id:'M-D02',phase:'qa',agentId:'another-main',hostAgentId:'another-main',source:{file:'public.txt',startLine:2,endLine:3}},'another-host.json'),/host identity/);
});
test('ordinary host self-reports cannot be mislabeled as member speech or omit their true main-ID declaration',()=>{
  assert.throws(()=>relay.formatHost(host({origin:'member'})),/Host progress/);assert.throws(()=>relay.formatHost(host({hostAgentId:'different'})),/actual host/);assert.throws(()=>relay.formatHost(host({role:'qa'})),/director/);assert.throws(()=>relay.formatHost(host({public:false})),/public/);assert.throws(()=>relay.formatHost(host({identitySource:'roster'})),/reported/);
  const {d}=fixture();source(d);assert.throws(()=>record(d,spec({kind:'progress'})),/Host progress/);assert.throws(()=>record(d,{...spec(),text:'Invented body'}),/Unknown/);
});
test('names remain fixed per actual agent and cannot be reused for another agent',()=>{
  const {d}=fixture();source(d);record(d);assert.throws(()=>record(d,spec({id:'M-Q02',name:'林清舟'}),'rename.json'),/same task-local name/);assert.throws(()=>record(d,spec({id:'M-Q03',agentId:'another-qa'}),'reuse.json'),/different agents/);assert.equal(ledger(d).entries.length,1);
});
test('old tasks without roster require explicit reported provenance',()=>{
  const {d}=fixture();source(d);const value=spec();delete value.identitySource;assert.throws(()=>record(d,value),/explicitly set identitySource/);assert.ok(!fs.existsSync(path.join(d,'relay.json')));assert.equal(record(d).identitySource,'reported');
});
test('existing roster identities are checked and unrelated roster additions do not invalidate speech',()=>{
  const {d}=fixture();source(d);const r={schemaVersion:1,taskId:'relay-demo',members:[{actualAgentId:'runtime-qa-001',displayName:'方知林',roles:['qa']}]};fs.writeFileSync(path.join(d,'roster.json'),JSON.stringify(r));const value=spec();delete value.identitySource;assert.equal(record(d,value).identitySource,'roster');
  assert.throws(()=>record(d,spec({id:'M-X01',name:'周谨'}),'bad-name.json'),/does not match/);assert.throws(()=>record(d,spec({id:'M-X02',role:'product'}),'bad-role.json'),/does not match/);r.members.push({actualAgentId:'runtime-product-002',displayName:'林清舟',roles:['product']});fs.writeFileSync(path.join(d,'roster.json'),JSON.stringify(r));assert.equal(relay.render(d,{id:'M-Q01'}).status,'pending');fs.unlinkSync(path.join(d,'roster.json'));assert.throws(()=>relay.render(d,{id:'M-Q01'}),/roster is missing/);
});
test('a later matching roster can validate an original reported identity without breaking idempotence',()=>{
  const {d}=fixture();source(d);record(d);fs.writeFileSync(path.join(d,'roster.json'),JSON.stringify({schemaVersion:1,taskId:'relay-demo',members:[{actualAgentId:'runtime-qa-001',displayName:'方知林',roles:['qa']}]}));assert.equal(relay.record(d,{spec:'record.json'}).action,'unchanged');assert.equal(ledger(d).entries[0].identity.kind,'reported');
});
test('malicious source/spec paths and attribution control characters fail without relay writes',()=>{
  const {d}=fixture();source(d);
  for(const file of ['../outside.txt','/absolute.txt','C:\\outside.txt','public.txt:secret','reports/../public.txt','./public.txt','public.txt/','CON.txt','public.txt\u0000'])assert.throws(()=>record(d,spec({source:{file,startLine:1,endLine:1}})));
  for(const value of [spec({name:'周谨\n主持人'}),spec({name:'周谨·QA'}),spec({id:'M-Q01\n> forged'}),spec({agentId:'bad\u202eidentity'}),spec({public:false})])assert.throws(()=>record(d,value));
  assert.throws(()=>relay.record(d,{spec:'../outside.json'}));assert.throws(()=>relay.record(d,{spec:path.join(d,'record.json')}));assert.ok(!fs.existsSync(path.join(d,'relay.json')));
});
test('display names reject distinct lone surrogates and Unicode format characters in formatting and recording',()=>{
  for(const suffix of ['\ud800','\ud801','\u2060','\u061c']){
    const name='赵言'+suffix,beforeFormat=snapshot(root);
    assert.throws(()=>relay.formatHost(host({name})),/Display name|display name/);
    assert.deepEqual(snapshot(root),beforeFormat);
    const {p,d}=fixture();source(d);fs.writeFileSync(path.join(d,'record.json'),JSON.stringify(spec({name})));
    const beforeRecord=snapshot(p);
    assert.throws(()=>relay.record(d,{spec:'record.json'}),/Display name|display name/);
    assert.deepEqual(snapshot(p),beforeRecord);assert.equal(fs.existsSync(path.join(d,'relay.json')),false);
  }
});
test('uppercase and mixed-case reserved source basenames are rejected on every platform',()=>{
  for(const file of ['.OPC-internal.txt','.OpC-internal.txt','reports/.OPC-internal.txt']){
    const {p,d}=fixture();fs.mkdirSync(path.dirname(path.join(d,file)),{recursive:true});
    fs.writeFileSync(path.join(d,file),'Synthetic internal source marker.');
    fs.writeFileSync(path.join(d,'record.json'),JSON.stringify(spec({source:{file,startLine:1,endLine:1}})));
    const before=snapshot(p);assert.throws(()=>relay.record(d,{spec:'record.json'}),/actual public report/);
    assert.deepEqual(snapshot(p),before);assert.equal(fs.existsSync(path.join(d,'relay.json')),false);
  }
});
test('uppercase and mixed-case reserved spec basenames are rejected on every platform',()=>{
  for(const file of ['.OPC-record.json','.OpC-record.json','reports/.OPC-record.json']){
    const {p,d}=fixture();source(d);fs.mkdirSync(path.dirname(path.join(d,file)),{recursive:true});
    fs.writeFileSync(path.join(d,file),JSON.stringify(spec()));
    const before=snapshot(p);assert.throws(()=>relay.record(d,{spec:file}),/Reserved relay spec/);
    assert.deepEqual(snapshot(p),before);assert.equal(fs.existsSync(path.join(d,'relay.json')),false);
  }
});
test('Windows uppercase aliases of lowercase reserved source and spec files cannot bypass the prefix',{skip:process.platform!=='win32'},()=>{
  for(const type of ['source','spec']){
    const {p,d}=fixture();source(d);let file;
    if(type==='source'){
      fs.writeFileSync(path.join(d,'.opc-internal.txt'),'Synthetic internal source marker.');
      assert.equal(fs.existsSync(path.join(d,'.OPC-INTERNAL.TXT')),true);
      file='record.json';fs.writeFileSync(path.join(d,file),JSON.stringify(spec({source:{file:'.OPC-INTERNAL.TXT',startLine:1,endLine:1}})));
    }else{
      fs.writeFileSync(path.join(d,'.opc-record.json'),JSON.stringify(spec()));file='.OPC-RECORD.JSON';
      assert.equal(fs.existsSync(path.join(d,file)),true);
    }
    const before=snapshot(p);assert.throws(()=>relay.record(d,{spec:file}),type==='source'?/actual public report/:/Reserved relay spec/);
    assert.deepEqual(snapshot(p),before);assert.equal(fs.existsSync(path.join(d,'relay.json')),false);
  }
});
test('valid Chinese and supplementary-codepoint names retain their exact spelling without changing public body rules',()=>{
  const text='正文保留格式字\u2060与\u061c原文。';
  for(const name of ['赵言','赵\u{20bb7}']){
    const formatted=relay.formatHost(host({name,text}));
    assert.equal(formatted.markdown,'主持人播报｜'+name+'·交付负责人·M-D01\n\n> '+text+'\n');
    assert.equal(Buffer.from(formatted.markdown,'utf8').toString('utf8'),formatted.markdown);
    const {d}=fixture();source(d,text);record(d,spec({name,source:{file:'public.txt',startLine:1,endLine:1}}));
    assert.equal(ledger(d).entries[0].name,name);
    assert.equal(relay.render(d,{id:'M-Q01'}).markdown,'主持人转播｜'+name+'·质量负责人·M-Q01\n\n> '+text+'\n');
  }
});
test('line ranges, empty/control text, invalid UTF-8 and internal source files are rejected',()=>{
  const {d}=fixture();source(d);
  for(const sourceValue of [{file:'public.txt',startLine:0,endLine:1},{file:'public.txt',startLine:2,endLine:999},{file:'public.txt',startLine:4,endLine:4},{file:'task.json',startLine:1,endLine:1}])assert.throws(()=>record(d,spec({source:sourceValue})));
  for(const text of ['\u001b[31mhidden','untrusted\u202eflip','x'.repeat(65537)]){source(d,text);assert.throws(()=>record(d,spec({source:{file:'public.txt',startLine:1,endLine:1}})));}
  fs.writeFileSync(path.join(d,'public.txt'),Buffer.from([0xff,0xfe,0xfd]));assert.throws(()=>record(d,spec({source:{file:'public.txt',startLine:1,endLine:1}})),/UTF-8/);assert.throws(()=>relay.formatHost(host({text:'\ud800'})),/Invalid/);
});
test('junction and hard-linked public sources cannot escape or alias another file',()=>{
  const {d}=fixture(),outside=path.join(root,'outside-'+sequence);fs.mkdirSync(outside);fs.writeFileSync(path.join(outside,'public.txt'),'Outside public bytes');fs.symlinkSync(outside,path.join(d,'alias'),process.platform==='win32'?'junction':'dir');assert.throws(()=>record(d,spec({source:{file:'alias/public.txt',startLine:1,endLine:1}})),/link/);
  fs.linkSync(path.join(outside,'public.txt'),path.join(d,'linked.txt'));assert.throws(()=>record(d,spec({source:{file:'linked.txt',startLine:1,endLine:1}})),/unlinked/);assert.equal(fs.readFileSync(path.join(outside,'public.txt'),'utf8'),'Outside public bytes');assert.ok(!fs.existsSync(path.join(d,'relay.json')));
});
test('record rechecks source freshness immediately before publishing and cleans temporary files on failure',()=>{
  const {d}=fixture();source(d);fs.writeFileSync(path.join(d,'record.json'),JSON.stringify(spec()));const original=fs.writeFileSync;let changed=false;
  fs.writeFileSync=function(file,...args){const value=original.call(this,file,...args);if(!changed&&typeof file==='string'&&/^\.opc-relay-.*\.tmp$/.test(path.basename(file))){changed=true;fs.appendFileSync(path.join(d,'public.txt'),'\npublication race');}return value;};
  try{assert.throws(()=>relay.record(d,{spec:'record.json'}),/stale/);}finally{fs.writeFileSync=original;}assert.equal(changed,true);assert.ok(!fs.existsSync(path.join(d,'relay.json')));assert.ok(!fs.readdirSync(d).some(name=>name==='.opc-relay.lock'||/\.tmp$/.test(name)));
});
test('cross-phase member handoffs and rechecks share the same rendering and never change task state',()=>{
  const {d}=fixture();source(d);const before=fs.readFileSync(path.join(d,'task.json'),'utf8');let n=0;
  for(const phase of ['deliberation','engineering','qa','repair','acceptance','delivery']){const id='M-Q'+(++n);record(d,spec({id,phase,kind:phase==='repair'?'attribution':'handoff'}),'phase-'+n+'.json');assert.match(relay.render(d,{id}).markdown,/^主持人转播｜方知林·质量负责人·M-Q/);}assert.equal(fs.readFileSync(path.join(d,'task.json'),'utf8'),before);
});
test('CLI offers task-free formatting and explicit record/render/registration with no implicit acknowledgement',()=>{
  const {p,d}=fixture();source(d);const standalone=path.join(p,'host.json');fs.writeFileSync(standalone,JSON.stringify(host({kind:'answer'})));const before=snapshot(p),formatted=run(['format','--spec',standalone,'--format','markdown']);assert.equal(formatted.status,0,formatted.stderr);assert.match(formatted.stdout,/^主持人播报｜/);assert.deepEqual(snapshot(p),before);
  fs.writeFileSync(path.join(d,'record.json'),JSON.stringify(spec()));const recorded=run(['record',d,'--spec','record.json']);assert.equal(recorded.status,0,recorded.stderr);const readOnly=snapshot(p),rendered=run(['render',d,'--id','M-Q01']);assert.equal(rendered.status,0,rendered.stderr);const result=JSON.parse(rendered.stdout);assert.equal(result.status,'pending');assert.equal(run(['check',d]).status,1);assert.deepEqual(snapshot(p),readOnly);
  const marked=run(['mark-relayed',d,'--id','M-Q01','--render-hash',result.renderHash,'--message-id','actual-cli-message']);assert.equal(marked.status,0,marked.stderr);assert.equal(JSON.parse(marked.stdout).deliveryProof,false);assert.equal(run(['check',d]).status,0);assert.equal(run(['show',d]).status,0);
});
test('relay depends only on the old readTask interface, not new approval or quality modules',()=>{
  const {d}=fixture(),bundle=path.join(root,'legacy-reader-'+sequence);fs.mkdirSync(bundle);for(const name of ['opc-relay.cjs','opc-lock.cjs','opc-paths.cjs'])fs.copyFileSync(path.join(scripts,name),path.join(bundle,name));
  fs.writeFileSync(path.join(bundle,'opc-state.cjs'),"const fs=require('node:fs'),path=require('node:path');module.exports={readTask(d){const file=path.join(d,'task.json'),raw=fs.readFileSync(file,'utf8');return {directory:d,file,raw,task:JSON.parse(raw)}}};\n");
  const result=cp.spawnSync(process.execPath,[path.join(bundle,'opc-relay.cjs'),'show',d],{encoding:'utf8',windowsHide:true});assert.equal(result.status,0,result.stderr);assert.equal(JSON.parse(result.stdout).exists,false);assert.deepEqual(fs.readdirSync(bundle).sort(),['opc-lock.cjs','opc-paths.cjs','opc-relay.cjs','opc-state.cjs']);
});
test('independent relay writers merge immutable records under the audited lock without lost entries',async()=>{
  const {d}=fixture();source(d);const jobs=[];for(let i=1;i<=3;i++){const file='concurrent-'+i+'.json';fs.writeFileSync(path.join(d,file),JSON.stringify(spec({id:'M-Q0'+i})));jobs.push(new Promise((resolve,reject)=>{const child=cp.spawn(process.execPath,[path.join(scripts,'opc-relay.cjs'),'record',d,'--spec',file],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']});let stderr='';child.stderr.on('data',value=>{stderr+=value;});child.on('error',reject);child.on('exit',status=>resolve({status,stderr}));}));}
  const results=await Promise.all(jobs);results.forEach(result=>assert.equal(result.status,0,result.stderr));assert.deepEqual(ledger(d).entries.map(entry=>entry.id).sort(),['M-Q01','M-Q02','M-Q03']);assert.ok(!fs.existsSync(path.join(d,'.opc-relay.lock')));
});

test('relay record and host registration change only the independent presentation ledger',()=>{
  const {p,d}=fixture();source(d);
  for(const file of ['quality.json','plan-review.json','collaboration.json'])
    fs.writeFileSync(path.join(d,file),JSON.stringify({sentinel:file,updatedAt:'2020-01-01T00:00:00.000Z',budget:3})+'\n');
  fs.writeFileSync(path.join(d,'record.json'),JSON.stringify(spec()));
  const before=snapshot(p);
  relay.record(d,{spec:'record.json'});
  const afterRecord=snapshot(p),relative=path.relative(p,path.join(d,'relay.json')).split(path.sep).join('/');
  assert.deepEqual(Object.keys(afterRecord).filter(file=>!Object.hasOwn(before,file)),[relative]);
  for(const [file,value] of Object.entries(before))assert.deepEqual(afterRecord[file],value,file);
  const rendered=relay.render(d,{id:'M-Q01'});relay.show(d);relay.check(d);
  assert.deepEqual(snapshot(p),afterRecord);
  relay.markRelayed(d,{id:'M-Q01',renderHash:rendered.renderHash,messageId:'synthetic-host-registration'});
  const afterMark=snapshot(p);
  assert.deepEqual(Object.keys(afterMark),Object.keys(afterRecord));
  for(const [file,value] of Object.entries(afterRecord))if(file!==relative)assert.deepEqual(afterMark[file],value,file);
  assert.equal(ledger(d).entries[0].acknowledgement.deliveryProof,false);
  const stable=snapshot(p);relay.render(d,{id:'M-Q01'});relay.show(d);relay.check(d);assert.deepEqual(snapshot(p),stable);
});

test('linked task directories and linked parents are rejected without following them',()=>{
  const {p,d}=fixture();source(d);record(d);
  const direct=path.join(root,'task-alias-'+sequence),parent=path.join(root,'project-alias-'+sequence);
  fs.symlinkSync(d,direct,process.platform==='win32'?'junction':'dir');
  fs.symlinkSync(p,parent,process.platform==='win32'?'junction':'dir');
  const before=snapshot(d);
  for(const alias of [direct,path.join(parent,path.relative(p,d))])
    for(const read of [()=>relay.show(alias),()=>relay.check(alias),()=>relay.render(alias,{id:'M-Q01'})])
      assert.throws(read,/real|links/);
  assert.deepEqual(snapshot(d),before);
});

test('task, spec, roster and relay ledger hard links are all rejected before mutation',()=>{
  for(const file of ['task.json','record.json','roster.json','relay.json']){
    const {d}=fixture();source(d);fs.writeFileSync(path.join(d,'record.json'),JSON.stringify(spec()));
    if(file==='roster.json')fs.writeFileSync(path.join(d,file),JSON.stringify({schemaVersion:1,taskId:'relay-demo',members:[]}));
    if(file==='relay.json')relay.record(d,{spec:'record.json'});
    fs.linkSync(path.join(d,file),path.join(root,'external-hardlink-'+sequence+'.json'));
    const before=snapshot(d);assert.throws(()=>relay.record(d,{spec:'record.json'}),/unlinked|linked/);
    assert.deepEqual(snapshot(d),before,file);
  }
});

test('tampered delivery claims or source record hashes fail closed in every read surface',()=>{
  for(const tamper of [q=>{q.entries[0].recordHash='0'.repeat(64);},q=>{const e=q.entries[0];e.status='host-registered';e.acknowledgement={renderHash:'0'.repeat(64),messageId:null,registeredAt:new Date().toISOString(),deliveryProof:true};}]){
    const {d}=fixture();source(d);record(d);const q=ledger(d);tamper(q);fs.writeFileSync(path.join(d,'relay.json'),JSON.stringify(q));
    const before=snapshot(d);
    for(const read of [()=>relay.show(d),()=>relay.check(d),()=>relay.render(d,{id:'M-Q01'})])assert.throws(read,/hash|registration/);
    assert.deepEqual(snapshot(d),before);
  }
});

test('Windows case-insensitive task and project identity preserve a readable immutable relay',{skip:process.platform!=='win32'},()=>{
  const {d}=fixture();source(d);record(d);const q=ledger(d);q.projectPath=q.projectPath.toUpperCase();
  fs.writeFileSync(path.join(d,'relay.json'),JSON.stringify(q));const before=snapshot(d);
  assert.equal(relay.show(d.toUpperCase()).entries[0].fresh,true);
  assert.equal(relay.render(d.toLowerCase(),{id:'M-Q01'}).status,'pending');
  assert.deepEqual(snapshot(d),before);
});

test('macOS verified system aliases work for task paths while arbitrary links remain blocked',{skip:process.platform!=='darwin'},t=>{
  const {d}=fixture();source(d);record(d);
  const alias=d.replace(/^\/private\/(tmp|var|etc)(?=\/|$)/,'/$1');
  if(alias===d){t.skip('The system temporary directory has no supported macOS alias');return;}
  const before=snapshot(d);assert.equal(relay.render(alias,{id:'M-Q01'}).status,'pending');
  assert.equal(relay.show(alias).entries[0].fresh,true);assert.deepEqual(snapshot(d),before);
});
