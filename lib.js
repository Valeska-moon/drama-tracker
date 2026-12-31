// Общая логика: расписание серий и генерация календаря (.ics).
// Используется и страницей (index.html), и сборкой на GitHub (build.js).
(function (root) {
  const TZ_OFFSET_H = 3; // Europe/Minsk = UTC+3, без перехода на летнее время
  const REMIND_MINUTES = 60; // напоминание за 1 час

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

  // Публичные варианты только для строки названий. Оригиналы остаются в поиске.
  function displayTitles(values, searchOnly = []) {
    const key = t => t.trim().normalize('NFC').replace(/\s+/g,' ').toLowerCase();
    const seen = new Set(searchOnly.map(key));
    return values.filter(t => {
      if (typeof t !== 'string' || !t.trim() || !/[\p{L}\d]/u.test(t)) return false;
      if ([...t].some(c => /\p{L}/u.test(c) && !/[\p{Script=Latin}А-Яа-яЁё]/u.test(c))) return false;
      const k = key(t); if (seen.has(k)) return false;
      seen.add(k); return true;
    });
  }

  // Подписи ВК: изменяем только номер в первой строке, не описание.
  const vkTitle = /^([^\r\n]*?)(\d+|\{\{n\}\})(?:[ \t]*\/[ \t]*(\d+))?([ \t]+серия[ \t]*\|[ \t]*Русские субтитры)/i;
  const vkSpecialTitle = /^[^\r\n]+[ \t]+[—–-][ \t]+спецвыпуск[ \t]*\|[ \t]*Русские субтитры/i;
  const isVkSpecialCaption = body => vkSpecialTitle.test(String(body || ''));
  const isVkCaption = (body) => vkTitle.test(String(body || '')) || isVkSpecialCaption(body);
  const positiveTotal = n => Number.isSafeInteger(Number(n)) && +n > 0 ? Number(n) : 0;
  function formatVkCaption(body, total, episode) {
    return String(body || '').replace(vkTitle, (_, title, current, previousTotal, suffix) => {
      const count = positiveTotal(total) || positiveTotal(previousTotal);
      return title + (episode ?? current) + (count ? '/' + count : '') + suffix;
    });
  }
  const vkCaptionKey = (title) => String(title || '').normalize('NFKC').toLowerCase().replace(/[^a-zа-яё0-9]+/g, '');
  function showForVkCaption(note, shows) {
    const linked = note.showId && shows.find(s => s.id === note.showId);
    if (linked) return linked;
    for (const title of [note.title, vkTitle.exec(note.body || '')?.[1]]) {
      const key = vkCaptionKey(title);
      if (!key) continue;
      const matches = shows.filter(s => [s.title, s.ruTitle].some(t => vkCaptionKey(t) === key));
      if (matches.length === 1) return matches[0];
    }
    return undefined;
  }

  // Спецвыпуски — отдельно от общего числа. Стабильный числовой ключ
  // нужен только для старых отметок, имён локальных файлов и UID календаря.
  const specialKeys = show => Object.keys(show?.specialEpisodes || {}).map(Number)
    .filter(n => Number.isSafeInteger(n) && n > 0).sort((a,b)=>a-b);
  const isSpecialEpisode = (show,n) => specialKeys(show).includes(Number(n));
  const episodeLabel = (show,n) => isSpecialEpisode(show,n) ? 'спецвыпуск' : 'серия ' + n;
  const specialDone = (show,n) => [...(show.translated || []), ...(show.noTr || [])].some(v=>+v===+n);
  function appendSpecials(show, eps) {
    for (const n of specialKeys(show)) {
      const original = readEpisodeStamp(show.specialEpisodes[n]);
      if (original) eps.push({ n, ...original, ...(readEpisodeStamp(show.overrides?.[n]) || {}), special: true });
    }
    return eps;
  }
  // Возвращает [{n, date:'YYYY-MM-DD'}] для одного сериала.
  function generateEpisodes(show) {
    const total = parseInt(show.totalEpisodes, 10) || 0;
    const eps = [];
    if (hasEpisodeDates(show)) {
      // Для анонса без общего числа берём только опубликованные номера, не достраиваем график.
      const numbers = Object.keys(show.episodeDates).map(Number)
        .filter(n => Number.isSafeInteger(n) && n > 0 && (!total || n <= total) && !isSpecialEpisode(show,n)).sort((a,b) => a-b);
      for (const n of numbers) {
        const original = readEpisodeStamp(show.episodeDates[n]);
        if (!original) continue; // ещё не назначенная серия в календарь не попадает
        eps.push({ n, ...original, ...(readEpisodeStamp(show.overrides?.[n]) || {}) });
      }
      return appendSpecials(show,eps);
    }
    if (total < 1 || !show.startDate) return appendSpecials(show,eps);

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
    return appendSpecials(show,eps.filter(e=>!isSpecialEpisode(show,e.n)));
  }

  function episodeReleaseMs(show, episode) {
    // Если известен только день, считаем серию прошедшей по окончании дня в Минске.
    // Это только граница сортировки, не время релиза или напоминания.
    if (!episode.time && show.time === '') return parseDate(episode.date).getTime() + (24 - TZ_OFFSET_H) * 3600000;
    const [hours, minutes] = (episode.time || show.time || '20:00').split(':').map(Number);
    return parseDate(episode.date).getTime() + ((hours - TZ_OFFSET_H) * 60 + minutes) * 60000;
  }

  // Минская календарная неделя, а не скользящие семь дней.
  // «Не переводить» исключает серию из плана, но не удаляет её из общего календаря.
  function translationStats(shows, nowMs = Date.now()) {
    const todayDate = new Date(nowMs + TZ_OFFSET_H * 3600e3);
    const today = fmtDate(todayDate);
    const weekStart = fmtDate(addDays(parseDate(today), -((todayDate.getUTCDay() + 6) % 7)));
    const weekEnd = fmtDate(addDays(parseDate(weekStart), 6));
    const last30Start = fmtDate(addDays(parseDate(today), -29));
    let total = 0, last30 = 0, completed = 0, weekCount = 0;
    for (const show of shows) {
      const count = positiveTotal(show.totalEpisodes);
      const published = new Set(generateEpisodes(show).map(e => e.n));
      const validN = n => Number.isSafeInteger(n) && n >= 1 && (isSpecialEpisode(show,n) || (count ? n <= count : published.has(n)));
      const translated = new Set((show.translated || []).map(Number).filter(validN));
      const excluded = new Set((show.noTr || []).map(Number).filter(validN));
      total += translated.size;
      for (const n of translated) {
        const d = show.tlog?.[n];
        if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= last30Start && d <= today) last30++;
      }
      const intended = count - [...excluded].filter(n=>n<=count&&!isSpecialEpisode(show,n)).length;
      let done = 0;
      for (const n of translated) if (n<=count && !isSpecialEpisode(show,n) && !excluded.has(n)) done++;
      if (count && intended > 0 && done === intended) completed++;
      for (const e of generateEpisodes(show)) {
        if (!excluded.has(e.n) && e.date >= weekStart && e.date <= weekEnd) weekCount++;
      }
    }
    return { total, last30, completed, weekCount, weekStart, weekEnd };
  }

  // --- .ics ---
  const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

  function utcStamp(dateStr, timeStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const [hh, mm] = (timeStr || '20:00').split(':').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d, hh - TZ_OFFSET_H, mm));
    return (
      t.getUTCFullYear() + pad(t.getUTCMonth() + 1) + pad(t.getUTCDate()) +
      'T' + pad(t.getUTCHours()) + pad(t.getUTCMinutes()) + '00Z'
    );
  }

  // Складывание длинных строк (по байтам, как требует стандарт)
  function fold(line) {
    const enc = new TextEncoder();
    if (enc.encode(line).length <= 74) return line;
    let out = '', cur = '', bytes = 0, limit = 74;
    for (const ch of line) {
      const b = enc.encode(ch).length;
      if (bytes + b > limit) { out += cur + '\r\n '; cur = ''; bytes = 0; limit = 73; }
      cur += ch; bytes += b;
    }
    return out + cur;
  }

  function buildICS(shows, nowStamp) {
    const stamp = nowStamp || utcStamp(fmtDate(new Date()), '12:00');
    const L = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//drama-tracker//RU',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:Lumera Subs',
      'X-WR-TIMEZONE:Europe/Minsk',
      'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
      'X-PUBLISHED-TTL:PT1H',
    ];
    for (const show of shows) {
      for (const e of generateEpisodes(show)) {
        const title = show.ruMain && show.ruTitle ? show.ruTitle : show.title;
        const numbered = e.special ? 'спецвыпуск' : 'серия ' + e.n + (positiveTotal(show.totalEpisodes) ? '/' + show.totalEpisodes : '');
        if (!e.time && show.time === '') {
          const label = !e.special && e.n === 1 ? 'премьера, серия 1' : numbered;
          L.push('BEGIN:VEVENT', `UID:${show.id}-ep${e.n}@drama-tracker`, `DTSTAMP:${stamp}`,
            'DTSTART;VALUE=DATE:' + e.date.replace(/-/g,''),
            'DTEND;VALUE=DATE:' + fmtDate(addDays(parseDate(e.date),1)).replace(/-/g,''),
            'SUMMARY:' + esc(title + ' — ' + label + ' (время уточняется)'),
            'TRANSP:TRANSPARENT', 'END:VEVENT');
          continue;
        }
        const time = e.time || show.time || '20:00';
        const start = utcStamp(e.date, time);
        const [y, m, d] = e.date.split('-').map(Number);
        const [hh, mm] = time.split(':').map(Number);
        const endDate = new Date(Date.UTC(y, m - 1, d, hh - TZ_OFFSET_H + 1, mm));
        const end =
          endDate.getUTCFullYear() + pad(endDate.getUTCMonth() + 1) + pad(endDate.getUTCDate()) +
          'T' + pad(endDate.getUTCHours()) + pad(endDate.getUTCMinutes()) + '00Z';
        const desc = [show.mdlUrl && 'MyDramaList: ' + show.mdlUrl, show.asiantvUrl && 'MyAsianTV: ' + show.asiantvUrl]
          .filter(Boolean).join('\n');
        L.push(
          'BEGIN:VEVENT',
          // Постоянный UID: при обновлении серия заменяется, а не дублируется
          `UID:${show.id}-ep${e.n}@drama-tracker`,
          `DTSTAMP:${stamp}`,
          `DTSTART:${start}`,
          `DTEND:${end}`,
          `SUMMARY:${esc(`${title} — ${numbered}`)}`,
          ...(desc ? [`DESCRIPTION:${esc(desc)}`] : []),
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          `DESCRIPTION:${esc(`Через час: ${show.ruMain && show.ruTitle ? show.ruTitle : show.title}, ${episodeLabel(show,e.n)}`)}`,
          `TRIGGER:-PT${REMIND_MINUTES}M`,
          'END:VALARM',
          'END:VEVENT'
        );
      }
    }
    L.push('END:VCALENDAR');
    return L.map(fold).join('\r\n') + '\r\n';
  }

  // Сервер, локальная версия и исходная версия локальных правок.
  // Старые черновики без исходной версии объединяем без предположений об удалении.
  function mergeShowSnapshots(remote, local, base) {
    if (!Array.isArray(remote)) return { shows: local || [], conflicts: [] };
    if (!Array.isArray(local)) return { shows: remote, conflicts: [] };
    const byId = list => new Map(list.map(s => [s.id, s]));
    const rm = byId(remote), lm = byId(local), bm = byId(Array.isArray(base) ? base : []);
    const ids = [...new Set([...rm.keys(), ...lm.keys()])], conflicts = [];
    const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
    const equal = (a,b) => {
      if (a === b) return true;
      if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v,i) => equal(v,b[i]));
      if (object(a) && object(b)) {
        const keys = Object.keys(a);
        return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && equal(a[k],b[k]));
      }
      return false;
    };
    function merge(b,l,r,id,key) {
      if (equal(l,b)) return r;
      if (equal(r,b) || equal(l,r)) return l;
      if (['translated','noTr'].includes(key) && [b,l,r].every(Array.isArray)) {
        // Отметки разных серий не являются конфликтом. Удалённая отметка остаётся снятой.
        const prev = new Set(b.map(Number)), next = new Set(l.map(Number)), result = new Set(r.map(Number));
        prev.forEach(n => { if (!next.has(n)) result.delete(n); });
        next.forEach(n => { if (!prev.has(n)) result.add(n); });
        return [...result].sort((a,b) => a-b);
      }
      if ([b,l,r].every(object)) {
        const out = {};
        for (const k of new Set([...Object.keys(r),...Object.keys(l),...Object.keys(b)])) {
          const value = merge(b[k],l[k],r[k],id,k);
          if (value !== undefined) out[k] = value;
        }
        return out;
      }
      conflicts.push(id);
      // Локальный вариант отображаем, но перед записью конфликт надо подтвердить.
      return l;
    }
    const result = [];
    for (const id of ids) {
      const l = lm.get(id), r = rm.get(id);
      // Без базовой версии нельзя считать отсутствующий id удалённым.
      const show = Array.isArray(base) ? merge(bm.get(id),l,r,id,'') : (l && r ? { ...r, ...l } : l || r);
      // Старый lastSave/черновик до разделения спецвыпуска может ещё считать его
      // обычной серией. Не возвращаем старый знаменатель при такой миграции.
      const keys=specialKeys(r);
      if(show && r && l && !Array.isArray(base) && keys.length && !specialKeys(l).length &&
         +l.totalEpisodes===+r.totalEpisodes+keys.length && keys.every(n=>n>+r.totalEpisodes&&n<=+l.totalEpisodes)) {
        show.totalEpisodes=r.totalEpisodes;
        if(hasEpisodeDates(show)){
          show.episodeDates={...show.episodeDates};
          keys.forEach(n=>delete show.episodeDates[n]);
        }
      }
      if (show) result.push(show);
    }
    return { shows: result, conflicts: [...new Set(conflicts)] };
  }

  // При чтении запаздывающего Pages не считаем пропущенную запись удалённой с сервера.
  // Если есть база локального снимка, известные намеренные локальные удаления учитываем.
  function mergeCachedShows(remote, snapshot) {
    if (!Array.isArray(snapshot?.shows)) return remote || [];
    const result = mergeShowSnapshots(remote, snapshot.shows).shows;
    if (!Array.isArray(snapshot.base)) return result;
    const kept = new Set(snapshot.shows.map(s=>s.id));
    const removed = new Set(snapshot.base.map(s=>s.id).filter(id=>!kept.has(id)));
    return result.filter(s=>!removed.has(s.id));
  }

  const api = { displayTitles, specialKeys, isSpecialEpisode, episodeLabel, specialDone, isVkSpecialCaption, mergeCachedShows, mergeShowSnapshots, generateEpisodes, episodeReleaseMs, buildICS, translationStats, fmtDate, parseDate, hasEpisodeDates, readEpisodeStamp, isVkCaption, formatVkCaption, showForVkCaption };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DramaLib = api;
})(typeof self !== 'undefined' ? self : this);
