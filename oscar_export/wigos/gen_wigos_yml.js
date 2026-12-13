const fs=require('fs');
// File names come from wigos_config.json (next to this script), or from the config file given as first argument:
//   node gen_wigos_yml.js [path/to/config.json]
// Paths in the config are relative to the config file's folder (or to "folder" in it).
const path=require('path');
const CONFIG_FILE=path.resolve(process.argv[2]||path.join(__dirname,'wigos_config.json'));
if(!fs.existsSync(CONFIG_FILE)){console.error('Config file not found: '+CONFIG_FILE);process.exit(1)}
const cfg=JSON.parse(fs.readFileSync(CONFIG_FILE,'utf8'));
for(const k of ['export_file','nodes_file','name_mapping_file','iso_codes_file','yaml_output_file','report_file'])if(typeof cfg[k]!=='string'||!cfg[k]){console.error(`${path.basename(CONFIG_FILE)}: missing "${k}"`);process.exit(1)}
const D=path.resolve(path.dirname(CONFIG_FILE),cfg.folder||'.')+path.sep;
const EXPORT_FILE=cfg.export_file, NODES_FILE=cfg.nodes_file, MAPPING_FILE=cfg.name_mapping_file, ISO_NAME=cfg.iso_codes_file;
const YML_FILE=cfg.yaml_output_file, MD_FILE=cfg.report_file;
const strip=s=>s.replace(/^﻿/,'');
const nodes=strip(fs.readFileSync(D+NODES_FILE,'utf8')).split(/\r?\n/).slice(1).filter(Boolean).map(l=>l.split(';').map(f=>f.trim()));
// Territory as given in the export, trimmed; a 3-letter ISO code is upper-cased so that 'dnk' and 'DNK' are the same territory.
const fix=t=>{t=t.trim();return /^[A-Za-z]{3}$/.test(t)&&isoByAlpha3.has(t.toUpperCase())?t.toUpperCase():t};
const norm=s=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^\x20-\x7e]/g,'').toLowerCase().trim();
// Territory names that differ between the export and the node file: name_mapping_file (EXPORT_NAME;NODE_NAME, UTF-8).
if(!fs.existsSync(D+MAPPING_FILE)){console.error(MAPPING_FILE+' not found');process.exit(1)}
const manual={};
for(const [i,l] of strip(fs.readFileSync(D+MAPPING_FILE,'utf8')).split(/\r?\n/).entries()){
 if(i===0||!l.trim())continue;
 const [a,b,...rest]=l.split(';').map(x=>x.trim());
 if(!a||!b||rest.some(Boolean)){console.error(`${MAPPING_FILE} line ${i+1}: expected "export name;node name", got: ${l}`);process.exit(1)}
 if(manual[a]){console.error(`${MAPPING_FILE} line ${i+1}: "${a}" is mapped twice`);process.exit(1)}
 manual[a]=b}
const nodeByName=new Map(nodes.map(n=>[norm(n[0]),n]));
// ISO 3166-1 codes come from iso_codes_file (made by gen_iso_codes.js). A territory is looked up by its name in the export.
const ISO_FILE=D+ISO_NAME;
if(!fs.existsSync(ISO_FILE)){console.error(ISO_NAME+' not found: run "node gen_iso_codes.js" first');process.exit(1)}
const isoData=require(ISO_FILE);
const isoKey=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s*\(the\)\s*$/,'').replace(/^the\s+/,'').replace(/\s+/g,' ').trim();
const isoByName=new Map();for(const c of isoData.countries)for(const n of c.names)isoByName.set(isoKey(n),c);
const isoByNumeric=new Map(isoData.countries.map(c=>[c.numeric,c]));
const isoByAlpha3=new Map(isoData.countries.map(c=>[c.alpha3,c]));
// The export's TERRITORY column may hold a full name ("Denmark") or a 3-letter ISO code ("DNK" / "dnk").
const isoOf=territory=>{const t=territory.trim();
 if(/^[A-Za-z]{3}$/.test(t)&&isoByAlpha3.has(t.toUpperCase()))return isoByAlpha3.get(t.toUpperCase());
 return isoByName.get(isoKey(t))};
