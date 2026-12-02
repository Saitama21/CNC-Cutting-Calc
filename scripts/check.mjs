import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const asset=['index.html','manifest.webmanifest','sw.js'];
const safe=/\.(?:js|json|css|svg|png|ico|webp|wasm|gz|txt)$/;
async function scan(folder) {
  for(const e of await readdir(folder,{withFileTypes:true}).catch(err=>err.code==='ENOENT'?[]:Promise.reject(err))){
    const p=folder+'/'+e.name;
    if(e.isDirectory())await scan(p);
    else if(safe.test(p)&&!(folder==='public/icons'&&/(?:master|preview|source)|^favicon\.svg$/i.test(e.name)))asset.push(p);
  }
}
for(const folder of ['src','data','public']) await scan(folder);
const digest=createHash('sha256'), integrity={};
for(const f of asset.sort()){const bytes=await readFile(f);digest.update(f).update('\0').update(bytes).update('\0');integrity['./'+f]=createHash('sha256').update(bytes).digest('hex');}
const version=digest.digest('hex').slice(0,20);
await writeFile('offline-assets.js','self.CNC_ASSET_VERSION='+JSON.stringify(version)+';\nself.CNC_ASSETS='+JSON.stringify(asset.map(p=>'./'+p))+';\nself.CNC_ASSET_INTEGRITY='+JSON.stringify(integrity)+';\n');
console.log('Offline asset set',version,asset.length);
