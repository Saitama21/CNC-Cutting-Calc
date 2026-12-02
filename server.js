import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('./',import.meta.url)).replace(/\/$/,'');
const version=JSON.parse(await readFile(resolve(root,'package.json'),'utf8')).version;
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/vnd.microsoft.icon','.webp':'image/webp','.wasm':'application/wasm','.gz':'application/octet-stream','.txt':'text/plain; charset=utf-8'};
createServer(async (req,res)=>{
  const headers={'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cache-Control':'no-cache','Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"};
  try{
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,headers).end();return}
    const path=decodeURIComponent(new URL(req.url,'http://local').pathname);
    if(path==='/health'){res.writeHead(200,{...headers,'Content-Type':'application/json'}).end(req.method==='GET'?JSON.stringify({app:'cnc-cutting-calc',version}):undefined);return}
    const normalized=path==='/'?'/index.html':path;
    if(!/^\/(?:index\.html|manifest\.webmanifest|sw\.js|offline-assets\.js|(?:src|data|public|vendor)\/[A-Za-z0-9._/-]+)$/.test(normalized)||normalized.split('/').some(s=>s.startsWith('.'))){res.writeHead(404,headers).end('Not found');return}
    const file=resolve(root,'.'+normalized), type=types[extname(file)];
    if(!file.startsWith(root+sep)||!type){res.writeHead(404,headers).end('Not found');return}
    const bytes=await readFile(file);
    res.writeHead(200,{...headers,'Content-Type':type,'Content-Length':bytes.length}).end(req.method==='GET'?bytes:undefined);
  } catch {res.writeHead(404,headers).end('Not found')}
}).listen(Number(process.env.PORT||4173),'0.0.0.0');