const isoNumeric=territory=>isoOf(territory)?.numeric; // territory name or alpha-3 -> numeric code (undefined if unknown)
const isoAlpha3=numeric=>isoByNumeric.get(+numeric)?.alpha3;          // numeric code -> alpha-3 (undefined if unknown)
// trie -> regex
const esc=c=>/[.*+?^${}()|[\]\\\/]/.test(c)?'\\'+c:c;
const escC=c=>/[\]\\^-]/.test(c)?'\\'+c:c;
function cls(chars){chars=[...chars].sort();if(chars.length==1)return esc(chars[0]);
 let out='',i=0;while(i<chars.length){let j=i;while(j+1<chars.length&&chars[j+1].charCodeAt(0)==chars[j].charCodeAt(0)+1)j++;
  out+=j-i>=2?escC(chars[i])+'-'+escC(chars[j]):chars.slice(i,j+1).map(escC).join('');i=j+1}
 return '['+out+']'}
function build(strs){const root={c:{},end:false};for(const s of strs){let n=root;for(const ch of s)n=n.c[ch]??={c:{},end:false};n.end=true}return root}
function emit(n){ // returns {s,atom,alt}
 const groups=new Map();
 for(const ch of Object.keys(n.c)){const r=emit(n.c[ch]);const k=r.s;(groups.get(k)||groups.set(k,{chars:[],r}).get(k)).chars.push(ch)}
 const alts=[...groups.values()].map(g=>cls(g.chars)+(g.r.s===''?'':(g.r.atom?g.r.s:g.r.alt?'(?:'+g.r.s+')':g.r.s)));
 // note: sub with sequence (non-alt, non-atom) is fine concatenated
 let s=alts.join('|'),alt=alts.length>1;
 if(n.end){ if(s==='')return{s:'',atom:false,alt:false};
   s=(alt?'(?:'+s+')':s); const atom1=!alt&&alts.length==1&&isAtom(s); return{s:atom1?s+'?':'(?:'+s+')?',atom:true,alt:false}}
 return{s,atom:!alt&&isAtom(s),alt}}
function isAtom(s){return /^(\\.|[^\\\[\](){}|?*+]|\[(\\.|[^\]\\])+\])$/.test(s)}
const re=strs=>emit(build(strs)).s;

// ---------------------------------------------------------------------------------------------
// Settings
const MAX_ISSUES=20;            // a country code with more issue numbers than this gets ONE combined regex
const VALID_WSI=/^0-\d+-\d+-[^\s;]+$/;
const LONG_ISSUERS=new Set(['20000','20001','20002','20008','20010','21000']); // non-country issuers seen in WIGOS

// ---------------------------------------------------------------------------------------------
// Helpers
const escRx=s=>[...s].map(esc).join('');
const wrap=r=>topAlt(r)?'(?:'+r+')':r;
const numSort=(a,b)=>(+a-+b)||a.localeCompare(b);
const uniq=a=>[...new Set(a)];
const parts=w=>{const p=w.split('-');return{iss:p[1],issue:p[2],local:p.slice(3).join('-')}};
const ranges=list=>{ // "0, 1, 2, 3, 7" -> "0-3, 7" (only for plain numbers without leading zeros)
 const plain=list.filter(x=>/^(0|[1-9]\d*)$/.test(x)).map(Number).sort((a,b)=>a-b),other=list.filter(x=>!/^(0|[1-9]\d*)$/.test(x));
 const out=[];for(let i=0;i<plain.length;){let j=i;while(j+1<plain.length&&plain[j+1]===plain[j]+1)j++;out.push(j>i?plain[i]+'–'+plain[j]:''+plain[i]);i=j+1}
 return out.concat(other).join(', ')};
const mdEsc=s=>String(s).replace(/\|/g,'\\|');
const code=s=>'`'+s+'`';

// ---------------------------------------------------------------------------------------------
// Raw files (for line numbers and format checks)
// The export is read as UTF-8 when it is valid UTF-8, otherwise as Mac Roman (the encoding of the OSCAR/Surface export).
const rawExportBytes=fs.readFileSync(D+EXPORT_FILE);
let exportEncoding;
const rawExportText=(()=>{
 if(!rawExportBytes.some(b=>b>127)){exportEncoding='ASCII';return rawExportBytes.toString('latin1')}
 try{const t=new TextDecoder('utf-8',{fatal:true}).decode(rawExportBytes);exportEncoding='UTF-8';return t}
 catch{exportEncoding='Mac Roman (not UTF-8)';return new TextDecoder('macintosh').decode(rawExportBytes)}})();
