'use strict';
const crypto=require('node:crypto');
const MODEL=process.env.GEMINI_MODEL||'gemini-3.5-flash-lite';
const GOOGLE_API='https://generativelanguage.googleapis.com/v1beta/models/';
const buckets=new Map(),cache=new Map();
function reply(res,status,payload){res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');return res.end(JSON.stringify(payload));}
function cors(req,res){res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type, X-NRA-Access-Code');res.setHeader('Access-Control-Max-Age','86400');return true;}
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



function classifyContent(type){
 const t=norm(type);
 if(t.includes('sarki'))return 'song';
 if(t.includes('siir'))return 'poem';
 if(t.includes('oyku')||t.includes('hikaye'))return 'story';
 if(t.includes('film'))return 'film';
 if(t.includes('ambiyans'))return 'ambience';
 return 'general';
}
function makeSearchQueries(input){
 const kind=classifyContent(input.type),title=titleOnly(input.work||input.album,input.owner),author=clean(input.owner,140);
 const base=[title,author].filter(Boolean).join(' ').trim();
 const qs=[base];
 if(kind==='song')qs.push('"'+title+'" '+author+' sözleri ilahi kaside'.trim(),title+' '+author+' eser bilgisi');
 else if(kind==='poem')qs.push('"'+title+'" '+author+' şiir',title+' '+author+' şiir metni şair');
 else if(kind==='story')qs.push('"'+title+'" '+author+' öykü hikâye',title+' '+author+' kitap konusu');
 else if(kind==='film')qs.push('"'+title+'" '+author+' film konusu oyuncular',title+' film resmi fragman');
 else if(kind==='ambience')qs.push('"'+title+'" '+author+' ambiyans doğa sesleri',title+' atmosfer video');
 else qs.push('"'+title+'" '+author+' eser');
 return [...new Set(qs.map(x=>clean(x,220)).filter(Boolean))].slice(0,4);
}
function relevance(title,author,work,extra=''){
 const t=norm(title),w=norm(titleOnly(work,author)),a=norm(author),e=norm(extra);
 const wt=w.split(' ').filter(x=>x.length>1),at=a.split(' ').filter(x=>x.length>1);
 if(!wt.length)return 0;
 const hits=wt.filter(x=>t.includes(x)).length,ehits=wt.filter(x=>e.includes(x)).length;
 const titleRatio=hits/wt.length,extraRatio=ehits/wt.length;
 const authorHits=at.filter(x=>t.includes(x)||e.includes(x)).length;
 const authorRatio=at.length?authorHits/at.length:.5;
 return Math.min(1,titleRatio*.72+extraRatio*.12+authorRatio*.16+(t.includes(w)? .12:0));
}
async function fetchJson(url,ms=12000){
 const r=await fetch(url,{headers:{'User-Agent':'4mevsimNRA/1.0 (literary research; contact: 4mevsimsarkilar)'},signal:AbortSignal.timeout(ms)});
 if(!r.ok)throw new Error('Kaynak HTTP '+r.status);
 return r.json();
}
function htmlToText(value,max=1800){
 return clean(String(value||'')
  .replace(/<script[\s\S]*?<\/script>/gi,' ')
  .replace(/<style[\s\S]*?<\/style>/gi,' ')
  .replace(/<[^>]+>/g,' ')
  .replace(/&nbsp;|&#160;/gi,' ')
  .replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'")
  .replace(/&lt;/gi,'<').replace(/&gt;/gi,'>'),max);
}
async function searchMediaWiki(host,query,author,work,label){
 try{
  const u=host+'/w/api.php?action=query&list=search&srsearch='+encodeURIComponent(query)+'&srlimit=5&format=json&origin=*';
  const j=await fetchJson(u,10000),hits=j?.query?.search||[];
  const ranked=hits.map(x=>({...x,match:relevance(x.title,author,work,x.snippet)})).filter(x=>x.match>=.37).sort((a,b)=>b.match-a.match).slice(0,3);
  const found=await Promise.all(ranked.map(async x=>{
   let extract=htmlToText(x.snippet,450);
   try{
    const eu=host+'/w/api.php?action=query&prop=extracts&explaintext=1&exchars=1800&titles='+encodeURIComponent(x.title)+'&format=json&origin=*';
    const ej=await fetchJson(eu,9000),page=Object.values(ej?.query?.pages||{})[0];
    if(page?.extract)extract=clean(page.extract,1800);
   }catch(_){}
   return {title:x.title+' — '+label,channel:label,url:host+'/wiki/'+encodeURIComponent(x.title.replace(/ /g,'_')),description:extract||htmlToText(x.snippet,700),transcript:'',kind:'text',match:x.match};
  }));
  return found;
 }catch(_){return[];}
}
async function searchOpenLibrary(input){
 try{
  const title=titleOnly(input.work||input.album,input.owner);
  const params=new URLSearchParams({title,limit:'8',fields:'key,title,author_name,first_publish_year,first_sentence,subject,edition_count'});
  if(input.owner)params.set('author',input.owner);
  const j=await fetchJson('https://openlibrary.org/search.json?'+params.toString(),12000);
  return (j?.docs||[]).map(x=>{
   const first=Array.isArray(x.first_sentence)?x.first_sentence.join(' '):x.first_sentence;
   const desc=[first,Array.isArray(x.subject)?'Konu başlıkları: '+x.subject.slice(0,6).join(', '):'',x.first_publish_year?'İlk yayın yılı: '+x.first_publish_year:'',x.edition_count?'Kayıtlı baskı sayısı: '+x.edition_count:''].filter(Boolean).join('. ');
   return {title:clean(x.title,180)+' — Open Library',channel:'Open Library',url:x.key?'https://openlibrary.org'+x.key:'https://openlibrary.org/search?title='+encodeURIComponent(title),description:clean(desc,1000),transcript:'',kind:'catalog',match:relevance(x.title,(x.author_name||[]).join(' '),title,desc)};
  }).filter(x=>x.match>=.48).sort((a,b)=>b.match-a.match).slice(0,3);
 }catch(_){return[];}
}
async function searchGoogleBooks(input){
 try{
  const title=titleOnly(input.work||input.album,input.owner);
  const q='intitle:'+title+(input.owner?' inauthor:'+input.owner:'');
  const j=await fetchJson('https://www.googleapis.com/books/v1/volumes?q='+encodeURIComponent(q)+'&maxResults=8&printType=books',12000);
  return (j?.items||[]).map(x=>{
   const v=x.volumeInfo||{},desc=htmlToText(v.description||'',1400);
   const authors=Array.isArray(v.authors)?v.authors.join(', '):'';
   const info=v.infoLink||('https://books.google.com/books?id='+encodeURIComponent(x.id||''));
   const metadata=[authors?'Yazar: '+authors:'',v.publishedDate?'Yayın tarihi: '+v.publishedDate:'',Array.isArray(v.categories)?'Kategoriler: '+v.categories.join(', '):'',desc].filter(Boolean).join('. ');
   return {title:clean(v.title||'Kitap kaydı',180)+' — Google Books',channel:'Google Books',url:info,description:clean(metadata,1500),transcript:'',kind:'catalog',match:relevance(v.title||'',authors,title,metadata)};
  }).filter(x=>x.match>=.48).sort((a,b)=>b.match-a.match).slice(0,3);
 }catch(_){return[];}
}
async function searchInternetArchive(input){
 try{
  const title=titleOnly(input.work||input.album,input.owner);
  const clauses=['title:('+title.replace(/[()]/g,' ')+')'];
  if(input.owner)clauses.push('creator:('+input.owner.replace(/[()]/g,' ')+')');
  const params=new URLSearchParams({q:clauses.join(' AND '),fl:'identifier,title,creator,date,description,mediatype',rows:'8',page:'1',output:'json'});
  const j=await fetchJson('https://archive.org/advancedsearch.php?'+params.toString(),12000);
  return (j?.response?.docs||[]).map(x=>{
   const creators=Array.isArray(x.creator)?x.creator.join(', '):String(x.creator||'');
   const desc=[creators?'Yükleyen/yazar: '+creators:'',x.date?'Tarih: '+x.date:'',x.mediatype?'Tür: '+x.mediatype:'',htmlToText(x.description,900)].filter(Boolean).join('. ');
   return {title:clean(x.title||title,180)+' — Internet Archive',channel:'Internet Archive',url:'https://archive.org/details/'+encodeURIComponent(x.identifier||''),description:clean(desc,1200),transcript:'',kind:'archive',match:relevance(x.title||'',creators,title,desc)};
  }).filter(x=>x.url.includes('/details/')&&x.match>=.47).sort((a,b)=>b.match-a.match).slice(0,3);
 }catch(_){return[];}
}
async function researchCatalogs(input,queries){
 const kind=classifyContent(input.type),q=queries[0]||titleOnly(input.work||input.album,input.owner);
 const tasks=[
  searchMediaWiki('https://tr.wikipedia.org',q,input.owner,input.work||input.album,'Türkçe Vikipedi'),
  searchMediaWiki('https://tr.wikisource.org',q,input.owner,input.work||input.album,'Türkçe Vikikaynak')
 ];
 if(kind==='poem'||kind==='story'||kind==='general'){
  tasks.push(searchOpenLibrary(input),searchGoogleBooks(input),searchInternetArchive(input));
 }else if(kind==='song'){
  tasks.push(searchInternetArchive(input));
 }else if(kind==='film'){
  tasks.push(searchInternetArchive(input));
 }
 const results=await Promise.all(tasks);
 const seen=new Set();
 return results.flat().filter(x=>{
  try{const u=new URL(x.url);if(!['http:','https:'].includes(u.protocol))return false;const k=u.hostname+u.pathname;if(seen.has(k))return false;seen.add(k);return true;}catch(_){return false;}
 }).sort((a,b)=>(b.match||0)-(a.match||0)).slice(0,8);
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

function answerPrompt(input,evidence){
 const kind=classifyContent(input.type);
 const typeRules={
  song:'Şarkı/ilahi/kaside: sözlerin anlamı, besteci, makam, usul, tarih veya kayıt bilgisi yalnızca kaynak açıkça destekliyorsa yaz. Sözleri görmediysen şarkının sözlerini anlatma; başlığın çağrıştırdığı duygudan öznel biçimde söz edebilirsin.',
  poem:'Şiir: gerçek temayı, dizeleri ve imgeleri kaynak veya şiir metni destekliyorsa anlat. Bunlar yoksa yalnızca başlığın çağrışımından hareketle öznel bir tanıtım taslağı yaz.',
  story:'Öykü/hikâye: olay örgüsü, karakter ve son hakkında kaynak veya metin yoksa hiçbir ayrıntı uydurma. Başlığın uyandırdığı merak ve okuma hissi üzerinden öznel bir tanıtım taslağı yaz.',
  film:'Film: yönetmen, oyuncu, yapım yılı ve olay örgüsünü kaynak desteklemiyorsa uydurma. Başlık ve kullanıcının verdiği bilgilerden hareketle öznel bir tanıtım taslağı yaz.',
  ambience:'Ambiyans: kayıtta doğrulanmayan sesleri, mekânları veya görüntüleri anlatma. Başlık ve seçilen atmosferden hareketle öznel bir tanıtım taslağı yaz.',
  general:'Doğrulanmış ayrıntıları kullan; kaynak yetersizse başlık ve verilen bilgilerle sınırlı, öznel bir tanıtım taslağı yaz.'
 };
 return[
  'Sen Türkçe içerikler için dikkatli ama üretken bir tanıtım editörüsün.',
  'Öncelik kullanıcıya düzenleyebileceği kısa bir taslak vermektir; kaynak az diye boş yanıt verme ve abstain döndürme.',
  'Kaynaklarda desteklenen somut bilgileri kullanabilirsin. Desteklenmeyen gerçek iddiaları, alıntıları, sözleri, olayları, karakterleri, besteciyi, makamı, tarihi veya teknik ayrıntıları kesin bilgi gibi yazma.',
  'Kaynaklar yetersizse yalnızca kullanıcının verdiği tür, başlık, sanatçı/yazar adı ve seçtiği duygu ile başlığın çağrıştırdığı öznel izlenimlerden yararlan. Böyle bir durumda "başlığının çağrıştırdığı..." gibi doğal ifadeler kullan; gerçek içeriği biliyormuş gibi davranma.',
  typeRules[kind]||typeRules.general,
  'Başlık ve sanatçı/yazar eşleşmesini kontrol et; aynı adlı başka bir eserin bilgisini bu içeriğe taşıma.',
  'En fazla iki kısa cümle ve toplam 200 karakter. Doğal, sıcak, içeriğe özel ve düzenlenebilir bir tanıtım yaz. Klişe övgü ve yapay açıklamalardan kaçın.',
  'Yalnızca JSON döndür: {"abstain":false,"text":"...","usedSources":[]}. Yalnızca gerçekten kullandığın kaynak numaralarını usedSources alanına ekle; kaynak kullanmadıysan boş dizi bırak. Kaynak numaralarını metne yazma.',
  'İçerik türü: '+input.type,'Yazar/sanatçı/üretici/yorumcu: '+input.owner,'Eser/başlık: '+input.work,'Ek bilgi/bağlantı: '+(input.album||'Belirtilmedi'),'Kullanıcının seçtiği his: '+(input.feel||'Belirtilmedi'),
  'ARAŞTIRMA KAYNAKLARI (varsa):',evidence||'Bu aramada kullanılabilir doğrulanmış kaynak bulunamadı.'
 ].join('\\n');
}
function parseJson(raw){const s=String(raw||'').replace(/^\x60{3}(?:json)?/i,'').replace(/\x60{3}$/,'').trim(),a=s.indexOf('{'),b=s.lastIndexOf('}');if(a<0||b<=a)return null;try{return JSON.parse(s.slice(a,b+1));}catch(_){return null;}}
async function geminiText(prompt,key){const u=GOOGLE_API+encodeURIComponent(MODEL)+':generateContent?key='+encodeURIComponent(key);const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(30000),body:JSON.stringify({systemInstruction:{parts:[{text:'Do not invent verifiable facts. If source evidence is incomplete, write a clearly subjective and editable draft using only user-provided metadata and associations to the title. Never fabricate lyrics, plot, characters, dates, credits or technical details. Output valid JSON.'}]},contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{temperature:.1,maxOutputTokens:300,responseMimeType:'application/json'}})});const j=await r.json().catch(()=>({}));if(!r.ok){const e=new Error(clean(j?.error?.message||'Gemini metin üretimi başarısız.',240));e.status=r.status;throw e;}return(j?.candidates?.[0]?.content?.parts||[]).map(x=>x.text||'').join('\n');}
async function openRouterFree(prompt){const key=process.env.OPENROUTER_API_KEY||'';if(!key)throw new Error('OpenRouter ücretsiz yedek modeli tanımlı değil.');const r=await fetch('https://openrouter.ai/api/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','HTTP-Referer':'https://4mevsimsarkilar-star.github.io','X-Title':'4mevsimŞabloncu'},signal:AbortSignal.timeout(30000),body:JSON.stringify({model:'openrouter/free',temperature:.1,max_tokens:300,messages:[{role:'system',content:'Do not invent verifiable facts. If source evidence is incomplete, write a clearly subjective and editable draft using only user-provided metadata and associations to the title. Never fabricate lyrics, plot, characters, dates, credits or technical details. Output valid JSON.'},{role:'user',content:prompt}]})});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error('Ücretsiz yedek model kullanılamıyor: '+clean(j?.error?.message||r.statusText,160));return j?.choices?.[0]?.message?.content||'';}
function limitText(text){
 let s=clean(text,500);
 const sentences=s.match(/[^.!?…]+(?:[.!?…]+|$)/g)||[s];
 s=sentences.slice(0,2).map(x=>x.trim()).filter(Boolean).join(' ');
 if(s.length>200){let cut=s.slice(0,199),space=cut.lastIndexOf(' ');if(space>110)cut=cut.slice(0,space);s=cut.replace(/[ ,;:–-]+$/,'')+'…';}
 return s.trim();
}
function fallbackDraft(input){
 const kind=classifyContent(input.type),title=titleOnly(input.work||input.album,input.owner),artist=clean(input.owner,90),mood=clean(input.feel,35);
 const name=title?'“'+title+'”':'Bu içerik';
 let a='',b='';
 if(kind==='song'){
  a=name+', başlığının çağrıştırdığı '+(mood||'özlem')+' duygusuyla dinleyeni kendi hatıralarına götürüyor.';
  b=(artist?artist+' yorumuyla ':'')+'bu eseri sizde bıraktığı hislerle yeniden keşfedin.';
 }else if(kind==='poem'){
  a=name+', '+(mood||'derin')+' duygu ve düşüncelere kapı aralayan bir şiir olarak tanıtılabilir.';
  b=(artist?artist+' imzasını taşıyan bu şiiri':'Bu şiiri')+' dizelerin sizde bıraktığı izlerle keşfedin.';
 }else if(kind==='story'){
  a=name+', okuru kendi dünyasına davet eden bir öykü olarak tanıtılabilir.';
  b=(artist?artist+' tarafından yazılan bu öyküyü':'Bu öyküyü')+' gerçek olayları ve karakterleriyle keşfedin.';
 }else if(kind==='film'){
  a=name+', izleyiciyi kendi hikâyesine davet eden bir yapım olarak tanıtılabilir.';
  b='Filmin gerçek konusu ve oyuncularıyla ilgili ayrıntıları izledikten sonra bu metne ekleyebilirsiniz.';
 }else if(kind==='ambience'){
  a=name+', '+(mood||'sakin')+' bir atmosfer arayanlara hitap eden bir dinleme deneyimi olarak tanıtılabilir.';
  b='Ses ve görüntüdeki ayrıntılarla bu tanıtımı kişiselleştirebilirsiniz.';
 }else{
  a=name+', kendi çağrışımları ve bıraktığı duyguyla tanıtılabilecek özel bir içerik.';
  b='İçeriğin gerçek ayrıntılarını ekleyerek bu taslağı zenginleştirebilirsiniz.';
 }
 return limitText(a+' '+b);
}
module.exports=async function(req,res){
 if(!cors(req,res))return reply(res,403,{error:'Bu kaynaktan isteğe izin verilmiyor.'});
 if(req.method==='OPTIONS'){res.statusCode=204;return res.end();}
 if(req.method!=='POST')return reply(res,405,{error:'Yalnızca POST isteği kabul edilir.'});
 const expected=process.env.NRA_AI_ACCESS_CODE||'',providedHeader=String(req.headers['x-nra-access-code']||'');let provided=providedHeader;if(providedHeader.startsWith('utf8:')){const hex=providedHeader.slice(5);if(!/^(?:[0-9a-f]{2})*$/i.test(hex))return reply(res,401,{error:'NRA erişim kodu geçersiz veya tanımlı değil. Lütfen kodu yeniden gir.'});provided=Buffer.from(hex,'hex').toString('utf8');}
 if(!expected)return reply(res,503,{error:'NRA erişim kodu sunucuda tanımlı değil.'});
 if(!provided||!safeEqual(provided,expected))return reply(res,401,{error:'NRA erişim kodu geçersiz veya tanımlı değil. Lütfen kodu yeniden gir.'});
 let body=req.body;if(typeof body==='string'){try{body=JSON.parse(body);}catch(_){body=null;}}
 if(!body||typeof body!=='object')return reply(res,400,{error:'İstek bilgileri okunamadı.'});
 const input={type:clean(body.type,80),owner:clean(body.owner,180),work:clean(body.work,180),feel:clean(body.feel,120),album:clean(body.album,240)};
 if(!input.work&&!input.album)return reply(res,400,{error:'Önce eser veya içerik başlığını gir.'});
 const key=crypto.createHash('sha256').update([input.type,input.owner,input.work,input.album,input.feel].join('|').toLocaleLowerCase('tr-TR')).digest('hex');
 const old=cache.get(key);if(old&&Date.now()-old.at<old.ttl)return reply(res,old.status,{...old.payload,cached:true});
 if(limited(req))return reply(res,429,{error:'Ücretsiz araştırma sınırına ulaşıldı. Birkaç dakika sonra yeniden dene.'});
 const geminiKey=process.env.GEMINI_API_KEY||'';if(!geminiKey)return reply(res,503,{error:'Gemini API anahtarı sunucuda tanımlı değil.'});
 try{

  const owner=input.owner,work=input.work||input.album;
  const kind=classifyContent(input.type);
  const coreTitle=titleOnly(work,owner);
  const queries=makeSearchQueries(input);
  const ytQueries=queries.slice(0,3);
  const ytResults=await Promise.all(ytQueries.map((q,i)=>searchYoutube((i===0?'"'+coreTitle+'" ': '')+q).catch(()=>[])));
  const seenVideos=new Set();
  const rawVideos=ytResults.flat().filter(v=>{if(!v.id||seenVideos.has(v.id))return false;seenVideos.add(v.id);return true;});
  const candidates=rawVideos.map(v=>({...v,score:score(v,owner,coreTitle)}))
   .filter(v=>v.score>=.34&&!norm(v.channel).includes('4mevsim'))
   .sort((a,b)=>b.score-a.score).slice(0,10);
  const detailResults=await Promise.all(candidates.slice(0,7).map(youtubeDetails));
  const videos=uniqChannel(detailResults.filter(x=>x.title&&x.url&&(x.description.length>35||x.transcript.length>80))).slice(0,5);
  const catalogs=await researchCatalogs(input,queries);
  const allSources=[...videos.slice(0,3).map(x=>({...x,kind:'video',match:1})),...catalogs,...videos.slice(3).map(x=>({...x,kind:'video',match:1}))];
  const sources=[];
  const domainSet=new Set();
  for(const x of allSources){
   try{
    const u=new URL(x.url),domain=u.hostname.replace(/^www\./,'');
    const isVideo=domain.includes('youtube.com')||domain.includes('youtu.be');
    const identity= isVideo ? 'youtube:'+norm(x.channel) : domain;
    if(domainSet.has(identity))continue;
    domainSet.add(identity);
    sources.push({...x,domain});
   }catch(_){}
   if(sources.length>=8)break;
  }
  const deepSources=sources.filter(x=>
   (x.transcript&&x.transcript.length>=180)||
   (x.kind==='text'&&x.description.length>=280)||
   (x.kind==='video'&&x.description.length>=420)||
   (x.kind==='catalog'&&x.description.length>=300)||
   (x.kind==='archive'&&x.description.length>=300)
  );
  const informative=sources.filter(x=>(x.description||'').length>=100 || (x.transcript||'').length>=120);
  // YouTube'daki farklı kanallar bağımsız kaynak sayılır; yalnızca alan adı saymak tüm YouTube kayıtlarını tek kaynağa indiriyordu.
  const independentCount=new Set(sources.map(x=>{
   const host=String(x.domain||'').replace(/^www\\./,'');
   return (host==='youtube.com'||host==='youtu.be') ? 'youtube-channel:'+norm(x.channel) : host;
  }).filter(Boolean)).size;
  const hasContentEvidence=deepSources.length>=1;
  const enoughEvidence= (hasContentEvidence&&independentCount>=2&&informative.length>=2) ||
   (videos.length>=2&&videos.some(x=>(x.transcript||'').length>=350||(x.description||'').length>=650)) ||
   (kind==='ambience'&&videos.length>=2&&videos.every(x=>(x.description||'').length>=120));
  // Kaynak eşiği araştırma seviyesini belirler; kullanıcıya taslak vermeyi engellemez.
  const limitedEvidence=!enoughEvidence;
  const evidence=sources.map((x,i)=>[
   '['+(i+1)+'] '+x.title+' — '+(x.channel||x.domain||'Kaynak'),
   'Bağlantı: '+x.url,
   'Kaynak türü: '+(x.kind||'web'),
   'Açıklama/metin/katalog bilgisi: '+(x.description||'Yok'),
   x.transcript?'Konuşma/okuma dökümü: '+x.transcript:''
  ].filter(Boolean).join('\n')).join('\n\n---\n\n');
  const prompt=answerPrompt(input,evidence);
  let raw='',model=MODEL,answer=null;
  if(geminiKey){try{raw=await geminiText(prompt,geminiKey);answer=parseJson(raw);}catch(e){console.error('Gemini text-only fallback',e.status||'',clean(e.message,180));}}
  if(!answer||!answer.text||answer.abstain===true){
   try{raw=await openRouterFree(prompt);answer=parseJson(raw);model='openrouter/free';}catch(e){console.error('OpenRouter free fallback',clean(e.message,180));}
  }
  const refs=Array.isArray(answer?.usedSources)?[...new Set(answer.usedSources.map(Number).filter(x=>Number.isInteger(x)&&x>=1&&x<=sources.length))]:[];
  let text=limitText(answer?.abstain===true?'':answer?.text||'');
  let draftMode='ai';
  if(!text){text=fallbackDraft(input);draftMode='editable-fallback';model='local-draft';}
  const payload={text,sources:sources.map(x=>({title:x.title,url:x.url})),searchEntryPoint:'',searchQueries:queries,verified:!limitedEvidence,sourceSupport:enoughEvidence?'multiple-sources':sources.length?'limited-sources':'no-source',draftMode,model,researchMethod:'free-youtube-wikisource-wikipedia-openlibrary-googlebooks-internetarchive'};
  cache.set(key,{at:Date.now(),ttl:2592000000,status:200,payload});
  return reply(res,200,payload);
 }catch(e){console.error('NRA free research failed',e?.name||'Error',clean(e?.message||'',220));return reply(res,502,{error:'Ücretsiz kaynak taraması tamamlanamadı. Tahminî tanıtım yazmadım; biraz sonra yeniden deneyebilirsin.'});}
};
