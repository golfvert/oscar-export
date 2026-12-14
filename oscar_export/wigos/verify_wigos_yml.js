// Independent check of the YAML produced by gen_wigos_yml.js (no code shared with it).
// For every WSI of the export: run all regexes of the YAML, find the node(s) that match, and compare
// the node's territory with the territory listed for that WSI in the export:
// by ISO alpha-3: the export territory (full name or 3-letter code) -> iso_codes_file -> alpha-3, compared with the
// "territory" of the matching node. The node file and name mapping file are only used to know which territories
// have a node centre-id (a WSI of a territory without centre-id must match no node).
// Writes one line per WSI to verify_output_file and prints a summary.
//
// Usage: node verify_wigos_yml.js [path/to/config.json]
// Exit code: 0 if no error, 1 otherwise.
const fs=require('fs');
const path=require('path');

// ---------------------------------------------------------------------------------------------
// Config
const CONFIG_FILE=path.resolve(process.argv[2]||path.join(__dirname,'wigos_config.json'));
if(!fs.existsSync(CONFIG_FILE)){console.error('Config file not found: '+CONFIG_FILE);process.exit(1)}
const cfg=JSON.parse(fs.readFileSync(CONFIG_FILE,'utf8'));
for(const k of ['export_file','nodes_file','name_mapping_file','iso_codes_file','yaml_output_file','verify_output_file'])
 if(typeof cfg[k]!=='string'||!cfg[k]){console.error(`${path.basename(CONFIG_FILE)}: missing "${k}"`);process.exit(1)}
const D=path.resolve(path.dirname(CONFIG_FILE),cfg.folder||'.')+path.sep;
for(const k of ['export_file','nodes_file','name_mapping_file','iso_codes_file','yaml_output_file'])
 if(!fs.existsSync(D+cfg[k])){console.error(`${cfg[k]} not found`);process.exit(1)}