const rawExport=rawExportText.split(/\r?\n/);
const rawNodesText=fs.readFileSync(D+NODES_FILE,'utf8');
const exportRows=rawExport.slice(1).map((l,i)=>({line:i+2,f:l.split(';')})).filter(r=>r.f.some(x=>x.trim()));
const emptyRows=rawExport.slice(1).filter(l=>l!==''&&!l.split(';').some(x=>x.trim())).length;
const spacedFields=[];for(const [file,lines] of [[EXPORT_FILE,rawExport],[NODES_FILE,strip(rawNodesText).split(/\r?\n/)]])
 lines.forEach((l,i)=>l.split(';').forEach(x=>{if(x!==x.trim())spacedFields.push({file,line:i+1,value:x})}));

// ---------------------------------------------------------------------------------------------
// Data
const invalid=[];const byT={};
for(const r of exportRows){const w=r.f[0].trim(),t=fix(r.f[1]||'');if(!w)continue;
 if(!VALID_WSI.test(w)){invalid.push({line:r.line,w,t});continue}(byT[t]??=[]).push(w)}
const allT=Object.entries(byT).flatMap(([t,ws])=>ws.map(w=>[w,t]));
for(const [a,b] of Object.entries(manual))if(!nodeByName.has(norm(b)))console.warn(`WARNING ${MAPPING_FILE}: "${a}" is mapped to "${b}", which is not in ${NODES_FILE}`);
// Node-file rows by ISO alpha-3: from the row's own name, or from the export names mapped to it in the name mapping
// file (the mapping wins, e.g. Sint Maarten -> "Curaçao and Sint Maarten").
const nodeByAlpha3=new Map();
for(const n of nodes){const c=isoOf(n[0]);if(c)nodeByAlpha3.set(c.alpha3,n)}
for(const [a,b] of Object.entries(manual)){const c=isoOf(a),n=nodeByName.get(norm(b));if(c&&n)nodeByAlpha3.set(c.alpha3,n)}
const nodesWithoutIso=nodes.filter(n=>![...nodeByAlpha3.values()].includes(n)&&!nodes.some(m=>m!==n&&m[1]&&m[1]===n[1]&&[...nodeByAlpha3.values()].includes(m)));
for(const n of nodesWithoutIso)console.warn(`WARNING ${NODES_FILE}: no ISO code found for "${n[0]}" (add its export name to ${MAPPING_FILE}); only an export using full names can reach it`);
const nodeOf=tt=>{const c=isoOf(tt);return (c&&nodeByAlpha3.get(c.alpha3))||nodeByName.get(norm(manual[tt]||tt))};
const nodeKey=tt=>{const n=nodeOf(tt);return n&&n[1]?n[1]:'#'+tt};
const territoryCount={};for(const [w,t] of allT)territoryCount[t]=(territoryCount[t]||0)+1;
const dupWsi=Object.entries(allT.reduce((m,[w,t])=>((m[w]??=[]).push(t),m),{})).filter(([w,t])=>t.length>1);

