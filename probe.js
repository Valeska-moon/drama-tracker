// Диагностика: что реально отличает страницу вышедшей серии от анонса. Только печатает в журнал.
const fs = require('fs');
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; drama-tracker)' };
const st = JSON.parse(fs.readFileSync('state.json', 'utf8')), sh = JSON.parse(fs.readFileSync('shows.json', 'utf8')).shows;
const get = async (u) => { const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(20000) }); return [r.status, await r.text()]; };
const snip = (html, re, w = 70) => [...html.matchAll(re)].slice(0, 4).map(m => html.slice(Math.max(0, m.index - w), m.index + m[0].length + w).replace(/\s+/g, ' '));
function report(label, html) {
  console.log(`--- ${label}: ${html.length} байт; title=${(html.match(/<title>([^<]*)/) || [])[1]}`);
  console.log('  iframe:', (html.match(/<iframe/gi) || []).length, 'video:', (html.match(/<video/gi) || []).length, 'm3u8:', (html.match(/m3u8/gi) || []).length, 'source:', (html.match(/<source/gi) || []).length, 'player:', (html.match(/player/gi) || []).length);
  for (const re of [/is released/i, /coming|not available|not yet|soon|upcoming/i, /subtitle|subbed/i, /server|source[s]?\b/i, /og:description[^>]*/i, /datePublished|uploadDate|release/i]) { const s = snip(html, re); if (s.length) console.log('  ' + re + ' =>', JSON.stringify(s.slice(0, 2))); }
}
(async () => {
  for (const id of Object.keys(st.links || {})) {
    const s = sh.find(x => x.id === id); const link = st.links[id]; if (!s || !link) continue;
    const e = st.eps[id] || { sub: {}, next: {} };
    const subs = Object.keys(e.sub || {}), nexts = Object.keys(e.next || {});
    console.log(`\n=== ${s.title}: SUB ${subs.join(',')} NEXT ${nexts.join(',')} ${link}`);
    let page; try { page = await get(link); } catch (x) { console.log('страница не открылась', x.message); continue; }
    const sl = s.title.toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9]/g, ''); const eps = [];
    for (const m of page[1].matchAll(/<a\b[^>]*?href=["']([^"']*\/ep\/([^"'\/?#]+)[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) { const nm = m[2].match(/^(.*?)-episode-\d+/); if (!nm || nm[1].replace(/-(?:19|20)\d{2}(?:-[a-z]{1,2})?$/, '').replace(/[^a-z0-9]/g, '') !== sl) continue; const t = m[3].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); if (/Episode\s+\d+/i.test(t)) eps.push([t, m[1]]); }
    console.log('  список:', eps.slice(0, 5).map(x => x[0] + ' -> ' + x[1]).join(' || '));
    const pick = []; const last = eps.find(x => /^SUB/i.test(x[0])); const first = eps[0]; const nx = eps.filter(x => /^NEXT/i.test(x[0])).slice(0, 2);
    if (last) pick.push(['последняя SUB', last[1]]); nx.forEach(n => pick.push(['NEXT', n[1]]));
    for (const [lab, href] of pick) { const u = new URL(href, 'https://ww19.myasiantv.es/').href; try { const [c, h] = await get(u); console.log(`  ${lab} ${u} → ${c}`); report(lab, h); } catch (x) { console.log('  не открылась', u, x.message); } }
  }
})();
