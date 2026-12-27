import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const dir = 'docs/qa/8.1-devtools-smoke-20261220-final';
const lines = fs.readFileSync(path.join(dir,'sha256sums.txt'),'utf8').split(/\r?\n/).filter(Boolean);
let ok=0; const bad=[], missing=[];
const listed = new Set();
for (const ln of lines){
  const m = ln.match(/^([0-9a-f]{64})\s+(.+?)\s+\((\d+)B, (.+)\)$/);
  if(!m){ bad.push('unparsed: '+ln); continue; }
  const [,h,f,,mt] = m; listed.add(f);
  const p = path.join(dir, f);
  if(!fs.existsSync(p)){ missing.push(f); continue; }
  const buf = fs.readFileSync(p);
  const got = crypto.createHash('sha256').update(buf).digest('hex');
  const mtimeNow = fs.statSync(p).mtime.toISOString();
  if(got===h) ok++; else bad.push(`${f} expect ${h.slice(0,16)} got ${got.slice(0,16)}`);
  if(Math.abs(fs.statSync(p).mtime.getTime()-new Date(mt).getTime())>1500) bad.push(`${f} mtime changed: ${mt} -> ${mtimeNow}`);
}
const files = fs.readdirSync(dir).filter(f=>f!=='sha256sums.txt');
const extra = files.filter(f=>!listed.has(f));
const out = { checkedAt:new Date().toISOString(), dir, listedEntries:lines.length, verifiedOk:ok, mismatched:bad, missing, filesOnDiskExcludingSums:files.length, notListedInSums:extra, verdict:(bad.length===0&&missing.length===0&&extra.length===0)?'UNCHANGED_ALL_MATCH':'DIFF' };
console.log(JSON.stringify(out,null,1));