const out={};const problems=[];const used=new Set();
const issueInfo=[];   // country codes with several issue numbers
const sharedInfo=[];  // country codes also used by another territory
const isoOnly=[];     // territories with no station under their own code
const skipped=[];     // territories without node centre-id
const noNode=[];      // territories not found in node file
for(const t of Object.keys(byT).sort()){
 const wsis=uniq(byT[t]);
 const node=nodeOf(t);
 if(!node){problems.push('no node: '+t);noNode.push(t);continue}
 if(!node[1]){problems.push('node has no WIGOS name (skipped): '+t);skipped.push({t,node});continue}
 used.add(node[0]);
 let own=isoNumeric(t);
 if(own===undefined){const cnt={};for(const w of wsis){const i=parts(w).iss;if(i.length<=3)cnt[i]=(cnt[i]||0)+1}
  const k=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a]);if(!k.length){problems.push('no code: '+t);continue}
  own=+k[0];problems.push('code '+own+' guessed from data (name not found in '+ISO_NAME+'): '+t)}
 const e=out[node[1]]??={territory:[],iso3:[],patterns:[],wsi:[],all:[]};
 if(!e.territory.includes(node[0]))e.territory.push(node[0]);
 const a3=isoAlpha3(own);if(!a3)problems.push(`no ISO alpha-3 for code ${own} (${t})`);
 if(!e.iso3.includes(a3||'?'))e.iso3.push(a3||'?');
 const pre='0-'+own+'-';
 const mine=wsis.filter(w=>w.startsWith(pre));
 const others=allT.filter(([w,tt])=>w.startsWith(pre)&&nodeKey(tt)!==node[1]);
 const ownPats=[];
 if(!mine.length){
  if(others.length)problems.push(`code ${own} (${t}): no own station, used by ${uniq(others.map(o=>o[1])).join(', ')}: no catch-all`);
  else{ownPats.push('^'+pre+'.*$');isoOnly.push({t,own,node:node[1]})}
 }else if(!others.length){
  // one regex per issue number; above MAX_ISSUES one combined regex
  const issues=uniq(mine.map(w=>parts(w).issue)).sort(numSort);
  if(issues.length<=MAX_ISSUES)for(const i of issues)ownPats.push('^'+pre+escRx(i)+'-.*$');
  else ownPats.push('^'+pre+wrap(re(issues))+'-.*$');
  if(issues.length>1)issueInfo.push({t,own,node:node[1],issues,combined:issues.length>MAX_ISSUES,count:mine.length,pats:ownPats.slice()});
 }else{
  // shared code: one catch-all per issue number + first 2 chars of local id (WMO block), only where no other territory uses it
  const pref=uniq(mine.map(w=>{const p=parts(w);return [p.issue,p.local.slice(0,2)]}).map(JSON.stringify)).map(JSON.parse).sort((a,b)=>numSort(a[0],b[0])||a[1].localeCompare(b[1]));
  const ok=pref.filter(([i,b])=>!others.some(([o])=>o.startsWith(pre+i+'-'+b)));
  for(const [i,b] of ok)ownPats.push('^'+pre+escRx(i)+'-'+escRx(b)+'.*$');
  sharedInfo.push({t,own,node:node[1],others:uniq(others.map(o=>o[1])),pats:ownPats.slice()});
  problems.push(`code ${own} (${t}) also used by ${uniq(others.map(o=>o[1])).join(', ')}: catch-all split into ${ownPats.join(', ')||'none (exact list only)'}`);
 }
 const ownRx=ownPats.map(p=>new RegExp(p));
 e.patterns.push(...ownPats);
 e.wsi.push(...wsis.filter(w=>!ownRx.some(r=>r.test(w))));
 e.all.push(...wsis)}
// a node row whose centre-id is already used through another row (e.g. 'Sint Maarten' via 'Curaçao and Sint Maarten') is not reported
const nodesWithoutTerritory=nodes.filter(n=>n[1]&&!used.has(n[0])&&!nodes.some(m=>m!==n&&m[1]===n[1]&&used.has(m[0])));
for(const n of nodesWithoutTerritory)problems.push('node without territory: '+n[0]);

