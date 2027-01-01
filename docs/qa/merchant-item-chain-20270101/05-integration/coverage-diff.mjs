import { execFileSync } from 'node:child_process'; import fs from 'node:fs';
const root=process.cwd();
const diff=execFileSync('git',['diff','-U0','6910607^','6910607','--','services/cred/src/main/java','services/prod/src/main/java'],{encoding:'utf8',maxBuffer:10*1024*1024});
const files=new Map(); let cur=null, oldN=0,newN=0;
for(const line of diff.split('\n')){
  if(line.startsWith('+++ b/')){cur=line.slice(6); files.set(cur,{added:new Map()}); continue;}
  if(line.startsWith('@@')){
    const m=line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/); if(!m) continue; oldN=+m[1]; newN=+m[3]; continue;
  }
  if(!cur) continue;
  if(line.startsWith('+')&&!line.startsWith('+++')){ files.get(cur).added.set(newN, line.slice(1).trim()); newN++; }
  else if(line.startsWith('-')&&!line.startsWith('---')){ oldN++; }
  else if(line.startsWith(' ')){ oldN++; newN++; }
}
function parseXml(p){ const xml=fs.readFileSync(p,'utf8'); const byFile=new Map();
  const pkgRe=/<package name="([^"]+)">([\s\S]*?)<\/package>/g; let pm;
  while((pm=pkgRe.exec(xml))){ const pkg=pm[1].replaceAll('/','.');
    const sfRe=/<sourcefile name="([^"]+)">([\s\S]*?)<\/sourcefile>/g; let sm;
    while((sm=sfRe.exec(pm[2]))){ const cls=pkg+'.'+sm[1].replace(/\.java$/,''); const lines=new Map(); const lr=/<line nr="(\d+)" mi="(\d+)" ci="(\d+)" mb="(\d+)" cb="(\d+)"\/>/g; let lm;
      while((lm=lr.exec(sm[2]))) lines.set(+lm[1],{mi:+lm[2],ci:+lm[3],mb:+lm[4],cb:+lm[5]}); byFile.set(cls,lines);
    }
  } return byFile;
}
const jac={cred:parseXml('services/cred/target/site/jacoco/jacoco.xml'),prod:parseXml('services/prod/target/site/jacoco/jacoco.xml')};
const res={generatedAt:new Date().toISOString(),base:'6910607^',head:'6910607',scope:'added lines in services/{cred,prod}/src/main/java',files:[],totals:{linesCovered:0,linesMissed:0,branchCovered:0,branchMissed:0,linesUnmapped:0}};
for(const [file,info] of files){
  const svc=file.startsWith('services/cred/')?'cred':'prod'; const cls=file.split('/src/main/java/')[1].replace(/\.java$/,'').replaceAll('/','.');
  const lines=jac[svc].get(cls); const r={file,class:cls,addedSourceLines:info.added.size,mapped:0,linesCovered:0,linesMissed:0,branchCovered:0,branchMissed:0,unmapped:[]};
  for(const [ln,text] of info.added){ const j=lines?.get(ln); if(!j){ r.unmapped.push({ln,text:text.slice(0,80)}); continue;} r.mapped++; if(j.ci>0)r.linesCovered++; if(j.mi>0)r.linesMissed++; r.branchCovered+=j.cb; r.branchMissed+=j.mb; }
  // count only executable/mapped for totals; unmapped include comments/blank/imports, record count
  res.files.push(r); res.totals.linesCovered+=r.linesCovered; res.totals.linesMissed+=r.linesMissed; res.totals.branchCovered+=r.branchCovered; res.totals.branchMissed+=r.branchMissed; res.totals.linesUnmapped+=r.unmapped.length;
}
res.totals.lineCoverage=(res.totals.linesCovered/(res.totals.linesCovered+res.totals.linesMissed)*100).toFixed(2)+'%';
res.totals.branchCoverage=(res.totals.branchCovered/(res.totals.branchCovered+res.totals.branchMissed)*100).toFixed(2)+'%';
fs.writeFileSync('.tmp/w297/diff-coverage-result.json',JSON.stringify(res,null,2));
console.log(JSON.stringify(res.totals,null,2)); for(const f of res.files) console.log(f.class,'added',f.addedSourceLines,'mapped',f.mapped,'covered',f.linesCovered,'missed',f.linesMissed,'branch',f.branchCovered+'/'+(f.branchCovered+f.branchMissed),'unmapped',f.unmapped.length);
