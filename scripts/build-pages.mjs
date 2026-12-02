// Deterministic static distribution. No repository tree, local backups or unreviewed files are copied.
import { cp, lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const output=resolve(process.argv[2]??join(root,'dist-pages'));
const githubCommit=process.env.CNC_BUILD_SHA;
if (!/^[a-f0-9]{40}$/.test(githubCommit??'')) throw new Error('Set CNC_BUILD_SHA to the full source SHA.');
if (output===resolve(root) || dirname(output)===output) throw new Error('Choose a new build directory.');
const required=['index.html','manifest.webmanifest','sw.js','offline-assets.js'];
const evidence=['public/assets/mtjnr2525m16-user.webp','public/assets/tnmg160404-gf-pt8020a-label.webp'];
const ocr=['eng.traineddata.gz','rus.traineddata.gz','ukr.traineddata.gz','tesseract-core-lstm.wasm.js','tesseract.min.js','worker.min.js',
  'LICENSE-bundle.txt','LICENSE-core.txt','LICENSE-models.txt','LICENSE-tesseract.txt','LICENSE-worker.txt'].map(x=>'vendor/ocr/'+x);
const code=/^(?:data\/[a-z][a-z0-9-]*\.js|src\/(?:[a-z][a-z0-9-]*\/)*[a-z][a-z0-9-]*\.(?:js|css))$/;
const icons=/^public\/icons\/(?:apple-touch-icon(?:-\d+)?|favicon(?:-[a-z0-9-]+)?|insert|icon-\d+|maskable-\d+|windows(?:-\d+)?|cnc-calc-v2-(?:192|512|maskable-(?:192|512)|apple-180|windows|favicon(?:-(?:16|32))?))\.(?:png|svg|ico)$/;
const allowed=file=>required.includes(file)||evidence.includes(file)||code.test(file)||icons.test(file);
const manifest=await readFile(join(root,'offline-assets.js'),'utf8');
const assetSource=manifest.match(/^self\.CNC_ASSETS=(\[.*\]);$/m)?.[1];
if (!assetSource) throw new Error('Invalid offline asset manifest');
const offline=JSON.parse(assetSource).map(file=>{
  if (typeof file!=='string'||!file.startsWith('./')||!allowed(file.slice(2))) throw new Error('Unreviewed offline asset: '+file);
  return file.slice(2);
});
for (const entry of await readdir(join(root,'public/icons'),{withFileTypes:true})) {
  if(entry.isFile()&&entry.name!=='favicon.svg'&&icons.test('public/icons/'+entry.name)) offline.push('public/icons/'+entry.name);
}
const files=[...new Set([...required,...offline,...ocr])].sort();
const webmanifest=JSON.parse(await readFile(join(root,'manifest.webmanifest'),'utf8'));
if(webmanifest.start_url!=='./'||webmanifest.scope!=='./')throw new Error('Manifest must stay inside project subpath.');
for(const {src} of webmanifest.icons??[]) {
  if(typeof src!=='string'||!src.startsWith('./')||!files.includes(src.slice(2))) throw new Error('Manifest references an unpublished icon: '+src);
}
try {await lstat(output);throw new Error('Build destination already exists: '+output);}
catch(error){if(error.code!=='ENOENT')throw error;}
const staging=output+'.building';
await mkdir(staging,{recursive:false});
try {
  let coreBytes=0, ocrBytes=0;
  for (const file of files) {
    const src=join(root,file), to=join(staging,file);
    const stat=await lstat(src);
    if (!stat.isFile()||stat.isSymbolicLink()) throw new Error('Asset must be a regular file: '+file);
    await mkdir(dirname(to),{recursive:true});
    await cp(src,to,{errorOnExist:true,force:false});
    if (file.startsWith('vendor/ocr/')) ocrBytes+=stat.size;
    else coreBytes+=stat.size;
  }
  const {version}=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
  await writeFile(join(staging,'build-info.json'),JSON.stringify({version,githubCommit},null,2)+'\n');
  await writeFile(join(staging,'.nojekyll'),'');
  await rename(staging,output);
  console.log(JSON.stringify({version,githubCommit,coreBytes,ocrBytes,assets:files.length}));
} finally {
  await rm(staging,{recursive:true,force:true});
}