// ---------------------------------------------------------------------------------------------
// YAML + verification
const ordered=Object.keys(out).sort();let y='';
const q=s=>"'"+s.replace(/'/g,"''")+"'";
const bad=[];
for(const k of ordered){const e=out[k];
 const pats=uniq(e.patterns);
 const byIss={};for(const w of e.wsi){const iss=parts(w).iss;(byIss[iss]??=[]).push(w.slice(('0-'+iss+'-').length))}
 for(const iss of Object.keys(byIss).sort(numSort))pats.push('^0-'+iss+'-'+wrap(re(byIss[iss]))+'$');
 const rx=pats.map(p=>new RegExp(p));
 for(const w of e.all)if(!rx.some(r=>r.test(w)))bad.push(['miss',k,w]);
 y+=`${k}:\n  territory: ${q(e.iso3.join(' / ').toLowerCase())}\n  wsi_patterns:\n`+pats.map(p=>'    - '+q(p)).join('\n')+'\n';
 e.pats=pats;e.rx=rx}
let cross=0;const crossList=[];
for(const k of ordered){const e=out[k];const mine=new Set(e.all);
 for(const [w,t] of allT){if(mine.has(w))continue;if(e.rx.some(r=>r.test(w))){cross++;crossList.push([k,w,t])}}}
fs.writeFileSync(D+YML_FILE,'# WIGOS node -> WSI regex patterns\n# Generated by gen_wigos_yml.js from '+EXPORT_FILE+' and '+NODES_FILE+'\n'+y);

// ---------------------------------------------------------------------------------------------
// Oddities
// (a) country codes used by more than one territory
const codeUsers={};for(const [w,t] of allT){const p=parts(w);if(p.iss.length<=3)((codeUsers[p.iss]??={})[t]??=[]).push(w)}
const sharedCodes=Object.entries(codeUsers).filter(([c,o])=>Object.keys(o).length>1);
// (b) issue number that looks like an issuer (0-NNN-20000-xxxxx)
const issuerLike=allT.filter(([w])=>{const p=parts(w);return p.iss.length<=3&&LONG_ISSUERS.has(p.issue)});
const allSet=new Set(allT.map(r=>r[0]));
// (c) issue numbers with leading zeros, placeholder-like local ids
const leadingZero=allT.filter(([w])=>/^0\d+$/.test(parts(w).issue));
const placeholder=allT.filter(([w])=>/^0+$/.test(parts(w).local));
// (d) long issuers with issue != 0, and rare long issuers
const longIss={};for(const [w,t] of allT){const p=parts(w);if(p.iss.length>3)((longIss[p.iss]??={})[t]??=[]).push(w)}
const longIssueNZ=allT.filter(([w])=>{const p=parts(w);return p.iss.length>3&&p.issue!=='0'});
const unknownLong=Object.keys(longIss).filter(i=>!['20000','20001','20008'].includes(i));
// (e) same local id repeated under many issue numbers of one code
const repLocal=[];{const m={};for(const [w,t] of allT){const p=parts(w);if(p.iss.length<=3)((m[t+'|'+p.iss+'|'+p.local]??=new Set()).add(p.issue))}
 for(const [k,s] of Object.entries(m))if(s.size>=5){const [t,iss,local]=k.split('|');repLocal.push({t,iss,local,n:s.size})}}
// (f) same station number under a country code and under 0-20000-0- (possible duplicates) - only for the issuer-like cases
// (g) node file: sources, alternates, shared ids
const nodeSources={};for(const n of nodes)nodeSources[n[2]||'(empty)']=(nodeSources[n[2]||'(empty)']||0)+1;
const unconfirmed=nodes.filter(n=>n[1]&&/^Proposed/.test(n[2]||''));
const notListedWithId=nodes.filter(n=>n[1]&&/Not listed/i.test(n[2]||''));
const alternates=nodes.filter(n=>n[3]);
const sharedIds=Object.entries(nodes.reduce((m,n)=>(n[1]&&(m[n[1]]??=[]).push(n[0]),m),{})).filter(([k,v])=>v.length>1);

// ---------------------------------------------------------------------------------------------
// Markdown report
const L=[];const h=s=>L.push('',s,'');const p=s=>L.push(s);
const table=(head,rows)=>{if(!rows.length){p('_None._');return}p('| '+head.join(' | ')+' |');p('|'+head.map(()=>'---').join('|')+'|');for(const r of rows)p('| '+r.map(mdEsc).join(' | ')+' |')};
const prefixesOf=ws=>uniq(ws.map(w=>{const x=parts(w);return '0-'+x.iss+'-'+x.issue})).sort().map(code).join(', ');
const pad=n=>String(n).padStart(2,'0');
const stamp=(d,sec)=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`+(sec?':'+pad(d.getSeconds()):'');
const runStamp=stamp(new Date(),true);
const fileDate=fn=>stamp(fs.statSync(D+fn).mtime,false);
p('# Run '+runStamp);
p('');
p(`> Inputs: \`${EXPORT_FILE}\` (modified ${fileDate(EXPORT_FILE)}), \`${NODES_FILE}\` (modified ${fileDate(NODES_FILE)}), \`${ISO_NAME}\` (downloaded ${isoData.generated.slice(0,10)}). Output: \`${YML_FILE}\`. Setting: MAX_ISSUES=${MAX_ISSUES}.`);

h('## Summary');
table(['Item','Value'],[
 ['Valid WSIs in export',allT.length],['Invalid WSIs',invalid.length],['Territories in export',Object.keys(byT).length],
 ['Nodes written to YAML',ordered.length],
 ['Territories without node centre-id (stations not in YAML)',`${skipped.length} (${skipped.reduce((s,x)=>s+territoryCount[x.t],0)} stations)`],
 ['Territories not found in node file',noNode.length],
 ['Country codes used by more than one territory',sharedCodes.length],
 ['Country codes with several issue numbers',issueInfo.length],
 ['Verification: WSIs not matched by their own node',bad.filter(b=>b[0]==='miss').length],
 ['Verification: WSIs matched by another node',cross],
 ['WSIs listed for more than one territory',dupWsi.length]]);