// ---------------------------------------------------------------------------------------------
// Helpers
const stripBom=s=>s.replace(/^﻿/,'');
const key=s=>s.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/\s*\(the\)\s*$/,'').replace(/^the\s+/,'').replace(/\s+/g,' ').trim();
// Comma-separated line; a field holding a comma or a quote is in double quotes ("" for a quote).
const csvSplit=l=>{const out=[];let f='',q=false;for(let i=0;i<l.length;i++){const c=l[i];if(q){if(c==='"'){if(l[i+1]==='"'){f+='"';i++}else q=false}else f+=c}else if(c==='"')q=true;else if(c===','){out.push(f);f=''}else f+=c}out.push(f);return out};
const readCsv=file=>stripBom(fs.readFileSync(D+file,'utf8')).split(/\r?\n/).slice(1).filter(l=>l.trim()).map(l=>csvSplit(l).map(x=>x.trim()));
const csvField=s=>/[;"\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;

// ---------------------------------------------------------------------------------------------
// YAML (structure written by gen_wigos_yml.js):
// <node-id>:
//   territory: '<iso alpha-3, lowercase>'   (several: 'cuw / sxm')
//   wsi_patterns:
//     - '<regex>'
const unq=(v,line)=>{const m=v.match(/^'((?:[^']|'')*)'$/);if(!m)throw new Error(`${cfg.yaml_output_file} line ${line}: expected a quoted value, got ${v}`);return m[1].replace(/''/g,"'")};
const yamlNodes=[];{let cur=null,inList=false;
 fs.readFileSync(D+cfg.yaml_output_file,'utf8').split(/\r?\n/).forEach((l,i)=>{const line=i+1;let m;
  if(!l.trim()||/^\s*#/.test(l))return;
  if((m=l.match(/^([^\s:][^:]*):\s*$/))){cur={id:m[1],name:null,iso:null,patterns:[],line};yamlNodes.push(cur);inList=false;return}
  if(!cur)throw new Error(`${cfg.yaml_output_file} line ${line}: content before the first node`);
  if((m=l.match(/^  territory:\s*(.*)$/))){cur.iso=unq(m[1],line);inList=false;return}
  if(/^  wsi_patterns:\s*$/.test(l)){inList=true;return}
  if(inList&&(m=l.match(/^    - (.*)$/))){const p=unq(m[1],line);
   try{cur.patterns.push({src:p,rx:new RegExp(p)})}catch(e){throw new Error(`${cfg.yaml_output_file} line ${line}: invalid regex ${p}: ${e.message}`)}return}
  throw new Error(`${cfg.yaml_output_file} line ${line}: unexpected line: ${l}`)})}
const yamlErrors=[];
for(const n of yamlNodes){if(!n.iso)yamlErrors.push(`${n.id}: no territory`);else if(!/^[a-z]{3}( \/ [a-z]{3})*$/.test(n.iso))yamlErrors.push(`${n.id}: territory is not lowercase 3-letter code(s): ${n.iso}`);if(!n.patterns.length)yamlErrors.push(`${n.id}: no wsi_patterns`)}
const dupIds=yamlNodes.map(n=>n.id).filter((v,i,a)=>a.indexOf(v)!==i);if(dupIds.length)yamlErrors.push('duplicate node ids: '+dupIds.join(', '));
for(const n of yamlNodes){n.isoList=n.iso?n.iso.split(' / ').map(s=>s.trim()):[]}

// ---------------------------------------------------------------------------------------------
// Reference data
const iso=JSON.parse(fs.readFileSync(D+cfg.iso_codes_file,'utf8'));
const isoByName=new Map();for(const c of iso.countries)for(const n of c.names)isoByName.set(key(n),c);
const isoByAlpha3=new Map(iso.countries.map(c=>[c.alpha3,c]));
const isoOf=t=>/^[A-Za-z]{3}$/.test(t)&&isoByAlpha3.has(t.toUpperCase())?isoByAlpha3.get(t.toUpperCase()):isoByName.get(key(t)); // name or alpha-3
const mapping=new Map(readCsv(cfg.name_mapping_file).map(([a,b])=>[key(a),b]));
const nodeRowList=readCsv(cfg.nodes_file);
const nodeRows=new Map(nodeRowList.map(r=>[key(r[0]),r]));   // node-file name -> [name, centre-id, ...]
const nodeRowByIso=new Map();                                 // alpha-3 -> node-file row (own name, then name mapping)
for(const r of nodeRowList){const c=isoOf(r[0]);if(c)nodeRowByIso.set(c.alpha3,r)}
for(const [a,b] of readCsv(cfg.name_mapping_file)){const c=isoOf(a),r=nodeRows.get(key(b));if(c&&r)nodeRowByIso.set(c.alpha3,r)}

// Export: UTF-8 if valid, otherwise Mac Roman
const bytes=fs.readFileSync(D+cfg.export_file);
let exportText;try{exportText=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{exportText=new TextDecoder('macintosh').decode(bytes)}
const rows=[];exportText.split(/\r?\n/).forEach((l,i)=>{if(i===0)return;const f=csvSplit(l);const w=(f[0]||'').trim();if(w)rows.push({line:i+1,wsi:w,territory:(f[1]||'').trim()})});

// ---------------------------------------------------------------------------------------------
// Check every WSI
const VALID=/^0-\d+-\d+-[^\s;]+$/;
const results=[];
for(const r of rows){
 const c=isoOf(r.territory);
 const nodeRow=(c&&nodeRowByIso.get(c.alpha3))||nodeRows.get(key(mapping.get(key(r.territory))||r.territory));
 const hasNode=!!(nodeRow&&nodeRow[1]);
 const expIso=c?.alpha3?.toLowerCase()||'';
 const matches=yamlNodes.filter(n=>n.patterns.some(p=>p.rx.test(r.wsi)));
 const matchedPatterns=matches.map(n=>n.patterns.filter(p=>p.rx.test(r.wsi)).map(p=>p.src).join(' | '));
 let status,detail='';
 if(!VALID.test(r.wsi)){status=matches.length?'INVALID_WSI_MATCHED':'INVALID_WSI'}
 else if(!matches.length){status=hasNode?'NOT_FOUND':'NOT_FOUND_EXPECTED';detail=hasNode?`expected node ${nodeRow[1]}`:'territory has no node centre-id'}
 else if(matches.length>1){status='MULTIPLE_NODES';detail='matched by '+matches.length+' nodes'}
 else{const n=matches[0];
  const isoOk=expIso?n.isoList.includes(expIso):null;
  if(!hasNode)status='WRONG_TERRITORY',detail='territory has no node but WSI matched '+n.id;
  else if(isoOk===false)status='WRONG_TERRITORY',detail=`expected ${expIso}, node territory is ${n.iso}`;
  else if(isoOk===null)status='UNKNOWN_TERRITORY',detail='export territory not found in '+cfg.iso_codes_file;
  else status='OK'}
 results.push({...r,expIso,expNode:hasNode?nodeRow[1]:'',found:matches.map(n=>n.id).join(', '),foundIso:matches.map(n=>n.iso).join(', '),pattern:matchedPatterns.join(' || '),status,detail});
}
// Nodes whose patterns matched nothing at all
const usedNodes=new Set(results.flatMap(r=>r.found?r.found.split(', '):[]));
const unusedNodes=yamlNodes.filter(n=>!usedNodes.has(n.id)).map(n=>n.id);

// ---------------------------------------------------------------------------------------------
// Output
const head=['LINE','WSI','EXPORT_TERRITORY','EXPECTED_ISO','EXPECTED_NODE','FOUND_NODE','FOUND_TERRITORY','MATCHED_REGEX','STATUS','DETAIL'];
fs.writeFileSync(D+cfg.verify_output_file,[head.join(';'),...results.map(r=>[r.line,r.wsi,r.territory,r.expIso,r.expNode,r.found,r.foundIso,r.pattern,r.status,r.detail].map(String).map(csvField).join(';'))].join('\r\n')+'\r\n');

const ERRORS=['UNKNOWN_TERRITORY','NOT_FOUND','WRONG_TERRITORY','MULTIPLE_NODES','INVALID_WSI_MATCHED'];
const count={};for(const r of results)count[r.status]=(count[r.status]||0)+1;
console.log(`Checked ${results.length} WSIs from ${cfg.export_file} against ${yamlNodes.length} nodes of ${cfg.yaml_output_file}`);
for(const s of ['OK','NOT_FOUND_EXPECTED','INVALID_WSI',...ERRORS])if(count[s])console.log(`  ${s.padEnd(20)} ${count[s]}`+(ERRORS.includes(s)?'   <-- ERROR':''));
const notFoundExp={};for(const r of results.filter(r=>r.status==='NOT_FOUND_EXPECTED'))notFoundExp[r.territory]=(notFoundExp[r.territory]||0)+1;
if(Object.keys(notFoundExp).length)console.log('  Not found (territory has no node): '+Object.entries(notFoundExp).map(([t,n])=>`${t} (${n})`).join(', '));
for(const r of results.filter(r=>r.status==='INVALID_WSI'))console.log(`  Invalid WSI, line ${r.line}: ${r.wsi} (${r.territory})`);
const errs=results.filter(r=>ERRORS.includes(r.status));
for(const r of errs.slice(0,20))console.log(`  ${r.status} line ${r.line}: ${r.wsi} (${r.territory}) -> ${r.found||'none'} ${r.detail}`);
if(errs.length>20)console.log(`  … ${errs.length-20} more errors in ${cfg.verify_output_file}`);
if(unusedNodes.length)console.log(`  Nodes that matched no WSI of the export: ${unusedNodes.join(', ')}`);
for(const e of yamlErrors)console.log('  YAML: '+e);
console.log(`Details: ${cfg.verify_output_file}`);
const failed=errs.length>0||yamlErrors.length>0;
console.log(failed?'RESULT: FAILED':'RESULT: PASSED');
process.exit(failed?1:0);
