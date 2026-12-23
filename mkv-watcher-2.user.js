// ==UserScript==
// @name         Сторож серии (MKVDrama)
// @namespace    bl-tracker
// @version      1.25
// @description  Автопроверка сериалов Lumera на https://mkvdrama.net/#lumera и ручная слежка на странице сериала.
// @match        *://*.mkvdrama.net/*
// @match        *://*.mkvdrama.org/*
// @match        *://mkvdrama.*/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_notification
// @grant        GM_xmlhttpRequest
// @connect      api.telegram.org
// @connect      raw.githubusercontent.com
// @connect      valeska-moon.github.io
// @noframes
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const KEY = 'watch:' + location.origin + location.pathname;
  const ivlMin = () => +GM_getValue('ivl', 3) || 3; // минут между обновлениями (по умолчанию 3)
  const fmt = t => { t = Math.max(0, Math.ceil(t)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
  const isChallenge = () => {
    const t = (document.title || '').toLowerCase(), b = (document.body && document.body.innerText || '').slice(0, 1500).toLowerCase();
    return /just a moment|attention required|ddos|security check|access denied|too many requests/.test(t) ||
      /verify you are human|checking your browser|are you a robot|confirm you are human|too many requests|проверка безопасности/.test(b) ||
      !!document.querySelector('#challenge-form, .cf-challenge, #cf-challenge-running, iframe[src*="challenges.cloudflare"]');
  };

  // ---- поиск номеров серий на странице ----
  function readEpisodes(doc) {
    const found = new Set();
    // Список выходов: "Episode 03" или заголовок "GAGA - Episode 01 - 04".
    const re = /^(?:episodes?|ep\.?)\s*0*(\d{1,3})(?!\d)(?:\s*[-‐‑‒–—−]\s*0*(\d{1,3})(?!\d))?/i;
    const add = (a, b) => { a = +a; b = b ? +b : a; if (b < a || b - a > 80) b = a; for (let i = a; i <= b; i++) found.add(i); };
    const scan = (txt, heading = false) => {
      txt = txt.replace(/[\s\u00a0\u200b-\u200f]+/g, ' ').trim();
      if (heading) txt = txt.replace(/^.{1,40}?\s+[-‐‑‒–—−]\s+(?=(?:episodes?|ep\.?)\s*\d)/i, '');
      if (txt.length > 40) return;
      const match = txt.match(re);
      if (match) add(match[1], match[2]);
    };
    const els = doc.querySelectorAll('body *');
    els.forEach(el => {
      if (el.closest('#bl-watch') || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName)) return;
      let own = '';
      el.childNodes.forEach(n => { if (n.nodeType === 3) own += n.nodeValue; });
      if (el.matches('h1,h2,h3,h4,h5,h6,[role="heading"]')) scan(el.textContent || '', true);
      else scan(own);
    });
    if (!found.size) {
      // запасной путь: видимый текст страницы построчно (не зависит от разметки)
      const panel = doc.getElementById('bl-watch'); if (panel) panel.style.display = 'none';
      (doc.body.innerText || '').split(/\n+/).forEach(line => scan(line));
      if (panel) panel.style.display = '';
    }
    if (!found.size) els.forEach(el => { if (!el.closest('#bl-watch')) scan(el.textContent || ''); });
    return found;
  }
  const episodes=()=>readEpisodes(document);
  if (['#lumera','#lumera-scan','#lumera-done'].includes(location.hash) && location.origin === 'https://mkvdrama.net' && window.top===window && !isChallenge()) {
    const panel=document.createElement('section');
    panel.style.cssText='position:fixed;inset:0;z-index:2147483647;overflow:auto;background:#18131b;color:#fff;padding:0;text-align:left';
    const root=panel.attachShadow({mode:'closed'});
    const sheet=new CSSStyleSheet();
    sheet.replaceSync(`
        *{box-sizing:border-box}main{min-height:100vh;background:radial-gradient(ellipse at top left,#362136,transparent 58%),#120f17;color:#fff4fb;font:15px/1.45 system-ui;padding:clamp(18px,4vw,60px)}
        section{max-width:1060px;margin:auto}header,footer,.line{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
        header{padding-bottom:22px;border-bottom:1px solid #ffffff24}h1{font-size:28px;letter-spacing:-1px;margin:0}small,footer,p{color:#c6b7cd;font-size:13px}p{margin:6px 0 0}
        .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,295px),1fr));gap:14px;margin:24px 0}
        a{color:inherit;text-decoration:none}article{height:100%;padding:19px;border:1px solid #ffffff19;border-radius:20px;background:#28212f;display:flex;flex-direction:column;gap:14px}
        article:hover{border-color:#ff9bd1}article.ready{background:#382336;border-color:#ea80b9}
        .poster{display:flex;gap:14px;align-items:center}.poster canvas,.stub{width:74px;height:100px;border-radius:11px;object-fit:cover;flex:none;background:#493246}.stub{display:grid;place-items:center;font-size:26px}.poster div{min-width:0;overflow-wrap:anywhere}strong{font-size:18px;overflow-wrap:anywhere;display:block}b{font-size:23px}i{font-style:normal;color:#e3cafa;font-size:13px} .ready i{color:#ffabd6;font-weight:700}
        .line{margin-top:auto}aside{background:#ffffff17;border-radius:6px;height:6px}aside div{border-radius:6px;height:100%;background:#c598ee}.ready aside div{background:#ff96c9}
        button{cursor:pointer;border:none;border-radius:30px;background:#ffa3d2;color:#301529;padding:11px 18px;font:600 14px system-ui}
        footer{margin:20px 0}footer a{color:#f7acd8}summary{cursor:pointer;color:#ecd5f6}
        `);
    root.adoptedStyleSheets=[sheet];
    function poster(canvas){
      const url=canvas.dataset.cover;
      if(!url.startsWith('https://raw.githubusercontent.com/Valeska-moon/drama-tracker/main/covers/'))return;
      const ctx=canvas.getContext('2d'), w=canvas.width, h=canvas.height;
      ctx.font='48px system-ui';ctx.textAlign='center';ctx.fillText('🌙',w/2,h/2+16);
      const cacheKey='poster:'+url.split('?')[0].split('/').pop();
      const saved=GM_getValue(cacheKey,null);
      if(saved?.pixels?.length===w*h*4){
        ctx.putImageData(new ImageData(Uint8ClampedArray.from(saved.pixels,c=>c.charCodeAt(0)),w,h),0,0);
        if(saved.url===url)return;
      }
      const loadCover=src=>new Promise((resolve,reject)=>GM_xmlhttpRequest({
        method:'GET',url:src,responseType:'blob',timeout:15000,anonymous:true,
        onload:r=>r.status===200?createImageBitmap(r.response).then(resolve,reject):reject(Error('cover')),
        ontimeout:reject,onerror:reject
      }));
      loadCover(url).catch(()=>loadCover(url.replace('raw.githubusercontent.com/Valeska-moon/drama-tracker/main/','valeska-moon.github.io/drama-tracker/'))).then(bitmap=>{
        const scale=Math.max(w/bitmap.width,h/bitmap.height);
        ctx.drawImage(bitmap,(w-bitmap.width*scale)/2,(h-bitmap.height*scale)/2,bitmap.width*scale,bitmap.height*scale);
        bitmap.close();
        GM_setValue(cacheKey,{url,pixels:Array.from(ctx.getImageData(0,0,w,h).data,n=>String.fromCharCode(n)).join("")});
      }).catch(()=>{});
    }
    panel.id='bl-watch';document.body.append(panel);
    document.title='🌙 Lumera · MKVDrama';
    const request = opts=>new Promise((resolve,reject)=>GM_xmlhttpRequest({...opts,timeout:25000,
      onload:r=>r.status===200?resolve(r.responseText):reject(Error('HTTP '+r.status)),
      ontimeout:()=>reject(Error('тайм-аут')),onerror:()=>reject(Error('ошибка соединения'))}));
    // Calendar rules from drama-tracker/lib.js
  const pad = (n) => String(n).padStart(2, '0');
  const parseDate = (s) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  };
  const fmtDate = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const addDays = (d, n) => new Date(d.getTime() + n * 864e5);

  const hasEpisodeDates = (show) => Boolean(show?.episodeDates && typeof show.episodeDates === 'object' && !Array.isArray(show.episodeDates));
  const readEpisodeStamp = (value) => {
    const m = String(value || '').trim().match(/^(\d{4}-\d{2}-\d{2})(?:\s+([01]?\d|2[0-3]):([0-5]\d))?$/);
    if (!m || fmtDate(parseDate(m[1])) !== m[1]) return null;
    return { date: m[1], ...(m[2] ? { time: pad(m[2]) + ':' + m[3] } : {}) };
  };


  function generateEpisodes(show) {
    const total = parseInt(show.totalEpisodes, 10) || 0;
    const eps = [];
    if (total < 1) return eps;
    if (hasEpisodeDates(show)) {
      for (let n = 1; n <= total; n++) {
        const original = readEpisodeStamp(show.episodeDates[n]);
        if (!original) continue; // ещё не назначенная серия в календарь не попадает
        eps.push({ n, ...original, ...(readEpisodeStamp(show.overrides?.[n]) || {}) });
      }
      return eps;
    }
    if (!show.startDate) return eps;

    const skip = new Set(show.skipDates || []);
    const batch = Math.max(1, parseInt(show.premiereBatch, 10) || 1); // сколько серий в день премьеры
    let perDay = Math.max(1, parseInt(show.perDay, 10) || 1);
    let weekdays = (show.weekdays || []).map(Number);
    let day = parseDate(show.startDate);
    if (!weekdays.length) weekdays = [day.getUTCDay()];
    const changes = new Map((show.scheduleChanges || [])
      .filter(change => Number.isInteger(change.fromEpisode) && change.fromEpisode > batch &&
        change.fromEpisode <= total && change.weekdays.length && change.perDay > 0)
      .map(change => [change.fromEpisode, change]));

    let n = 1;
    for (let i = 0; i < batch && n <= total; i++) eps.push({ n: n++, date: fmtDate(day) });

    // При заданной дате обычные серии начинаются с первого подходящего дня.
    if (show.firstRegularDate > show.startDate) {
      day = addDays(parseDate(show.firstRegularDate), -1);
    }

    let guard = 0;
    while (n <= total && guard++ < 3000) {
      const change = changes.get(n);
      if (change) {
        weekdays = change.weekdays;
        perDay = change.perDay;
        changes.delete(n);
      }
      day = addDays(day, 1);
      const date = fmtDate(day);
      if (!weekdays.includes(day.getUTCDay()) || skip.has(date)) continue;
      for (let i = 0; i < perDay && n <= total && !changes.has(n); i++) {
        eps.push({ n: n++, date });
      }
    }

    // Ручные исправления отдельных серий: { "5": "2026-12-04" } или { "5": "2026-12-04 21:30" }
    const ov = show.overrides || {};
    for (const e of eps) {
      const v = ov[String(e.n)];
      if (!v) continue;
      const [d, t] = String(v).trim().split(/\s+/);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) e.date = d;
      if (t && /^\d{1,2}:\d{2}$/.test(t)) e.time = t;
    }
    return eps;
  }


    const today=()=>fmtDate(new Date(Date.now()+10800000));
    function plan(s,day,seen){
      const done=new Set((s.translated||[]).map(Number));
      const known=new Set(seen.map(Number));
      const episodes=generateEpisodes(s).filter(e=>e.date<=day&&!done.has(e.n)&&(e.date===day||!known.has(e.n)));
      const due=episodes.map(e=>e.n);
      const late=episodes.filter(e=>e.date<day).map(e=>e.n);
      return {due,late,waiting:due.filter(n=>!known.has(n))};
    }
    let timer;
    function later(){
      const ms=86400000-(Date.now()+10800000)%86400000;
      clearTimeout(timer);
      timer=setTimeout(()=>run(true),Math.min(900000,ms+500));
    }
    async function run(refresh=false){
      clearTimeout(timer);
      const day=today();
      const token=GM_getValue('tgToken',''),chat=GM_getValue('tgChat','');
      const batch=GM_getValue('lumeraBatch25',null);
      let rows=batch?.rows||[];
      const start='/?lumera=start#lumera', end='/?lumera=done#lumera-done';
      const next=q=>q.length?new URL(q[0].mkvUrl).pathname+'#lumera-scan':end;
      if((!batch||batch.day!==day)&&location.hash!=='#lumera')refresh=true;
      let finished=!refresh&&location.hash==='#lumera-done';
      const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
      function draw(status){
        const cards=[...rows].sort((a,b)=>b.waiting.length-a.waiting.length);
        root.innerHTML=`<main><section><header><div><h1>🌙 Слежение · ${day.slice(8)}.${day.slice(5,7)}</h1><p>${esc(status)} · ${token&&chat?'Telegram настроен':'Настрой Telegram через ⚙ на странице сериала'}</p></div>${finished?'<button>↻ Проверить сейчас</button>':''}</header>
        <div class="grid">${cards.map(c=>`<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer"><article class="${!c.waiting.length?'ready':''}">
        <div class="poster">${c.cover?`<canvas width="148" height="200" data-cover="${esc(c.cover)}" role="img" aria-label="Обложка · ${esc(c.name)}"></canvas>`:'<span class="stub">🌙</span>'}<div><strong>${esc(c.name)} ↗</strong><small>${esc(c.title)}</small></div></div>
        <div class="line"><span>К выпуску · <b>${c.due.join(', ')}</b></span>
        <i>${c.error?'⚠ '+esc(c.error):!c.waiting.length?'✓ Уже на MKVDrama':'Ждём · '+c.waiting.join(', ')}</i></div>
        ${c.late.some(n=>c.waiting.includes(n))?'<small style="color:#ffb7d9">Задерживаются · '+c.late.filter(n=>c.waiting.includes(n)).join(', ')+'</small>':''}
        <aside><div data-progress="${100*(1-c.waiting.length/c.due.length)}"></div></aside></article></a>`).join('')}</div>
        ${finished&&!cards.length?'Сейчас нет серий для проверки.':''}
        <footer><span>Расписание по Минску · Сверка каждые 15 минут · Оставь вкладку открытой</span><a target="_blank" rel="noopener" href="https://valeska-moon.github.io/drama-tracker/">Открыть трекер ↗</a></footer>
        <details><summary>Как добавить сериал?</summary><p>В трекере укажи ссылку на страницу сериала на MKVDrama в поле для скачивания видео и сохрани. Поиск начнётся в день выхода и продолжится после полуночи, пока серия не появится или ты не отметишь её переведённой.</p></details></section></main>`;
        root.querySelectorAll('[data-progress]').forEach(el=>el.style.width=el.dataset.progress+'%');
        root.querySelectorAll('canvas').forEach(poster);
        const btn=root.querySelector('button');
        if(btn)btn.onclick=()=>run(true);
      }
      function complete(){
        finished=true;
        const count=rows.reduce((n,c)=>n+c.waiting.length,0);
        draw((count?'Ждём ещё · '+count:'Все серии найдены')+' · '+new Date().toLocaleTimeString('ru-RU',{timeZone:'Europe/Minsk'}));
        later();
      }
      if(finished){complete();return;}
      draw('Сверяю расписание…');
      try{
        let queue=batch?.queue||[];
        if(refresh||location.hash==='#lumera'){
          rows=[];queue=[];
          const sources=['https://valeska-moon.github.io/drama-tracker/','https://raw.githubusercontent.com/Valeska-moon/drama-tracker/main/'];
          let shows;
          try{
            shows=await Promise.any(sources.map(async base=>{
              const data=JSON.parse(await request({method:'GET',url:base+'shows.json?t='+Date.now()}));
              if(!Array.isArray(data.shows))throw Error('список недоступен');
              return data.shows;
            }));
            GM_setValue('savedShows22',shows);
          }catch{
            shows=GM_getValue('savedShows22',null);
            if(!shows)throw Error('нет связи с трекером');
          }
        for(const s of shows){
          const done=new Set((s.translated||[]).map(Number)),total=+s.totalEpisodes||999;
          if(done.size>=total||!/^https:\/\/mkvdrama\.net\/[\w-]+\/?(?:[?#].*)?$/i.test(s.mkvUrl))continue;
          if(GM_getValue('ended:'+s.id,'')===s.mkvUrl+'|'+total)continue;
          const {due,waiting,late}=plan(s,day,GM_getValue('lumera:'+s.id,[]));
          if(!due.length)continue;
          if(waiting.length)queue.push(s);
          const cover=/^covers\/[\w.-]+$/i.test(s.cover)?'https://raw.githubusercontent.com/Valeska-moon/drama-tracker/main/'+s.cover+'?v='+encodeURIComponent(s.coverV||0):'';
          rows.push({id:s.id,due,waiting,late,cover,name:s.ruTitle||s.title,title:s.title,url:s.mkvUrl,total:+s.totalEpisodes||0});
        }
        }else{
          const s=queue.shift();
          if(!s){location.replace(end);return;}
          if(new URL(s.mkvUrl).pathname.replace(/\/$/,'')!==location.pathname.replace(/\/$/,'')){
            const expected=next([s]);
            if(GM_getValue('resume21','')!==expected){
              GM_setValue('resume21',expected);
              location.replace(expected);return;
            }
            const stale=rows.find(c=>c.id===s.id);
            if(stale)stale.error='Проверь ссылку в трекере';
          }else{
          GM_setValue('resume21','');
          const done=new Set((s.translated||[]).map(Number)),total=+s.totalEpisodes||999;
          const card=rows.find(c=>c.id===s.id);
          draw('Проверяю '+s.title);
          try{
            let nums=[];
            for(let i=0;i<15;i++){
              await new Promise(resolve=>setTimeout(resolve,1000));
              nums=[...readEpisodes(document)].filter(n=>n>0&&n<=total).sort((a,b)=>a-b);
              if(nums.length && i>=2)break;
            }
            if(!nums.length)throw Error('Пока нет списка серий');
            const key='lumera:'+s.id, seen=GM_getValue(key,[]);
            if(today()!==day){location.replace(start);return;}
            const fresh=plan(s,day,seen).waiting.filter(n=>nums.includes(n));
            if(fresh.length){
              if(!token||!chat)throw Error('нужен Telegram');
              const text='🎬 '+(s.ruTitle||s.title)+'\nНа MKVDrama '+(fresh.length===1?'вышла серия ':'вышли серии ')+fresh.join(', ')+'\n'+s.mkvUrl;
              const answer=await request({method:'POST',url:'https://api.telegram.org/bot'+token+'/sendMessage',headers:{'Content-Type':'application/json'},data:JSON.stringify({chat_id:chat,text,disable_web_page_preview:true})});
              if(!JSON.parse(answer).ok)throw Error('Telegram не принял сообщение');
            }
            const available=new Set([...seen,...fresh].filter(n=>n>0&&n<=total));
            GM_setValue(key,[...available]);
            if(+s.totalEpisodes>0 && new Set([...available,...done]).size===total){
              GM_setValue('ended:'+s.id,s.mkvUrl+'|'+total);
              rows=rows.filter(c=>c.id!==s.id);
            }else card.waiting=plan(s,day,[...available]).waiting;
          }catch(e){if(card)card.error=e.message}
        }
        }
        GM_setValue('lumeraBatch25',{day,rows,queue});
        if(!queue.length && location.hash==='#lumera-done'){complete();return;}
        location.replace(next(queue));
        return;
      }catch(e){draw('Не удалось загрузить список · '+e.message)}
      later();
    }
    run();
    return;
  }
  const ser = n => n + ((n % 10 === 1 && n % 100 !== 11) ? ' серия' : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? ' серии' : ' серий');
  const maxEp = s => (s.size ? Math.max(...s) : null);

  // ---- сигнал ----
  let beep;
  function sound() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      let t = ctx.currentTime;
      for (let i = 0; i < 6; i++) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = i % 2 ? 880 : 1175; o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        o.start(t); o.stop(t + 0.3); t += 0.35;
      }
    } catch (e) {}
  }
  function tgStatus(t, ok) {
    const el = document.getElementById('bl-tg');
    if (el) { el.textContent = t; el.style.color = ok ? '#7dffb0' : '#ff8a8a'; }
  }
  function tg(text) {
    const tok = GM_getValue('tgToken', ''), chat = GM_getValue('tgChat', '');
    if (!tok || !chat) { tgStatus('Telegram не настроен: нажми ⚙ и впиши токен и chat id', false); return; }
    tgStatus('Отправляю в Telegram…', true);
    try {
      GM_xmlhttpRequest({ method: 'POST', url: 'https://api.telegram.org/bot' + tok + '/sendMessage',
        headers: { 'Content-Type': 'application/json' },
        data: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
        onload: r => { let j = {}; try { j = JSON.parse(r.responseText); } catch (e) {}
          j.ok ? tgStatus('✅ Отправлено в Telegram', true) : tgStatus('❌ Telegram: ' + (j.description || r.status), false); },
        onerror: () => tgStatus('❌ Нет связи с Telegram (проверь, что разрешила доступ в Tampermonkey)', false),
        ontimeout: () => tgStatus('❌ Telegram не ответил', false) });
    } catch (e) { tgStatus('❌ ' + e.message, false); }
  }
  function alertUser(ep) {
    const title = document.title;
    const msg = ep ? `Вышла серия ${ep}!` : 'На странице появилось новое!';
    try { GM_notification({ title: 'Сторож серии', text: msg + '\n' + (document.title || ''), timeout: 0, highlight: true, onclick: () => window.focus() }); } catch (e) {}
    tg('🔔 На MkvDrama вышла серия!\n' + location.href);
    sound();
    let on = true;
    setInterval(() => { document.title = on ? '🔔 ' + msg : title; on = !on; }, 800);
  }

  // ---- панель ----
  const box = document.createElement('div');
  box.id = 'bl-watch';
  box.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:2147483647;background:#17101a;color:#fff;border:1px solid #ff8ac4;border-radius:14px;padding:10px 12px;font:13px/1.35 -apple-system,Helvetica,Arial,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5);max-width:250px';
  document.body.appendChild(box);
  const btn = (id, txt, pink) => `<button id="${id}" style="all:unset;cursor:pointer;padding:6px 12px;border-radius:999px;font-weight:700;${pink ? 'background:#ff8ac4;color:#1a0b14' : 'background:#2c2230;color:#fff'}">${txt}</button>`;

  function render() {
    const st = GM_getValue(KEY, null);
    const eps = episodes(), cur = maxEp(eps);
    if (!st) {
      box.innerHTML = `<div style="margin-bottom:8px"><div style="font-size:11px;opacity:.55">сейчас на странице</div><div id="bl-cur" style="font-size:18px;font-weight:700">${cur ? ser(cur) : 'ищу серии…'}</div></div>
        <div style="display:flex;align-items:center;gap:6px">${btn('bl-go', 'Следить', true)} ${btn('bl-set', '⚙')}<span style="margin-left:auto;opacity:.4;font-size:10px">v1.25</span></div>
        <div id="bl-cfg" style="display:none;margin-top:8px">
          <input id="bl-tok" placeholder="токен бота" style="width:100%;box-sizing:border-box;margin-bottom:4px;border-radius:8px;border:1px solid #555;background:#0a0809;color:#fff;padding:4px 6px">
          <input id="bl-chat" placeholder="chat id" style="width:100%;box-sizing:border-box;margin-bottom:4px;border-radius:8px;border:1px solid #555;background:#0a0809;color:#fff;padding:4px 6px">
          <div style="margin:6px 0;opacity:.85">Обновлять раз в <select id="bl-ivl" style="border-radius:8px;border:1px solid #555;background:#0a0809;color:#fff;padding:2px 4px"><option>1</option><option>2</option><option>3</option><option>5</option></select> мин</div>
          ${btn('bl-save', 'Сохранить', true)}
        </div>`;
      box.querySelector('#bl-set').onclick = () => { const c = box.querySelector('#bl-cfg'); c.style.display = c.style.display === 'none' ? 'block' : 'none'; box.querySelector('#bl-tok').value = GM_getValue('tgToken', ''); box.querySelector('#bl-chat').value = GM_getValue('tgChat', ''); box.querySelector('#bl-ivl').value = String(ivlMin()); };
      box.querySelector('#bl-save').onclick = () => { GM_setValue('tgToken', box.querySelector('#bl-tok').value.trim()); GM_setValue('tgChat', box.querySelector('#bl-chat').value.trim()); GM_setValue('ivl', +box.querySelector('#bl-ivl').value || 3); box.querySelector('#bl-cfg').style.display = 'none'; };
      box.querySelector('#bl-go').onclick = () => {
        const now = maxEp(episodes());
        GM_setValue(KEY, { target: 0, base: now, links: document.querySelectorAll('a').length, since: Date.now() });
        location.reload();
      };
      // контент сайта может подгружаться позже: перепроверяем, пока панель открыта
      const poll = setInterval(() => {
        if (!document.getElementById('bl-cur')) { clearInterval(poll); return; }
        const c = maxEp(episodes());
        const el = document.getElementById('bl-cur');
        el.textContent = c ? ser(c) : (Date.now() - T0 > 8000 ? 'серии не найдены' : 'ищу серии…');
      }, 1000);
      return;
    }
    // режим слежения
    const isHit = c => (c && st.target && c >= st.target) || (c && st.base && c > st.base) || (!c && !st.base && document.querySelectorAll('a').length > st.links + 2);
    const fire = c => {
      GM_deleteValue(KEY);
      box.innerHTML = `<div style="font-size:15px;margin-bottom:8px">🔔 <b>${c ? 'Серия ' + c + ' вышла' : 'Что-то новое'}!</b></div><div id="bl-tg" style="font-size:12px;margin-bottom:8px"></div>${btn('bl-ok', 'Готово', true)}`;
      box.style.borderColor = '#7dffb0';
      box.querySelector('#bl-ok').onclick = () => { render(); };
      alertUser(c);
    };
    const stopWith = (why) => {
      GM_deleteValue(KEY);
      box.innerHTML = `<div style="font-size:14px;margin-bottom:6px">⚠️ <b>Слежение остановлено</b></div><div style="font-size:12px;opacity:.8;margin-bottom:8px">${why}</div><div id="bl-tg" style="font-size:12px;margin-bottom:8px"></div>${btn('bl-ok', 'Понятно', true)}`;
      box.style.borderColor = '#ffb86b';
      box.querySelector('#bl-ok').onclick = () => { render(); };
      try { GM_notification({ title: 'Сторож серии', text: 'Слежение остановлено: ' + why, timeout: 0 }); } catch (e) {}
      tg('⚠️ MkvDrama: слежение остановлено — ' + why + '\n' + location.href);
      sound();
    };
    if (isChallenge()) { stopWith('сайт просит проверку «Вы человек?». Пройди её и нажми «Следить» снова.'); return; }
    if (cur && isHit(cur)) { fire(cur); return; }
    const base_s = ivlMin() * 60, deadline = Date.now() + base_s * (0.8 + Math.random() * 0.4) * 1000;
    const mins = Math.floor((Date.now() - st.since) / 60000);
    let seen = cur;
    const draw = left => {
      box.innerHTML = `<div style="margin-bottom:8px">👀 Слежу за новой серией
        <div style="font-size:11px;opacity:.55;margin-top:4px">сейчас на странице</div>
        <div style="font-size:18px;font-weight:700">${seen ? ser(seen) : '—'}</div>
        <div style="font-size:11px;opacity:.55">следим ${mins} мин · обновление через ${fmt(left)}</div></div>${btn('bl-stop', 'Остановить')}`;
      box.querySelector('#bl-stop').onclick = () => { GM_deleteValue(KEY); location.reload(); };
    };
    draw((deadline - Date.now()) / 1000);
    const timer = setInterval(() => {
      const c = maxEp(episodes()); seen = c;
      if (isChallenge()) { clearInterval(timer); stopWith('сайт просит проверку «Вы человек?». Пройди её и нажми «Следить» снова.'); return; }
      if (!c && st.base && Date.now() - T0 > 25000) { clearInterval(timer); stopWith('страница не загрузилась или серии на ней не найдены (возможно, ошибка или защита сайта).'); return; }
      if (c && isHit(c)) { clearInterval(timer); fire(c); return; }
      const left = (deadline - Date.now()) / 1000;
      if (left <= 0) { clearInterval(timer); location.reload(); } else draw(left);
    }, 1000);
  }
  const T0 = Date.now();
  render();
})();
