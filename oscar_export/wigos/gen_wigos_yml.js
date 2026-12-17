const fs=require('fs');
// File names come from wigos_config.json (next to this script), or from the config file given as first argument:
//   node gen_wigos_yml.js [path/to/config.json [results_dir [issuer_rules_json]]]
// Reference files (nodes, name_mapping, issuer_mapping, overrides, iso_codes) are next to the config file. The station
// files (export, issuer_export) are read from results_dir, and the outputs (result, report) are written there
// (default: the config file's folder). Node allocation rules: docs/wsi_node_allocation.md.
const path=require('path');
const CONFIG_FILE=path.resolve(process.argv[2]||path.join(__dirname,'wigos_config.json'));
if(!fs.existsSync(CONFIG_FILE)){console.error('Config file not found: '+CONFIG_FILE);process.exit(1)}
const cfg=JSON.parse(fs.readFileSync(CONFIG_FILE,'utf8'));
for(const k of ['export','issuer_export','nodes','name_mapping','issuer_mapping','overrides','iso_codes','result','report'])if(typeof cfg[k]!=='string'||!cfg[k]){console.error(`${path.basename(CONFIG_FILE)}: missing "${k}"`);process.exit(1)}
const D=path.dirname(CONFIG_FILE)+path.sep;                                 // reference files
const R=path.resolve(process.argv[3]||path.dirname(CONFIG_FILE))+path.sep;  // station files and outputs
const EXPORT_FILE=cfg.export, ISSUER_EXPORT_FILE=cfg.issuer_export, NODES_FILE=cfg.nodes, MAPPING_FILE=cfg.name_mapping;
const ISSUER_MAPPING_FILE=cfg.issuer_mapping, OVERRIDES_FILE=cfg.overrides, ISO_NAME=cfg.iso_codes;
const YML_FILE=cfg.result, MD_FILE=cfg.report;
const strip=s=>s.replace(/^﻿/,'');
// Comma-separated line; a field holding a comma or a quote is in double quotes ("" for a quote).
const csvSplit=l=>{const out=[];let f='',q=false;for(let i=0;i<l.length;i++){const c=l[i];if(q){if(c==='"'){if(l[i+1]==='"'){f+='"';i++}else q=false}else f+=c}else if(c==='"')q=true;else if(c===','){out.push(f);f=''}else f+=c}out.push(f);return out};
const nodes=strip(fs.readFileSync(D+NODES_FILE,'utf8')).split(/\r?\n/).slice(1).filter(Boolean).map(l=>csvSplit(l).map(f=>f.trim()));
// Territory as given in the export, trimmed; a 3-letter ISO code is upper-cased so that 'dnk' and 'DNK' are the same territory.
const fix=t=>{t=t.trim();return /^[A-Za-z]{3}$/.test(t)&&isoByAlpha3.has(t.toUpperCase())?t.toUpperCase():t};
const norm=s=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^\x20-\x7e]/g,'').toLowerCase().trim();
// Territory names that differ between the export and the node file: name_mapping_file (export_name,node_name, comma-separated, UTF-8).
if(!fs.existsSync(D+MAPPING_FILE)){console.error(MAPPING_FILE+' not found');process.exit(1)}
const manual={};
for(const [i,l] of strip(fs.readFileSync(D+MAPPING_FILE,'utf8')).split(/\r?\n/).entries()){
 if(i===0||!l.trim())continue;
 const [a,b,...rest]=csvSplit(l).map(x=>x.trim());
 if(!a||!b||rest.some(Boolean)){console.error(`${MAPPING_FILE} line ${i+1}: expected "export name,node name", got: ${l}`);process.exit(1)}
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
const MAX_ISSUES=20;            // a country code with more issue numbers than this gets combined regexes (cut at MAX_RX)
const VALID_WSI=/^0-\d+-\d+-[^\s;]+$/;
const LONG_ISSUERS=new Set(['20000','20001','20002','20008','20010','21000']); // non-country issuers seen in WIGOS
const MAX_RX=256;              // longest regex built from a list (WSIs, issue numbers); longer ones are cut

// ---------------------------------------------------------------------------------------------
// Helpers
const escRx=s=>[...s].map(esc).join('');
const wrap=r=>topAlt(r)?'(?:'+r+')':r;
const numSort=(a,b)=>(+a-+b)||a.localeCompare(b);
const uniq=a=>[...new Set(a)];
const parts=w=>{const p=w.split('-');return{iss:p[1],issue:p[2],local:p.slice(3).join('-')}};
// A list as regexes <pre><list><suf> of at most MAX_RX characters: the sorted items are cut into consecutive runs,
// each as long as fits (a single item too long for MAX_RX gets its own regex).
const cutRx=(pre,suf,items)=>{const rx=l=>pre+wrap(re(l))+suf;
 const one=rx(items);if(one.length<=MAX_RX)return [one];
 const ids=uniq(items).sort(),out=[];let a=0;
 while(a<ids.length){let b=a+1;while(b<ids.length&&rx(ids.slice(a,b+1)).length<=MAX_RX)b++;out.push(rx(ids.slice(a,b)));a=b}
 return out};
// Exact WSIs of one issuer (local parts after 0-<issuer>-)
const exactRx=(iss,locals)=>cutRx('^0-'+iss+'-','$',locals);
const ranges=list=>{ // "0, 1, 2, 3, 7" -> "0-3, 7" (only for plain numbers without leading zeros)
 const plain=list.filter(x=>/^(0|[1-9]\d*)$/.test(x)).map(Number).sort((a,b)=>a-b),other=list.filter(x=>!/^(0|[1-9]\d*)$/.test(x));
 const out=[];for(let i=0;i<plain.length;){let j=i;while(j+1<plain.length&&plain[j+1]===plain[j]+1)j++;out.push(j>i?plain[i]+'–'+plain[j]:''+plain[i]);i=j+1}
 return out.concat(other).join(', ')};
const mdEsc=s=>String(s).replace(/\|/g,'\\|');
const code=s=>'`'+s+'`';

// ---------------------------------------------------------------------------------------------
// Raw files (for line numbers and format checks)
// The export is read as UTF-8 when it is valid UTF-8, otherwise as Mac Roman (the encoding of the OSCAR/Surface export).
const rawExportBytes=fs.readFileSync(R+EXPORT_FILE);
let exportEncoding;
const rawExportText=(()=>{
 if(!rawExportBytes.some(b=>b>127)){exportEncoding='ASCII';return rawExportBytes.toString('latin1')}
 try{const t=new TextDecoder('utf-8',{fatal:true}).decode(rawExportBytes);exportEncoding='UTF-8';return t}
 catch{exportEncoding='Mac Roman (not UTF-8)';return new TextDecoder('macintosh').decode(rawExportBytes)}})();
const rawExport=rawExportText.split(/\r?\n/);
const rawNodesText=fs.readFileSync(D+NODES_FILE,'utf8');
const exportRows=rawExport.slice(1).map((l,i)=>({line:i+2,f:csvSplit(l)})).filter(r=>r.f.some(x=>x.trim()));
const emptyRows=rawExport.slice(1).filter(l=>l!==''&&!csvSplit(l).some(x=>x.trim())).length;
const spacedFields=[];for(const [file,lines] of [[EXPORT_FILE,rawExport],[NODES_FILE,strip(rawNodesText).split(/\r?\n/)]])
 lines.forEach((l,i)=>csvSplit(l).forEach(x=>{if(x!==x.trim())spacedFields.push({file,line:i+1,value:x})}));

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
  // one regex per issue number; above MAX_ISSUES combined regexes
  const issues=uniq(mine.map(w=>parts(w).issue)).sort(numSort);
  if(issues.length<=MAX_ISSUES)for(const i of issues)ownPats.push('^'+pre+escRx(i)+'-.*$');
  else ownPats.push(...cutRx('^'+pre,'-.*$',issues));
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
// A node with no station in the export (e.g. all its stations belong to an issuer) keeps the catch-all of its own
// country code, so that its future stations match, unless a station of another territory uses that code.
for(const n of nodesWithoutTerritory){
 const c=isoOf(n[0])||Object.entries(manual).filter(([a,b])=>norm(b)===norm(n[0])).map(([a])=>isoOf(a)).find(Boolean);
 n.keep=null;if(!c)continue;
 const pre='0-'+c.numeric+'-';
 if(allT.some(([w])=>w.startsWith(pre))){n.keep='none: code '+c.numeric+' used by another territory';continue}
 const e=out[n[1]]??={territory:[],iso3:[],patterns:[],wsi:[],all:[]};
 e.territory.push(n[0]);e.iso3.push(c.alpha3);e.patterns.push('^'+pre+'.*$');n.keep='^'+pre+'.*$'}

// ---------------------------------------------------------------------------------------------
// Issuer nodes, overrides, YAML + verification. Rules: docs/wsi_node_allocation.md.
const q=s=>"'"+s.replace(/'/g,"''")+"'";
const readRefCsv=file=>{if(!fs.existsSync(D+file)){console.error(file+' not found');process.exit(1)}
 return strip(fs.readFileSync(D+file,'utf8')).split(/\r?\n/).slice(1).map((l,i)=>({line:i+2,f:csvSplit(l).map(x=>x.trim())})).filter(r=>r.f.some(Boolean))};
const fail=msg=>{console.error(msg);process.exit(1)};
// Issuer rules used to build the issuer file (oscar_export/wigos.py ISSUER_RULES):
// [{issuer, rule (description), regex, list?, list_source?, list_updated?, list_centre_id?, accept?}]
// regex null: the rule is a list, the file "list" in the reference folder (answer of the OceanOPS API: wigosIds). The
// issuer's node accepts exactly the WSIs of its list, with no catch-all. "accept": an extra accept pattern of the node.
const issuerLists={};   // issuer -> {rule, wsis}
const ISSUER_RULES=(process.argv[4]?JSON.parse(process.argv[4]):[]).map(r=>{
 if(r.regex!==null){const rx=new RegExp(r.regex);return {...r,test:w=>rx.test(w)}}
 if(!r.list)return {...r,test:()=>false};
 if(!fs.existsSync(D+r.list))fail(r.list+' not found');
 const wsis=uniq(JSON.parse(fs.readFileSync(D+r.list,'utf8')).wigosIds||[]);
 if(!wsis.length)fail(r.list+': no WSI in "wigosIds"');
 const set=new Set(wsis);issuerLists[r.issuer]={rule:r,wsis};return {...r,test:w=>set.has(w)}});
const issuerAccept={};for(const r of ISSUER_RULES)if(r.accept)(issuerAccept[r.issuer]??=[]).push(r.accept);
const ruleOf=st=>{for(const r of ISSUER_RULES)if(r.issuer===st.issuer&&r.test(st.wsi))return {rule:r,where:'primary'};
 for(const w of st.secondary)for(const r of ISSUER_RULES)if(r.issuer===st.issuer&&r.test(w))return {rule:r,where:'secondary',wsi:w};
 return null};
// Issuer -> centre-id (issuer_mapping: issuer,wis2_node_wigos,node_source,alternate)
const issuerRows=readRefCsv(ISSUER_MAPPING_FILE);
const issuerNode=new Map();
for(const r of issuerRows){if(issuerNode.has(r.f[0]))fail(`${ISSUER_MAPPING_FILE} line ${r.line}: issuer "${r.f[0]}" listed twice`);issuerNode.set(r.f[0],r.f[1]||'')}
const territoryIds=new Set(nodes.map(n=>n[1]).filter(Boolean));
const issuerIds=new Set([...issuerNode.values()].filter(Boolean));
for(const id of issuerIds)if(territoryIds.has(id))fail(`${ISSUER_MAPPING_FILE}: centre-id ${id} is also in ${NODES_FILE}`);
// Stations attached to an issuer (issuer_export: wigos_id_tx,issuer,secondary_1,...)
const issuerStations=[],issuerInvalid=[];
if(fs.existsSync(R+ISSUER_EXPORT_FILE))strip(fs.readFileSync(R+ISSUER_EXPORT_FILE,'utf8')).split(/\r?\n/).slice(1).forEach((l,i)=>{
 const f=csvSplit(l).map(x=>x.trim());if(!f[0])return;
 const st={line:i+2,wsi:f[0],issuer:f[1]||'',secondary:f.slice(2).filter(Boolean)};
 for(const w of [st.wsi,...st.secondary])if(!VALID_WSI.test(w))issuerInvalid.push({line:st.line,w,issuer:st.issuer});
 issuerStations.push(st)});
// Secondary WSIs of the territory stations (export columns 3+): not in the YAML, used to apply the overrides
const territorySecondary=uniq(exportRows.flatMap(r=>r.f.slice(2).map(x=>x.trim()).filter(w=>VALID_WSI.test(w))));
const territoryWsi=new Set(allT.map(r=>r[0]));
const issuerOut={},issuerNoNode=[];
for(const st of issuerStations){const id=issuerNode.get(st.issuer);
 if(!id){issuerNoNode.push(st);continue}
 const e=issuerOut[id]??={issuer:st.issuer,stations:[],wsi:[]};e.stations.push(st);
 e.wsi.push(...[st.wsi,...st.secondary].filter(w=>VALID_WSI.test(w)))}
// An issuer with a list or an extra accept pattern has a node even with no station in the harvest
for(const i of uniq([...Object.keys(issuerLists),...Object.keys(issuerAccept)])){const id=issuerNode.get(i);
 if(id)issuerOut[id]??={issuer:i,stations:[],wsi:[]}}
const listNoNode=Object.keys(issuerLists).filter(i=>!issuerNode.get(i));
for(const e of Object.values(issuerOut)){const list=issuerLists[e.issuer];
 if(list)e.wsi.push(...list.wsis.filter(w=>VALID_WSI.test(w)));
 const wsis=uniq(e.wsi),pats=[...(issuerAccept[e.issuer]||[])];
 // without a list, a non-country issuer prefix (0-NNNNN-<issue>-) that no territory station uses gets a catch-all
 let rxs=pats.map(p=>new RegExp(p));const left=w=>!rxs.some(r=>r.test(w));
 if(!list)for(const pi of uniq(wsis.filter(left).map(w=>{const x=parts(w);return x.iss+'-'+x.issue})).sort()){const [iss,issue]=pi.split('-');
  if(iss.length>3&&![...territoryWsi].some(w=>w.startsWith('0-'+pi+'-')))pats.push('^0-'+escRx(iss)+'-'+escRx(issue)+'-.*$')}
 rxs=pats.map(p=>new RegExp(p));
 const byIss={};for(const w of wsis.filter(left)){const iss=parts(w).iss;(byIss[iss]??=[]).push(w.slice(('0-'+iss+'-').length))}
 for(const iss of Object.keys(byIss).sort(numSort))pats.push(...exactRx(iss,byIss[iss]));
 e.all=wsis;e.patterns=pats}

// All nodes: centre-id -> {territory (null for an issuer node), accept, reject, own (WSIs it must accept)}
const all={};
for(const k of Object.keys(out)){const e=out[k];
 const pats=uniq(e.patterns);
 const byIss={};for(const w of e.wsi){const iss=parts(w).iss;(byIss[iss]??=[]).push(w.slice(('0-'+iss+'-').length))}
 for(const iss of Object.keys(byIss).sort(numSort))pats.push(...exactRx(iss,byIss[iss]));
 all[k]={kind:'territory',territory:e.iso3.join(' / ').toLowerCase(),accept:pats,own:e.all}}
for(const [k,e] of Object.entries(issuerOut))all[k]={kind:'issuer',issuer:e.issuer,territory:null,accept:e.patterns,own:e.all};
// Owner of each known WSI: issuer node first, then territory node
const ownerOf=new Map(),labelOf=new Map();
for(const [k,n] of Object.entries(all))if(n.kind==='issuer')for(const w of n.own){ownerOf.set(w,k);labelOf.set(w,'issuer '+n.issuer)}
for(const [k,n] of Object.entries(all))if(n.kind==='territory')for(const w of n.own)if(!ownerOf.has(w))ownerOf.set(w,k);
for(const [w,t] of allT)if(!labelOf.has(w))labelOf.set(w,t);
// Overrides (wsi_pattern,wis2_node_wigos,reason,source,date): win over the issuer and territory rules
const overrides=readRefCsv(OVERRIDES_FILE).map(r=>{const [pat,id,reason,source,date]=r.f;const at=`${OVERRIDES_FILE} line ${r.line}`;
 if(!pat||!id||!reason||!source)fail(`${at}: wsi_pattern, wis2_node_wigos, reason and source are required`);
 if(!/^\^.*\$$/.test(pat))fail(`${at}: the pattern must be anchored (^...$): ${pat}`);
 let rx;try{rx=new RegExp(pat)}catch(e){fail(`${at}: invalid regex ${pat}: ${e.message}`)}
 if(!territoryIds.has(id)&&!issuerIds.has(id))fail(`${at}: unknown centre-id ${id} (not in ${NODES_FILE} or ${ISSUER_MAPPING_FILE})`);
 return {line:r.line,pat,rx,id,reason,source,date:date||'',wsis:[],moved:[]}});
const known=uniq([...ownerOf.keys(),...territorySecondary]);
const overrideOf=new Map();
for(const w of known){const m=overrides.filter(o=>o.rx.test(w));if(!m.length)continue;
 if(uniq(m.map(o=>o.id)).length>1)fail(`${OVERRIDES_FILE}: ${w} is forced to several centre-ids (lines ${m.map(o=>o.line).join(', ')})`);
 overrideOf.set(w,m[0]);for(const o of m)o.wsis.push(w)}
const isoOfId=id=>{const c=uniq(nodes.filter(n=>n[1]===id).map(n=>isoOf(n[0])?.alpha3).filter(Boolean));return c.length?c.join(' / ').toLowerCase():null};
for(const o of overrides){
 all[o.id]??={kind:issuerIds.has(o.id)?'issuer':'territory',territory:issuerIds.has(o.id)?null:isoOfId(o.id),accept:[],own:[]};
 if(!all[o.id].accept.includes(o.pat))all[o.id].accept.push(o.pat)}
for(const [w,o] of overrideOf){const before=ownerOf.get(w);ownerOf.set(w,o.id);if(before!==o.id)o.moved.push([w,before||'(no node)'])}
// Reject: a WSI that a node's accept patterns match but that belongs to another node through an issuer or an override.
// (Overlaps between two territory nodes are not fixed: they are reported below.)
// Override patterns are rejected as they are; exact WSIs are grouped in one regex per issuer, like accept.
for(const n of Object.values(all)){n.acceptRx=n.accept.map(p=>new RegExp(p));n.reject=[];n.rejectOwner=[]}
const moved=[...ownerOf].filter(([w,k])=>overrideOf.has(w)||all[k].kind==='issuer');
for(const [k,n] of Object.entries(all)){const exact={};
 for(const [w,owner] of moved){
  if(owner===k||!n.acceptRx.some(r=>r.test(w)))continue;
  const o=overrideOf.get(w);
  if(o){if(!n.reject.includes(o.pat)){n.reject.push(o.pat);n.rejectOwner.push(owner)}continue}
  const iss=parts(w).iss;(exact[iss]??=[]).push([w,owner])}
 for(const iss of Object.keys(exact).sort(numSort)){const ws=exact[iss];
  for(const r of exactRx(iss,ws.map(([w])=>w.slice(('0-'+iss+'-').length)))){
   const rr=new RegExp(r);n.reject.push(r);n.rejectOwner.push(uniq(ws.filter(([w])=>rr.test(w)).map(x=>x[1])).join(', '))}}}
for(const n of Object.values(all))n.rejectRx=n.reject.map(p=>new RegExp(p));
const accepts=(n,w)=>n.acceptRx.some(r=>r.test(w))&&!n.rejectRx.some(r=>r.test(w));

const ordered=Object.keys(all).sort();let y='';
const bad=[];
for(const [w,k] of ownerOf)if(!accepts(all[k],w))bad.push(['miss',k,w]);
for(const k of ordered){const n=all[k];
 y+=`${k}:\n  territory: ${n.territory===null?'null':q(n.territory)}\n  wsi-patterns:\n    accept:\n`+n.accept.map(p=>'      - '+q(p)).join('\n')+'\n';
 if(n.reject.length)y+='    reject:\n'+n.reject.map(p=>'      - '+q(p)).join('\n')+'\n'}
let cross=0;const crossList=[];
for(const k of ordered){const n=all[k];
 for(const [w,owner] of ownerOf){if(owner===k)continue;if(accepts(n,w)){cross++;crossList.push([k,w,labelOf.get(w)||owner])}}}
fs.writeFileSync(R+YML_FILE,'# WIGOS node -> WSI regex patterns (accept, then reject)\n# Generated by gen_wigos_yml.js from '+EXPORT_FILE+', '+ISSUER_EXPORT_FILE+' and the reference files\n'+y);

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
const stamp=(d,sec)=>`${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`+(sec?':'+pad(d.getUTCSeconds()):'')+' UTC';
const runStamp=stamp(new Date(),true);
const fileDate=(dir,fn)=>stamp(fs.statSync(dir+fn).mtime,false);
p('# WSI harvest report');
p('');
p('Run '+runStamp+'.');
p('');
p(`> Inputs: \`${EXPORT_FILE}\` (modified ${fileDate(R,EXPORT_FILE)}), \`${ISSUER_EXPORT_FILE}\`, \`${NODES_FILE}\` (modified ${fileDate(D,NODES_FILE)}), \`${ISSUER_MAPPING_FILE}\`, \`${OVERRIDES_FILE}\` (${overrides.length} line${overrides.length===1?'':'s'}), \`${ISO_NAME}\` (downloaded ${isoData.generated.slice(0,10)}). Output: \`${YML_FILE}\`. Settings: MAX_ISSUES=${MAX_ISSUES}, MAX_RX=${MAX_RX}.`);

h('## Summary');
table(['Item','Value'],[
 ['Valid WSIs in export',allT.length],['Invalid WSIs',invalid.length],['Territories in export',Object.keys(byT).length],
 ['Nodes written to YAML',ordered.length],
 ['Stations attached to an issuer',issuerStations.length],
 ['Issuer nodes written to YAML',Object.keys(issuerOut).length],
 ['Overrides',overrides.length],
 ['Rejects written to YAML',Object.values(all).reduce((s,n)=>s+n.reject.length,0)],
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
p(`Territories in \`${NODES_FILE}\` with an empty \`wis2_node_wigos\`. Their stations are **not in the YAML**.`);p('');
table(['Territory','Name','Stations in export','Prefixes used','Source'],skipped.map(({t,node})=>[t,node[0],territoryCount[t]||0,prefixesOf(byT[t]),node[2]||'']));
const noIdNoStation=nodes.filter(n=>!n[1]&&!skipped.some(s=>s.node===n));
if(noIdNoStation.length){p('');p('Without centre-id and without station in the export: '+noIdNoStation.map(n=>n[0]).join(', ')+'.')}
h('### Territories in the export not found in the node file');
table(['Territory','Stations'],noNode.map(t=>[t,territoryCount[t]]));
h('### Nodes in the node file with no station in the export');
p('Kept in the YAML with the catch-all of their own country code, so that their future stations match.');p('');
table(['Territory','Centre-id','Pattern kept'],nodesWithoutTerritory.map(n=>[n[0],code(n[1]),n.keep?(n.keep.startsWith('^')?code(n.keep):n.keep):'none: no ISO code']));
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
p(`Each issue number gets its own regex (\`^0-NNN-<issue>-.*$\`). Above ${MAX_ISSUES} issue numbers, the issue numbers are combined, in regexes of at most ${MAX_RX} characters.`);p('');
table(['Territory','Node','Code','Stations','Issue numbers','Count','Regex'],issueInfo.sort((a,b)=>b.issues.length-a.issues.length||a.t.localeCompare(b.t)).map(x=>
 [x.t,code(x.node),x.own,x.count,ranges(x.issues),x.issues.length,x.combined?x.pats.length+' combined (see YAML)':x.pats.length+' separate']));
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
h('## 10. Issuer nodes');
p(`Stations with a WSI of a listed issuer, as primary or as secondary WSI, belong to the issuer's node and not to their territory: they are in \`${ISSUER_EXPORT_FILE}\`, not in \`${EXPORT_FILE}\`. All their WSIs, primary and secondary, are in that node. Rules: \`docs/wsi_node_allocation.md\`.`);p('');
const patCell=(i,ps)=>issuerLists[i]?`${ps.length} patterns, see the YAML`:ps.map(code).join(', ');
table(['Issuer','Centre-id','Stations','WSIs (primary and secondary, and its list)','Patterns'],Object.entries(issuerOut).map(([k,e])=>[e.issuer,code(k),e.stations.length,e.all.length,patCell(e.issuer,e.patterns)]));
for(const [i,l] of Object.entries(issuerLists)){const r=l.rule,id=issuerNode.get(i),primaries=new Set(issuerStations.map(st=>st.wsi)),inHarvest=l.wsis.filter(w=>primaries.has(w)).length;
 h(`### List of issuer ${i}`);
 table(['Item','Value'],[['Rule',r.rule],['File',code(r.list)],['Taken from',r.list_source||''],['Updated (API)',r.list_updated||''],
  ['WSIs in the list',l.wsis.length],['Of which primary WSIs of harvested stations',inHarvest],
  ['Centre-id given by the API (WIS2)',r.list_centre_id?code(r.list_centre_id):''],
  ['Centre-id used (from '+ISSUER_MAPPING_FILE+')',id?code(id):'**none: not in the YAML**']]);
 // the WIGOS node of a WIS2 centre-id is that centre-id followed by -wigos
 if(r.list_centre_id&&id&&r.list_centre_id+'-wigos'!==id){p('');p(`**The API gives the centre-id ${code(r.list_centre_id)}, so the node should be ${code(r.list_centre_id+'-wigos')}, but ${ISSUER_MAPPING_FILE} gives ${code(id)}.**`)}}
{const label=st=>{const m=ruleOf(st);return m?`${m.where}: ${m.rule.rule}`:'(rule not given)'};
 h('### Stations per rule');
 p('The first rule matched, on the primary WSI first, then on the secondary WSIs.');p('');
 const cnt={};for(const st of issuerStations){const k=st.issuer+'|'+label(st);cnt[k]=(cnt[k]||0)+1}
 table(['Issuer','Rule','Stations'],Object.entries(cnt).map(([k,n])=>[...k.split('|'),n]));
 h('### Stations not attached by the first rule of their issuer on their primary WSI');
 const firstOf=i=>ISSUER_RULES.find(r=>r.issuer===i);
 table(['Primary WSI','Issuer','Rule','Secondary WSIs'],issuerStations.filter(st=>{const m=ruleOf(st);return !(m&&m.rule===firstOf(st.issuer)&&m.where==='primary')})
  .map(st=>{const m=ruleOf(st);return [code(st.wsi),st.issuer,m?(m.where==='secondary'?`secondary ${code(m.wsi)}: `:'primary: ')+m.rule.rule:'(rule not given)',st.secondary.map(code).join(', ')]}))}
if(issuerNoNode.length){h('### Issuers without centre-id');p(`Not in \`${ISSUER_MAPPING_FILE}\`, or with an empty centre-id. Their stations are **not in the YAML**.`);p('');
 table(['Issuer','Stations'],Object.entries(issuerNoNode.reduce((m,st)=>(m[st.issuer]=(m[st.issuer]||0)+1,m),{})))}
if(listNoNode.length){h('### Issuer lists without centre-id');p(`Not in \`${ISSUER_MAPPING_FILE}\`: the WSIs of these lists are **not in the YAML**.`);p('');
 table(['Issuer','WSIs in the list'],listNoNode.map(i=>[i,issuerLists[i].wsis.length]))}
if(issuerInvalid.length){h('### Invalid WSIs in the issuer file');p('Left out of the YAML.');p('');table(['Line','WSI','Issuer'],issuerInvalid.map(x=>[x.line,code(x.w),x.issuer]))}

h('## 11. Overrides');
p(`Manual allocations from \`${OVERRIDES_FILE}\`. They win over the issuer and territory rules.`);p('');
table(['Line','Pattern','Centre-id','Reason','Source','Date','WSIs matched','Moved from another node'],overrides.map(o=>[o.line,code(o.pat),code(o.id),o.reason,o.source,o.date,o.wsis.length||'**0: matches no known WSI**',
 o.moved.length?o.moved.slice(0,10).map(([w,k])=>`${code(w)} (${k})`).join(', ')+(o.moved.length>10?` … ${o.moved.length-10} more`:''):'']));

h('## 12. Rejects');
p('WSIs that a node\'s accept patterns match but that belong to another node, through an issuer or an override.');p('');
table(['Centre-id','Reject','Belongs to'],ordered.flatMap(k=>all[k].reject.map((r,i)=>[code(k),code(r),code(all[k].rejectOwner[i])])));

// Only the latest run is kept: earlier reports are in the git history of the file.
fs.writeFileSync(R+MD_FILE,L.join('\n').replace(/\n{3,}/g,'\n\n').trim()+'\n');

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
say('stations attached to an issuer',issuerStations.length,Object.entries(issuerOut).map(([k,e])=>`${e.issuer} -> ${k}: ${e.stations.length} stations, ${e.all.length} WSIs`));
say('issuers without centre-id',uniq(issuerNoNode.map(st=>st.issuer)).length,uniq(issuerNoNode.map(st=>st.issuer)));
say('overrides',overrides.length,overrides.map(o=>`${o.pat} -> ${o.id}: ${o.wsis.length} WSIs`));
say('rejects',Object.values(all).reduce((s,n)=>s+n.reject.length,0));
console.log(`Verification: ${bad.filter(b=>b[0]==='miss').length} WSIs not matched by own node, ${cross} matched by another node.`);
function topAlt(r){let d=0,c=false;for(let i=0;i<r.length;i++){const ch=r[i];if(ch==='\\'){i++;continue}if(ch==='[')c=true;else if(ch===']')c=false;else if(!c){if(ch==='(')d++;else if(ch===')')d--;else if(ch==='|'&&d===0)return true}}return false}