h('## 1. Country codes used by more than one territory');
p('A country code used by stations of several territories never gets a plain `^0-NNN-.*$` catch-all. The owner gets one');
p('catch-all per "issue number + first 2 characters of the local ID" (WMO block), only where no other territory uses that');
p('prefix. All other stations are listed exactly.');
for(const [c,o] of sharedCodes){
 h('### Code '+c);
 table(['Territory','Node','Stations','Prefixes','Local IDs'],Object.entries(o).map(([t,ws])=>{
  const loc=ws.map(w=>parts(w).local).sort();const n=nodeOf(t);
  return [t,n&&n[1]?code(n[1]):'(no node: not in YAML)',ws.length,prefixesOf(ws),loc.length>1?code(loc[0])+' … '+code(loc[loc.length-1]):code(loc[0])]}));
 const si=sharedInfo.filter(s=>String(s.own)===c);
 for(const s of si)p('', `Patterns for ${code(s.node)} (${s.t}): ${s.pats.map(code).join(', ')||'none, exact list only'}.`);
}
if(!sharedCodes.length)p('_None._');
{ // same local id under several prefixes within one territory, across different issuers
 const m={};for(const [w,t] of allT){const x=parts(w);((m[t+'|'+x.local]??=[]).push(w))}
 const rows=Object.entries(m).filter(([k,ws])=>uniq(ws.map(w=>parts(w).iss)).length>1).map(([k,ws])=>[k.split('|')[0],code(k.split('|')[1]),ws.map(code).join(', ')]);
 h('## 1b. Same local ID under different issuers in one territory');
 p('Possible duplicate registrations of the same station (e.g. `0-20000-0-<station>` and `0-NNN-0-<station>`).');p('');
 table(['Territory','Local ID','WSIs'],rows.sort((a,b)=>a[0].localeCompare(b[0])));
}

h('## 2. Invalid WSIs');
p('These rows are skipped.');p('');
table(['Line','WSI','Territory'],invalid.map(x=>[x.line,code(x.w),x.t]));

h('## 3. Missing WIGOS node centre-id');
p(`Territories in \`${NODES_FILE}\` with an empty \`WIS2_NODE_WIGOS\`. Their stations are **not in the YAML**.`);p('');
table(['Territory','Stations in export','Prefixes used','Source'],skipped.map(({t,node})=>[t,territoryCount[t]||0,prefixesOf(byT[t]),node[2]||'']));
const noIdNoStation=nodes.filter(n=>!n[1]&&!skipped.some(s=>s.node===n));
if(noIdNoStation.length){p('');p('Without centre-id and without station in the export: '+noIdNoStation.map(n=>n[0]).join(', ')+'.')}
h('### Territories in the export not found in the node file');
table(['Territory','Stations'],noNode.map(t=>[t,territoryCount[t]]));
h('### Nodes in the node file with no station in the export');
table(['Territory','Centre-id'],nodesWithoutTerritory.map(n=>[n[0],code(n[1])]));
h('### Centre-id sources');
table(['Source','Rows'],Object.entries(nodeSources).sort((a,b)=>b[1]-a[1]));
h('### Centre-ids that are only proposals (not confirmed)');
table(['Territory','Centre-id','Source'],unconfirmed.map(n=>[n[0],code(n[1]),n[2]]));
h('### "Not listed in the official WMO Members list" but with a centre-id');
table(['Territory','Centre-id'],notListedWithId.map(n=>[n[0],code(n[1])]));
h('### Alternative centre-ids');
table(['Territory','Centre-id used','Alternative'],alternates.map(n=>[n[0],code(n[1]),code(n[3])]));
h('### One centre-id for several territories');
table(['Centre-id','Territories'],sharedIds.map(([k,v])=>[code(k),v.join(', ')]));

h('## 4. Country codes with several issue numbers');
p(`Each issue number gets its own regex (\`^0-NNN-<issue>-.*$\`). Above ${MAX_ISSUES} issue numbers, one combined regex is used.`);p('');
table(['Territory','Node','Code','Stations','Issue numbers','Count','Regex'],issueInfo.sort((a,b)=>b.issues.length-a.issues.length||a.t.localeCompare(b.t)).map(x=>
 [x.t,code(x.node),x.own,x.count,ranges(x.issues),x.issues.length,x.combined?'1 combined (see YAML)':x.pats.length+' separate']));
