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
// The browser watcher handles notifications while MKVDrama blocks hosted runners.
if(require.main===module && process.env.CHECK_MKV==='1') main().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={episodes,main};
