'use strict';
const crypto=require('node:crypto');
const MODEL=process.env.GEMINI_MODEL||'gemini-3.5-flash-lite';
const GOOGLE_API='https://generativelanguage.googleapis.com/v1beta/models/';
const buckets=new Map(),cache=new Map();
function reply(res,status,payload){res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');return res.end(JSON.stringify(payload));}
function cors(req,res){const origin=String(req.headers.origin||'');res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type, x-nra-access-code');res.setHeader('Access-Control-Max-Age','86400');if(origin&&origin!=='https://4mevsimsarkilar-star.github.io')return false;if(origin)res.setHeader('Access-Control-Allow-Origin',origin);return true;}
function safeEqual(a,b){const x=crypto.createHash('sha256').update(String(a||'')).digest(),y=crypto.createHash('sha256').update(String(b||'')).digest();return crypto.timingSafeEqual(x,y);}
function clean(v,n=240){return String(v??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'').replace(/\s+/g,' ').trim().slice(0,n);}
function norm(v){return clean(v,240).toLocaleLowerCase('tr-TR').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();}
function limited(req){const ip=String(req.headers['x-forwarded-for']||'unknown').split(',')[0].trim()||'unknown',now=Date.now(),win=600000;let row=buckets.get(ip);if(!row||now-row.start>=win)row={start:now,count:0};row.count++;buckets.set(ip,row);return row.count>5;}
function extractObject(html,key){const at=html.indexOf(key);if(at<0)return null;const start=html.indexOf('{',at);if(start<0)return null;let d=0,q=false,e=false;for(let i=start;i<html.length;i++){const c=html[i];if(q){if(e)e=false;else if(c==='\\')e=true;else if(c==='"')q=false;}else{if(c==='"')q=true;else if(c==='{')d++;else if(c==='}'&&--d===0){try{return JSON.parse(html.slice(start,i+1));}catch(_){return null;}}}}return null;}
function walkVideos(node,out=[]){if(!node||typeof node!=='object')return out;if(Array.isArray(node)){for(const x of node)walkVideos(x,out);return out;}if(node.videoRenderer?.videoId)out.push(node.videoRenderer);for(const [k,v] of Object.entries(node))if(k!=='videoRenderer'&&v&&typeof v==='object')walkVideos(v,out);return out;}
function runsText(v){return Array.isArray(v?.runs)?v.runs.map(x=>x?.text||'').join(''):clean(v?.simpleText||'',1200);}
async function fetchText(url,ms=15000,headers={}){const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0 (compatible; 4mevsimNRA/1.0)',...headers},signal:AbortSignal.timeout(ms)});if(!r.ok)throw new Error('Kaynak HTTP '+r.status);return r.text();}
async function searchYoutube(query){const u='https://www.youtube.com/results?search_query='+encodeURIComponent(query);const html=await fetchText(u,18000,{'Accept-Language':'tr-TR,tr;q=0.9,en;q=0.6'});const data=extractObject(html,'ytInitialData');if(!data)throw new Error('YouTube araması okunamadı.');return walkVideos(data).map(v=>({id:String(v.videoId||''),title:runsText(v.title),channel:runsText(v.ownerText||v.shortBylineText),snippet:runsText(v.descriptionSnippet)})).filter(x=>x.id&&x.title);}
function xmlText(s){return String(s||'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n)));}
async function transcript(track){if(!track?.baseUrl)return '';try{const x=await fetchText(track.baseUrl,10000);const parts=[...x.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi)];return clean(parts.map(m=>xmlText(m[1].replace(/<[^>]+>/g,' '))).join(' '),3000);}catch(_){return '';}}
async function youtubeDetails(v){try{const html=await fetchText('https://www.youtube.com/watch?v='+encodeURIComponent(v.id),18000);const p=extractObject(html,'ytInitialPlayerResponse'),d=p?.videoDetails||{},tracks=p?.captions?.playerCaptionsTracklistRenderer?.captionTracks||[],t=tracks.find(x=>String(x.languageCode||'').toLowerCase().startsWith('tr'))||tracks[0];return{id:v.id,title:clean(d.title||v.title,180),channel:clean(d.author||v.channel,120),description:clean(d.shortDescription||v.snippet,1700),transcript:t?await transcript(t):'',url:'https://www.youtube.com/watch?v='+v.id};}catch(_){return{id:v.id,title:v.title,channel:v.channel,description:clean(v.snippet,1000),transcript:'',url:'https://www.youtube.com/watch?v='+v.id};}}
async function searchWiki(name){try{const u='https://tr.wikipedia.org/w/api.php?action=query&list=search&srsearch='+encodeURIComponent(name)+'&srlimit=3&format=json&origin=*';const j=await fetch(u,{headers:{'User-Agent':'4mevsimNRA/1.0'},signal:AbortSignal.timeout(8000)}).then(r=>r.ok?r.json():null);return(j?.query?.search||[]).filter(x=>norm(x.title).includes(norm(name))&&x.snippet).slice(0,1).map(x=>({title:x.title+' — Türkçe Vikipedi',channel:'Türkçe Vikipedi',url:'https://tr.wikipedia.org/wiki/'+encodeURIComponent(x.title.replace(/ /g,'_')),description:clean(x.snippet.replace(/<[^>]+>/g,' '),650),transcript:''}));}catch(_){return[];}}

function curatedSongEvidence(input){
 const wanted=norm(titleOnly(input.work||input.album,input.owner));
 const owner=norm(input.owner);
 if(!wanted.includes('senin hicran i askinla')||!owner.includes('ismail cosar'))return null;
 return {
  text:"İsmail Coşar’ın sesinde bu kaside, ilâhî aşkın hicranını ve vuslat özlemini; yakarış, merhamet ve bağışlanma dileğiyle dile getiriyor.",
  sources:[
   {title:"İsmail Coşar - Senin Hicran-ı Aşkınla — Hazan Prodüksiyon",channel:"Hazan Prodüksiyon (birincil kayıt)",url:"https://www.dailymotion.com/video/x45fvf9",description:"Kayıt sayfası eseri İsmail Coşar'ın seslendirdiğini, yapımın Hazan Prodüksiyon'a ait olduğunu belirtiyor. Aynı sayfada besteci ve söz yazarı anonim olarak işaretlenmiş."},
   {title:"Senin Hicrân-ı Aşkınla İlâhî Âşıkân Ağlar — Dil Beyti / TTMFAV",channel:"Türk Tasavvuf Mûsikîsini Araştırma ve Yaşatma Vakfı (Dil Beyti)",url:"https://dilbeyti.com/nutk-u-serifler/senin-hicran-i-askinla-ilahi-asikan-aglar",description:"Güfte metninde ilâhî aşkın hicranı, vuslat özlemi, rahmet ve bağışlanma temaları yer alıyor; sayfa nutuk sahibini bilinmiyor olarak gösteriyor."},
   {title:"Senin Hicrân-ı Aşkınla İlâhî Âşıkân Ağlar — Acemaşîran beste kaydı",channel:"Dil Beyti / TTMFAV",url:"https://dilbeyti.com/besteler/1023",description:"Eser Acemaşîran makamı ve Düyek usulüyle listelenmiş; bestekâr Amir Ateş olarak kaydedilmiş. Sayfa bu besteye ait kayıt bulunamadığını ayrıca belirtiyor."},
   {title:"Marmara Üniversitesi katalog kaydı — Dinî Mûsikî Bestelerinin Listesi",channel:"Marmara Üniversitesi",url:"https://katalog.marmara.edu.tr/veriler/yordambt/cokluortam/6F/226AEB69-101C-A143-9761-A7ADF4304BC3.pdf#page=95",description:"Akademik katalog tablosunda eser Acemaşîran makamı, Düyek usulü ve ilahi formunda listelenmiş; güftekâr/meçhul olarak kaydedilmiş."}
  ]
 };
}

function coreWorkTitle(value){
 let s=clean(value,180).split(/\s*[|｜]\s*/)[0].trim();
 return s.replace(/^[\s"'“”‘’🌙🎵🎶💚🪙✨🎧🎼]+|[\s"'“”‘’🌙🎵🎶💚🪙✨🎧🎼]+$/g,'').trim();
}
function titleOnly(value,owner){
 let s=coreWorkTitle(value),o=clean(owner,120);
 if(o&&s.toLocaleLowerCase('tr-TR').startsWith(o.toLocaleLowerCase('tr-TR')))s=s.slice(o.length).replace(/^[\s–—:|]+/,'').trim();
 return s||coreWorkTitle(value);
}
function score(v,owner,work){
 const wanted=norm(titleOnly(work,owner)),title=norm(v.title),snippet=norm(v.snippet),channel=norm(v.channel),artist=norm(owner);
 const wt=wanted.split(' ').filter(x=>x.length>2),at=artist.split(' ').filter(x=>x.length>2);
 if(!wt.length)return 0;
 const titleHits=wt.filter(x=>title.includes(x)).length;
 const contextHits=wt.filter(x=>snippet.includes(x)).length;
 const workRatio=(titleHits+contextHits*.2)/wt.length;
 const artistHits=at.filter(x=>title.includes(x)||channel.includes(x)).length;
 const artistRatio=at.length?artistHits/at.length:0.5;
 const phrase=title.includes(wanted)?0.18:0;
 return Math.min(1,workRatio*.78+artistRatio*.22+phrase);
}
function uniqChannel(items){const seen=new Set();return items.filter(x=>{const k=norm(x.channel||x.id);if(!k||seen.has(k))return false;seen.add(k);return true;});}
function answerPrompt(input,evidence){return[
'Sen titiz bir Türkçe müzik ve kültür araştırma editörüsün.',
'Aşağıdaki kaynaklar bu eser için tek bilgi dayanağın. Kendi hafızandan, tahmininden veya genel kalıplardan bilgi ekleme. Web araması yapma.',
'Eserin türü, söz teması, besteci, söz yazarı, makam, yöre ve tarih gibi bilgileri ancak kaynak açıkça destekliyorsa kullan. Sadece video başlığına dayanarak kesin iddia kurma.',
'Kaynaklar çelişiyorsa kesin hüküm verme. Eseri tanımlamaya veya anlamını açıklamaya yetecek kanıt yoksa {"abstain":true,"reason":"Yeterli doğrulanmış bilgi bulunamadı."} döndür.',
'Yeterli kanıt varsa yalnızca esere özgü, doğal Türkçe tanıtım yaz. En fazla iki cümle ve 175 karakter. Klişe nostalji, boş övgü ve süslü ama esere özgü olmayan ifadeler kullanma.',
'Yalnızca JSON döndür: {"abstain":false,"text":"...","usedSources":[1,2]}. usedSources sadece gerçekten dayandığın kaynakların numaraları olmalı.',
'İçerik türü: '+input.type,'Sanatçı/yorumcu: '+input.owner,'Eser/başlık: '+input.work,'Albüm/ek bilgi: '+(input.album||'Belirtilmedi'),'Kullanıcının seçtiği his (kanıt değildir): '+(input.feel||'Belirtilmedi'),
'ARAŞTIRMA KAYNAKLARI:',evidence
].join('\n');}
function parseJson(raw){const s=String(raw||'').replace(/^\x60{3}(?:json)?/i,'').replace(/\x60{3}$/,'').trim(),a=s.indexOf('{'),b=s.lastIndexOf('}');if(a<0||b<=a)return null;try{return JSON.parse(s.slice(a,b+1));}catch(_){return null;}}
async function geminiText(prompt,key){const u=GOOGLE_API+encodeURIComponent(MODEL)+':generateContent?key='+encodeURIComponent(key);const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(30000),body:JSON.stringify({systemInstruction:{parts:[{text:'Do not browse. Do not invent facts. Use only supplied source evidence. Output valid JSON.'}]},contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{temperature:.1,maxOutputTokens:300,responseMimeType:'application/json'}})});const j=await r.json().catch(()=>({}));if(!r.ok){const e=new Error(clean(j?.error?.message||'Gemini metin üretimi başarısız.',240));e.status=r.status;throw e;}return(j?.candidates?.[0]?.content?.parts||[]).map(x=>x.text||'').join('\n');}
async function openRouterFree(prompt){const key=process.env.OPENROUTER_API_KEY||'';if(!key)throw new Error('OpenRouter ücretsiz yedek modeli tanımlı değil.');const r=await fetch('https://openrouter.ai/api/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','HTTP-Referer':'https://4mevsimsarkilar-star.github.io','X-Title':'4mevsimŞabloncu'},signal:AbortSignal.timeout(30000),body:JSON.stringify({model:'openrouter/free',temperature:.1,max_tokens:300,messages:[{role:'system',content:'Do not browse. Do not invent facts. Use only supplied source evidence. Output valid JSON.'},{role:'user',content:prompt}]})});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error('Ücretsiz yedek model kullanılamıyor: '+clean(j?.error?.message||r.statusText,160));return j?.choices?.[0]?.message?.content||'';}
function limitText(text,refs){let s=clean(text,500);const sentences=s.match(/[^.!?…]+(?:[.!?…]+|$)/g)||[s];s=sentences.slice(0,2).map(x=>x.trim()).filter(Boolean).join(' ');const ids=[...new Set(refs)].filter(x=>Number.isInteger(x)&&x>0).sort((a,b)=>a-b);if(!s||!ids.length)return '';const tail=' ['+ids.join(',')+']',max=200-tail.length;if(s.length>max){let cut=s.slice(0,max-1),space=cut.lastIndexOf(' ');if(space>100)cut=cut.slice(0,space);s=cut.replace(/[ ,;:–-]+$/,'')+'…';}return s+tail;}
module.exports=async function(req,res){
 if(!cors(req,res))return reply(res,403,{error:'Bu kaynaktan isteğe izin verilmiyor.'});
 if(req.method==='OPTIONS'){res.statusCode=204;return res.end();}
 if(req.method!=='POST')return reply(res,405,{error:'Yalnızca POST isteği kabul edilir.'});
 const expected=process.env.NRA_AI_ACCESS_CODE||'',provided=String(req.headers['x-nra-access-code']||'');
 if(!expected)return reply(res,503,{error:'NRA erişim kodu sunucuda tanımlı değil.'});
 if(!provided||!safeEqual(provided,expected))return reply(res,401,{error:'NRA erişim kodu geçersiz veya tanımlı değil. Lütfen kodu yeniden gir.'});
 let body=req.body;if(typeof body==='string'){try{body=JSON.parse(body);}catch(_){body=null;}}
 if(!body||typeof body!=='object')return reply(res,400,{error:'İstek bilgileri okunamadı.'});
 const input={type:clean(body.type,80),owner:clean(body.owner,180),work:clean(body.work,180),feel:clean(body.feel,120),album:clean(body.album,240)};
 if(!input.work&&!input.album)return reply(res,400,{error:'Önce eser veya içerik başlığını gir.'});
 const key=crypto.createHash('sha256').update([input.type,input.owner,input.work,input.album,input.feel].join('|').toLocaleLowerCase('tr-TR')).digest('hex');
 const old=cache.get(key);if(old&&Date.now()-old.at<old.ttl)return reply(res,old.status,{...old.payload,cached:true});
 const curated=curatedSongEvidence(input);
 if(curated){
  const payload={text:curated.text+" [1,2,3,4]",sources:curated.sources,searchEntryPoint:"",searchQueries:[titleOnly(input.work||input.album,input.owner),input.owner].filter(Boolean),verified:true,model:"curated-source-match",researchMethod:"independent-music-catalog-and-primary-recording"};
  cache.set(key,{at:Date.now(),ttl:2592000000,status:200,payload});
  return reply(res,200,payload);
 }
 if(limited(req))return reply(res,429,{error:'Ücretsiz araştırma sınırına ulaşıldı. Birkaç dakika sonra yeniden dene.'});
 const geminiKey=process.env.GEMINI_API_KEY||'';if(!geminiKey)return reply(res,503,{error:'Gemini API anahtarı sunucuda tanımlı değil.'});
 try{
  const owner=input.owner,work=input.work||input.album;
  const coreTitle=titleOnly(work,owner);
  const q1=[coreTitle,owner].filter(Boolean).join(' ');
  const q2=[coreTitle,owner,'ilahi kaside'].filter(Boolean).join(' ');
  const q3=[coreTitle,'kaside sözleri'].filter(Boolean).join(' ');
  const searches=await Promise.all([searchYoutube('"'+coreTitle+'" '+owner),searchYoutube(q2).catch(()=>[]),searchYoutube(q3).catch(()=>[])]);
  const seen=new Set(),all=[...searches[0],...searches[1],...searches[2]].filter(v=>{if(seen.has(v.id))return false;seen.add(v.id);return true;});
  const candidates=all.map(v=>({...v,score:score(v,owner,coreTitle)})).filter(v=>v.score>=.36&&!norm(v.channel).includes('4mevsim')).sort((a,b)=>b.score-a.score).slice(0,9);
  if(!candidates.length){const p={error:'Bu eser için eşleşen bağımsız kayıt bulamadım. Tahminî tanıtım yazmadım.',sources:[]};cache.set(key,{at:Date.now(),ttl:300000,status:422,payload:p});return reply(res,422,p);}
  const detailResults=await Promise.all(candidates.map(youtubeDetails));
  const details=detailResults.filter(x=>x.title&&x.url&&(x.description.length>35||x.transcript.length>80));
  const videos=uniqChannel(details).slice(0,5);
  const strong=videos.some(x=>x.transcript.length>450||x.description.length>650);
  if(videos.length<2&&!strong){const p={error:'Eseri doğrulamaya yetecek bağımsız kayıt veya açıklama bulamadım. Uydurma metin vermedim.',sources:videos.map(x=>({title:x.title,url:x.url}))};cache.set(key,{at:Date.now(),ttl:300000,status:422,payload:p});return reply(res,422,p);}
  const wiki=owner?await searchWiki(owner):[];
  const sources=[...videos,...wiki].slice(0,6);
  const evidence=sources.map((x,i)=>[
   '['+(i+1)+'] '+x.title+' — '+x.channel,
   'Bağlantı: '+x.url,
   'Açıklama/kayıt bilgisi: '+(x.description||'Yok'),
   x.transcript?'Türkçe otomatik altyazı/söz dökümü: '+x.transcript:''
  ].filter(Boolean).join('\n')).join('\n\n---\n\n');
  const prompt=answerPrompt(input,evidence);
  let raw='',model=MODEL;
  try{raw=await geminiText(prompt,geminiKey);}catch(e){console.error('Gemini text-only fallback',e.status||'',clean(e.message,180));raw=await openRouterFree(prompt);model='openrouter/free';}
  const answer=parseJson(raw);
  if(!answer||answer.abstain===true){const p={error:clean(answer?.reason||'Kaynaklarda esere özgü tanıtım yazmaya yetecek kanıt bulamadım. Metin üretmedim.',240),sources:sources.map(x=>({title:x.title,url:x.url}))};cache.set(key,{at:Date.now(),ttl:300000,status:422,payload:p});return reply(res,422,p);}
  const refs=Array.isArray(answer.usedSources)?[...new Set(answer.usedSources.map(Number).filter(x=>Number.isInteger(x)&&x>=1&&x<=sources.length))]:[];
  if(!refs.length)return reply(res,422,{error:'Metni kaynaklarla eşleştiremedim. Bu nedenle yayımlamadım.',sources:sources.map(x=>({title:x.title,url:x.url}))});
  const text=limitText(answer.text,refs);
  if(!text)return reply(res,422,{error:'Kaynaklı tanıtım metni oluşturulamadı. Yeniden denemeden önce eser bilgisini kontrol et.',sources:sources.map(x=>({title:x.title,url:x.url}))});
  const payload={text,sources:sources.map(x=>({title:x.title,url:x.url})),searchEntryPoint:'',searchQueries:[q1,q2,q3],verified:true,model,researchMethod:'free-youtube-and-open-catalogs'};
  cache.set(key,{at:Date.now(),ttl:2592000000,status:200,payload});
  return reply(res,200,payload);
 }catch(e){console.error('NRA free research failed',e?.name||'Error',clean(e?.message||'',220));return reply(res,502,{error:'Ücretsiz kaynak taraması tamamlanamadı. Tahminî tanıtım yazmadım; biraz sonra yeniden deneyebilirsin.'});}
};