h('### Same local ID repeated under many issue numbers');
p('A WIGOS issue number normally identifies a numbering scheme, not a station. Here the issue number varies while the local ID stays the same.');p('');
table(['Territory','Code','Local ID','Issue numbers'],repLocal.sort((a,b)=>b.n-a.n).map(x=>[x.t,x.iss,code(x.local),x.n]));

h('## 5. Odd WSI structures (valid format, unusual)');
h('### Country code followed by an issuer-like issue number (`0-NNN-20000-…`)');
p('This looks like a WMO station number wrapped the wrong way (expected `0-20000-0-<station>`).');p('');
{const g={};for(const [w,t] of issuerLike)(g[t]??=[]).push(w);
 table(['Territory','Count','Example','Also exists as 0-<issuer>-0-<local>'],Object.entries(g).sort((a,b)=>b[1].length-a[1].length||a[0].localeCompare(b[0])).map(([t,ws])=>{
  const d=ws.map(w=>{const x=parts(w);return '0-'+x.issue+'-0-'+x.local}).filter(w=>allSet.has(w));
  return [t,ws.length,code(ws[0]),d.map(code).join(', ')]}))}
h('### Issue number with leading zeros');
table(['WSI','Territory'],leadingZero.map(([w,t])=>[code(w),t]));
h('### Local ID made only of zeros (placeholder?)');
table(['WSI','Territory'],placeholder.map(([w,t])=>[code(w),t]));
h('### Issuer ≥ 20000 with an issue number other than 0');
table(['WSI','Territory'],longIssueNZ.map(([w,t])=>[code(w),t]));
h('### Rarely used issuers (other than 20000, 20001, 20008)');
table(['Issuer','Territories (stations)'],unknownLong.map(i=>[code(i),Object.entries(longIss[i]).map(([t,ws])=>`${t} (${ws.length})`).join(', ')]));

h('## 6. Territories with no station under their own country code');
p('The catch-all `^0-<ISO code>-.*$` is added from the ISO list in the script, so that future stations are matched.');p('');
table(['Territory','Code','Node'],isoOnly.map(x=>[x.t,x.own,code(x.node)]));

h('## 7. File format');
table(['Item','Value'],[
 ['Export encoding',exportEncoding],
 ['Territory names with non-ASCII characters',uniq(Object.keys(byT).filter(t=>/[^\x00-\x7f]/.test(t))).join(', ')||'none'],
 ['Empty data rows in export',emptyRows],
 ['Export header',code(rawExport[0])],
 ['Node file starts with BOM',rawNodesText.startsWith('﻿')?'yes':'no'],
 ['Fields with leading/trailing spaces (trimmed by the script)',spacedFields.length?uniq(spacedFields.map(s=>JSON.stringify(s.value))).join(', ')+` (${spacedFields.length} fields)`:'none']]);

h('## 8. Territory names that differ between the two files');
p('Mapped by hand in `'+MAPPING_FILE+'`. A renamed territory in a new export appears in §3 as "not found in the node file".');p('');
table(['Export','Node file','Used in this export','Node name exists'],Object.entries(manual).map(([a,b])=>[a,b,byT[a]?'yes':'no',nodeByName.has(norm(b))?'yes':'**NO**']));

h('## 9. Checks');
table(['Check','Result'],[
 ['WSI listed for more than one territory',dupWsi.length?dupWsi.map(([w,t])=>w+': '+t.join(', ')).join('; '):'none'],
 ['WSIs not matched by their own node',bad.filter(b=>b[0]==='miss').length],
 ['WSIs matched by another node',cross?crossList.slice(0,20).map(([k,w,t])=>`${w} (${t}) by ${k}`).join('; '):'0'],
 ['Country codes guessed from data (name not found in '+ISO_NAME+')',problems.filter(x=>x.includes('guessed')).length]]);
