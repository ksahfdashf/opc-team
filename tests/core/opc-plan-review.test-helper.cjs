'use strict';
const RUNTIME_SCRIPTS = require('node:path').resolve(__dirname, '../../plugins/opc-team/skills/opc-team/scripts');
// Synthetic test fixtures only. These records are not real runtime agent reviews.
const fs=require('node:fs'),path=require('node:path');
function seedReviews(d,{summary='Synthetic fixture acceptance',id='AC-001',profile,requirements=true}={}) {
  const quality=require(RUNTIME_SCRIPTS + '/opc-quality.cjs'),review=require(RUNTIME_SCRIPTS + '/opc-plan-review.cjs');
  if(!fs.existsSync(path.join(d,'quality.json')))quality.init(d,{});
  if(requirements && !quality.readLedger(d).requirements.length)quality.setRequirement(d,{'--id':id,'--summary':summary});
  if(!fs.existsSync(path.join(d,'plan-review.json')))review.init(d,{'--plan':'proposal.md','--author-agent':'fixture-author-agent','--author-context':'fixture-author-context'});
  let i=Math.max(0,...review.readLedger(d).reviews.map(r=>Number(r.id.slice(7))));const strict=(profile||quality.readLedger(d).profile)==='strict';
  for(const role of ['product','architect','engineer','qa'])for(let slot=0;slot<(strict?2:1);slot++) {
    const num=String(++i).padStart(3,'0'),reportFile='fixture-review-'+num+'.md',specFile='fixture-review-'+num+'.json';
    fs.writeFileSync(path.join(d,reportFile),'Synthetic '+role+' test fixture evidence. No real agent review is claimed.');
    const spec={id:'REVIEW-'+num,role,agentId:'fixture-'+role+'-'+slot,contextId:'fixture-context-'+role+'-'+slot,verdict:'pass',reportFile,summary:'Synthetic '+role+' review for gate regression test',basis:['Controlled test fixture exercises '+role+' gate presence and freshness'],findings:[]};
    fs.writeFileSync(path.join(d,specFile),JSON.stringify(spec));review.recordReview(d,{'--spec':specFile});
  }
  return review.check(d,{plan:'proposal.md'});
}
module.exports={seedReviews};
