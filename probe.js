// Диагностика: чем страница вышедшей серии отличается от анонса. Только печатает в журнал.
const UA = { 'user-agent': 'Mozilla/5.0 (compatible; drama-tracker)' };
const get = async (u) => (await fetch(u, { headers: UA, signal: AbortSignal.timeout(20000) })).text();
const lines = (h) => new Set(h.split(/<(?=[a-z\/!])/i).map(x => x.replace(/\s+/g, ' ').trim().slice(0, 200)).filter(Boolean));
(async () => {
  const B = 'https://ww19.myasiantv.es/ep/';
  const sub = lines(await get(B + 'the-scent-of-karma-2026-episode-3-english-subbed/'));
  const sub2 = lines(await get(B + 'double-shuffle-2026-episode-2-english-subbed/'));
  const nx = lines(await get(B + 'the-scent-of-karma-2026-episode-4-english-subbed/'));
  const nx2 = lines(await get(B + 'the-grim-lover-2026-episode-1-english-subbed/'));
  const onlySub = [...sub].filter(x => sub2.has(x) || true).filter(x => !nx.has(x) && !nx2.has(x));
  const onlyNx = [...nx].filter(x => !sub.has(x) && !sub2.has(x));
  console.log('ТОЛЬКО на вышедшей (' + onlySub.length + '):'); onlySub.slice(0, 60).forEach(x => console.log('  S ' + x));
  console.log('ТОЛЬКО на анонсе (' + onlyNx.length + '):'); onlyNx.slice(0, 40).forEach(x => console.log('  N ' + x));
})();