// Run history: newest run first, previous runs kept below. Each run sits between markers and runs are
// separated by a horizontal rule. Headings of a run are shifted one level down (run = ##, sections = ###).
const RUN_START='<!-- run:start -->',RUN_END='<!-- run:end -->';
const runBody=L.join('\n').replace(/\n{3,}/g,'\n\n').trim().split('\n').map(l=>/^#{1,5} /.test(l)?'#'+l:l).join('\n');
const previousRuns=[];
if(fs.existsSync(D+MD_FILE)){
 const old=fs.readFileSync(D+MD_FILE,'utf8');let i=0;
 while((i=old.indexOf(RUN_START,i))>=0){const j=old.indexOf(RUN_END,i);if(j<0)break;previousRuns.push(old.slice(i+RUN_START.length,j).trim());i=j}}
const allRuns=[runBody,...previousRuns];
const cell=(run,label)=>{const line=run.split('\n').find(l=>l.startsWith('| '+label+' | '));return line?line.slice(label.length+5).replace(/ \|$/,'').trim():''};
fs.writeFileSync(D+MD_FILE,[
 '# WIGOS nodes / WSI: data issues and special cases','',
 '> Generated by `gen_wigos_yml.js`. One section per run, newest first. Do not edit by hand: re-run the script.','',
 '## Runs','',
 '| Run | Valid WSIs | Invalid WSIs | Nodes | Territories without node | WSIs matched by another node |',
 '|---|---|---|---|---|---|',
 ...allRuns.map(r=>'| '+[(r.match(/^## Run (.*)$/m)||[])[1]||'?',cell(r,'Valid WSIs in export'),cell(r,'Invalid WSIs'),cell(r,'Nodes written to YAML'),
   cell(r,'Territories without node centre-id (stations not in YAML)'),cell(r,'Verification: WSIs matched by another node')].join(' | ')+' |'),
 '',
 ...allRuns.flatMap(r=>['---','',RUN_START,'',r,'',RUN_END,''])].join('\n'));

// ---------------------------------------------------------------------------------------------
// Console report
const say=(label,n,list)=>console.log(`- ${label}: ${n}`+(list&&list.length?'\n    '+list.slice(0,8).join('\n    ')+(list.length>8?`\n    … (${list.length-8} more, see ${MD_FILE})`:''):''));
console.log(`Wrote ${YML_FILE} (${ordered.length} nodes) and ${MD_FILE}`);
console.log('Oddities:');
say('invalid WSIs (skipped)',invalid.length,invalid.map(x=>`line ${x.line}: ${x.w} (${x.t})`));
say('territories without node centre-id (not in YAML)',skipped.length,skipped.map(x=>`${x.t} (${territoryCount[x.t]} station${territoryCount[x.t]>1?'s':''})`));
say('territories not found in node file',noNode.length,noNode);
say('nodes with no station in export',nodesWithoutTerritory.length,nodesWithoutTerritory.map(n=>n[0]));
say('country codes used by several territories',sharedCodes.length,sharedCodes.map(([c,o])=>`${c}: `+Object.entries(o).map(([t,w])=>`${t} (${w.length})`).join(', ')));
say('country codes with several issue numbers',issueInfo.length,issueInfo.map(x=>`${x.t} (${x.own}): ${x.issues.length} issue numbers${x.combined?' → combined regex':''}`));
say('same local ID under many issue numbers',repLocal.length,repLocal.map(x=>`${x.t}: 0-${x.iss}-*-${x.local} (${x.n} issue numbers)`));
say('issuer-like issue numbers (0-NNN-20000-…)',issuerLike.length,uniq(issuerLike.map(r=>r[1])).map(t=>`${t} (${issuerLike.filter(r=>r[1]===t).length})`));
say('leading-zero issue numbers / zero local IDs',leadingZero.length+placeholder.length,uniq([...leadingZero,...placeholder].map(r=>r[0]+' ('+r[1]+')')));
say('issuer ≥20000 with issue ≠ 0',longIssueNZ.length,longIssueNZ.map(r=>r[0]+' ('+r[1]+')'));
say('rare issuers',unknownLong.length,unknownLong);
say('centre-ids that are only proposals',unconfirmed.length);
say('country codes guessed from data',problems.filter(x=>x.includes('guessed')).length,problems.filter(x=>x.includes('guessed')));
console.log(`Verification: ${bad.filter(b=>b[0]==='miss').length} WSIs not matched by own node, ${cross} matched by another node.`);
function topAlt(r){let d=0,c=false;for(let i=0;i<r.length;i++){const ch=r[i];if(ch==='\\'){i++;continue}if(ch==='[')c=true;else if(ch===']')c=false;else if(!c){if(ch==='(')d++;else if(ch===')')d--;else if(ch==='|'&&d===0)return true}}return false}
