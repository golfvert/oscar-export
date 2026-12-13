// Downloads the ISO 3166-1 country list (numeric, alpha-2, alpha-3 codes and English names) and writes
// the iso_codes_file named in wigos_config.json, which gen_wigos_yml.js reads.
//
// Usage: node gen_iso_codes.js [path/to/config.json]
//
// Sources (public datasets on GitHub):
//  - datasets/country-codes (datahub.io): codes + UN, official and CLDR English names
//  - lukes/ISO-3166-Countries-with-Regional-Codes: codes + ISO English short names
// Both are downloaded; the codes must agree between the two, otherwise the script stops.
const fs=require('fs');
const path=require('path');
// File names come from wigos_config.json (next to this script), or from the config file given as first argument.
// Paths in the config are relative to the config file's folder (or to "folder" in it).
const CONFIG_FILE=path.resolve(process.argv[2]||path.join(__dirname,'wigos_config.json'));
if(!fs.existsSync(CONFIG_FILE)){console.error('Config file not found: '+CONFIG_FILE);process.exit(1)}
const cfg=JSON.parse(fs.readFileSync(CONFIG_FILE,'utf8'));
for(const k of ['iso_codes_file'])if(typeof cfg[k]!=='string'||!cfg[k]){console.error(`${path.basename(CONFIG_FILE)}: missing "${k}"`);process.exit(1)}
const D=path.resolve(path.dirname(CONFIG_FILE),cfg.folder||'.')+path.sep;
const OUT=D+cfg.iso_codes_file;
const SOURCES={
 datahub:'https://raw.githubusercontent.com/datasets/country-codes/master/data/country-codes.csv',
 lukes:'https://raw.githubusercontent.com/lukes/ISO-3166-Countries-with-Regional-Codes/master/all/all.json',
};
// Spellings used in the OSCAR/Surface export that neither source knows (key: alpha-3).
const EXTRA_NAMES={
 HKG:['Hong Kong, China'],
 MAC:['Macao, China'],
 MKD:['North Macedonia, Republic of'],
 VCT:['Saint Vincent and Grenadines'],
 GBR:['United Kingdom (the)','United Kingdom'],
 USA:['United States (the)','United States'],
 ARE:['United Arab Emirates (the)'],
};

function parseCsv(t){const rows=[];let r=[],f='',q=false;
 for(let i=0;i<t.length;i++){const c=t[i];
  if(q){if(c==='"'){if(t[i+1]==='"'){f+='"';i++}else q=false}else f+=c}
  else if(c==='"')q=true;else if(c===','){r.push(f);f=''}
  else if(c==='\n'){r.push(f);rows.push(r);r=[];f=''}else if(c!=='\r')f+=c}
 if(f||r.length){r.push(f);rows.push(r)}
 const h=rows[0];return rows.slice(1).filter(x=>x.length>1).map(x=>Object.fromEntries(h.map((k,i)=>[k,(x[i]||'').trim()])))}

async function get(url){const r=await fetch(url);if(!r.ok)throw new Error(`${url}: HTTP ${r.status}`);return r.text()}

(async()=>{
 const [csvText,jsonText]=await Promise.all([get(SOURCES.datahub),get(SOURCES.lukes)]);
 const datahub=parseCsv(csvText).filter(r=>r['ISO3166-1-Alpha-3']&&r['ISO3166-1-numeric']);
 const lukes=JSON.parse(jsonText);
 const lukesBy3=new Map(lukes.map(r=>[r['alpha-3'],r]));

 const countries=[];const errors=[];
 for(const r of datahub){
  const a3=r['ISO3166-1-Alpha-3'],a2=r['ISO3166-1-Alpha-2'],num=+r['ISO3166-1-numeric'];
  const l=lukesBy3.get(a3);
  if(!l)errors.push(`${a3}: missing in lukes`);
  else if(+l['country-code']!==num||l['alpha-2']!==a2)errors.push(`${a3}: codes differ (datahub ${num}/${a2}, lukes ${l['country-code']}/${l['alpha-2']})`);
  const names=[l&&l.name,r['UNTERM English Short'],r['official_name_en'],r['CLDR display name'],r['UNTERM English Formal'],...(EXTRA_NAMES[a3]||[])]
   .filter(Boolean).filter((n,i,a)=>a.indexOf(n)===i);
  countries.push({numeric:num,alpha2:a2,alpha3:a3,name:(l&&l.name)||names[0],names});
 }
 for(const l of lukes)if(!datahub.some(r=>r['ISO3166-1-Alpha-3']===l['alpha-3']))errors.push(`${l['alpha-3']}: missing in datahub`);
 for(const a3 of Object.keys(EXTRA_NAMES))if(!countries.some(c=>c.alpha3===a3))errors.push(`${a3}: in EXTRA_NAMES but not in sources`);
 const dup=k=>countries.map(c=>c[k]).filter((v,i,a)=>a.indexOf(v)!==i);
 for(const k of ['numeric','alpha2','alpha3'])if(dup(k).length)errors.push(`duplicate ${k}: ${dup(k).join(', ')}`);
 if(errors.length){console.error('Sources disagree, '+cfg.iso_codes_file+' NOT written:\n  '+errors.join('\n  '));process.exit(1)}

 countries.sort((a,b)=>a.numeric-b.numeric);
 fs.writeFileSync(OUT,JSON.stringify({generated:new Date().toISOString(),sources:SOURCES,countries},null,1)+'\n');
 console.log(`Wrote ${path.basename(OUT)}: ${countries.length} countries`);
})().catch(e=>{console.error(e.message);process.exit(1)});
