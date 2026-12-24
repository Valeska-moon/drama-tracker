const fs = require('fs');
const path = require('path');

const STATE_FILE = process.env.STATE_FILE || path.join(__dirname, 'state.json');
const SHOWS_FILE = process.env.SHOWS_FILE || path.join(__dirname, 'shows.json');
const TOKEN = process.env.TELEGRAM_TOKEN, CHAT = process.env.TELEGRAM_CHAT_ID;

const range = (a) => { const out = []; for (let i = 0; i < a.length; i++) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; out.push(j > i ? `${a[i]}–${a[j]}` : `${a[i]}`); i = j; } return out.join(', '); };
function episodes(html, total) {
  const found = new Set();
  const clean = html.replace(/<!--[\s\S]*?-->|<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
    .replace(/&(?:nbsp|#160);/gi,' ').replace(/&(?:[nm]dash|#821[12]);/gi,'-');
  function scan(txt, heading) {
    txt = txt.replace(/[\s\u200b-\u200f]+/g,' ').trim();
    if (heading) txt = txt.replace(/^.{1,40}?\s+[-‐‑‒–—−]\s+/,'');
    const m = txt.length <= 60 && txt.match(/^(?:episodes?|ep\.?)\s*0*(\d{1,3})(?!\d)(?:\s*[-‐‑‒–—−]\s*0*(\d{1,3})(?!\d))?/i);
    if (!m) return;
    const a=+m[1], b=+(m[2]||a);
    if (!a || b<a || b>total || b-a>80) return;
    for(let n=a;n<=b;n++) found.add(n);
  }
  for(const m of clean.matchAll(/<(h[1-6]|[a-z]+\b(?=[^>]*role=["']heading["']))\b[^>]*>([\s\S]*?)<\/\1>/gi)) scan(m[2].replace(/<[^>]*>/g,''),true);
  for(const line of clean.split(/<[^>]+>/)) scan(line,false);
  return [...found].sort((a,b)=>a-b);
}
async function notify(text) {
  if (!TOKEN || !CHAT) throw Error('Telegram not configured');
  const r = await fetch('https://api.telegram.org/bot'+TOKEN+'/sendMessage',{
    method:'POST', headers:{'content-type':'application/json'},
    body:JSON.stringify({chat_id:CHAT,text,disable_web_page_preview:true}),
    signal:AbortSignal.timeout(15000)
  });
  if (!r.ok || !(await r.json()).ok) throw Error('Telegram '+r.status);
}
async function main(){
  const {shows}=JSON.parse(fs.readFileSync(SHOWS_FILE,'utf8'));
  const state=JSON.parse(fs.readFileSync(STATE_FILE,'utf8'));
  const records=state.mkvVideo ||= {};
  for(const s of shows){
    const done=new Set((s.translated||[]).map(Number));
    const total=+s.totalEpisodes||999;
    if(done.size>=total || !/^https:\/\/(?:www\.)?mkvdrama\.(net|org)\/[\w-]+\/?(?:[?#].*)?$/i.test(s.mkvUrl)) continue;
    const url=new URL(s.mkvUrl); url.hash=''; url.search='';
    const rec=records[s.id] ||= {seen:[]};
    try {
      const r=await fetch(url.href,{redirect:'error',signal:AbortSignal.timeout(20000)});
      if(!r.ok) throw Error('HTTP '+r.status);
      const html=await r.text();
      if(/<title>Just a moment/i.test(html)) throw Error('challenge');
      const list=episodes(html,total);
      if(!list.length) throw Error('no episodes detected');
      const fresh=list.filter(n=>!done.has(n)&&!rec.seen.includes(n));
      if(rec.ready && fresh.length){
        await notify('🎬 '+(s.ruTitle||s.title)+'\nНа MKVDrama '+(fresh.length===1?'вышла серия ':'вышли серии ')+range(fresh)+'\n'+url.href);
      }
      rec.seen=[...new Set([...rec.seen,...list])].sort((a,b)=>a-b);
      rec.ready=true;
      delete rec.error;
      console.log(s.title,list);
    } catch(e) {
      rec.error=e.message;
      console.warn(s.title,rec.error);
    }
  }
  fs.writeFileSync(STATE_FILE,JSON.stringify(state,null,2));
}

const SITE = 'https://ww20.myasiantv.es/';
const slug = (s) => String(s || '').toLowerCase().replace(/[’‘`'"]/g, '').replace(/\(\d{4}\)/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
function matches(urlName, showSlug) {
  if (!showSlug) return false;
  const base = urlName.replace(/-(?:19|20)\d{2}(?:-[a-z]{1,2})?$/, '');
  const flat = (x) => x.replace(/[^a-z0-9]/g, ''); // без дефисов: «its-just-business» = «it-s-just-business»
  return flat(base) === flat(showSlug) || flat(urlName) === flat(showSlug);
}


function links(html,sl){
  const found = new Map();
  for(const a of html.matchAll(/<a\b[^>]*?href=["']([^"']*\/ep\/([^"'/?#]+)[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)){
    const ep=a[2].match(/^(.*?)-episode-(\d+)(?:-english-subbed|-subbed)?$/i);
    if(!ep || !matches(ep[1],sl)) continue;
    const label=a[3].replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
    if(/^SUB\b/i.test(label)) found.set(+ep[2],new URL('/ep/'+a[2]+'/',SITE).href);
  }
  return found;
}
async function page(path){
  try{
    const r=await fetch(new URL(path,SITE),{signal:AbortSignal.timeout(12000),headers:{'accept-language':'en'}});
    if(r.ok && /^(?:ww\d+\.)?myasiantv\.es$/.test(new URL(r.url).hostname)) return await r.text();
  }catch{}
  return '';
}
async function subtitles(){
  const {shows}=JSON.parse(fs.readFileSync(SHOWS_FILE,'utf8'));
  const state=JSON.parse(fs.readFileSync(STATE_FILE,'utf8'));
  const records=state.myAsianSub ||= {}, first=!state.myAsianReady;
  const front=await page('/');
  const hints=Array.from(front.matchAll(/\/ep\/([\w-]+?)-episode-\d+-english-subbed/gi),m=>m[1]);
  let checked=0;
  for(const s of shows){
    const done=new Set((s.translated||[]).map(Number)), total=+s.totalEpisodes||999;
    const sl=slug(s.siteName||s.title);
    if(done.size>=total || !sl) continue;
    const rec=records[s.id] ||= {seen:[]};
    const saved=[s.matvUrl,rec.url,state.links?.[s.id]].map(u=>String(u||'').match(/\/tv\/([\w-]+)/)?.[1]).filter(Boolean);
    const year=String(s.startDate||'').slice(0,4);
    const candidates=new Set([...saved,...hints.filter(h=>matches(h,sl)),sl,sl+'-'+year]);
    let found;
    for(const c of candidates){
      const path='/tv/'+c+'/';
      const html=await page(path);
      if(!html) continue;
      const list=links(html,s.matvUrl && c===saved[0]?c.replace(/-20\d\d$/,''):sl);
      if(!list.size && !(html.includes('/ep/'+c+'-episode-') && /class=['"]type NEXT/i.test(html))) continue;
      found=list;
      rec.url=new URL(path,SITE).href;
      (state.links ||= {})[s.id]=rec.url;
      break;
    }
    if(!found){console.warn(s.title,'нет страницы с сериями');continue;}
    checked++;
    const fresh=[];
    for(const [n,url] of found){
      if(!n || n>total || rec.seen.includes(n)) continue;
      if(done.has(n)){rec.seen.push(n);continue;}
      const html=await page(url);
      if(!html || /coming\.jpg|coming soon/i.test(html) && !/playeroptionsul|choose-server/.test(html)) continue;
      if(first) rec.seen.push(n);
      else fresh.push(n);
    }
    fresh.sort((a,b)=>a-b);
    if(fresh.length){
      try{
        await notify('✅ '+(s.ruTitle||s.title)+'\nMyAsianTV · английские субтитры · '+(fresh.length===1?'серия ':'серии ')+range(fresh)+'\n'+(fresh.length===1?found.get(fresh[0]):rec.url));
        rec.seen.push(...fresh);
      }catch{ console.error('Ошибка доставки в Telegram',s.title);process.exitCode=1; }
    }
    rec.seen.sort((a,b)=>a-b);
    console.log(s.title,'SUB',rec.seen.join(','));
  }
  if(checked) state.myAsianReady=true;
  else if(!hints.length) throw Error('MyAsianTV недоступен');
  console.log('MyAsianTV:',checked,first?'начальная сверка':'проверено');
  fs.writeFileSync(STATE_FILE,JSON.stringify(state,null,2));
}
// MKVDrama stays in the browser unless explicitly enabled here.
if(require.main===module) subtitles().then(()=>process.env.CHECK_MKV==='1'?main():null).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={episodes,main,links,subtitles};
