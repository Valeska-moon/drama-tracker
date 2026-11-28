// Раз в неделю кладёт копию shows.json, notes.json, state.json в backup/ГГГГ-Wнедели; хранит последние 8 недель.
const fs = require('fs'), path = require('path');
const d = new Date(), t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())), dow = t.getUTCDay() || 7;
t.setUTCDate(t.getUTCDate() + 4 - dow);
const wk = Math.ceil(((t - new Date(Date.UTC(t.getUTCFullYear(), 0, 1))) / 864e5 + 1) / 7);
const name = `${t.getUTCFullYear()}-W${String(wk).padStart(2, '0')}`, dir = path.join(__dirname, 'backup', name);
if (fs.existsSync(dir)) { console.log('Копия за эту неделю уже есть:', name); process.exit(0); }
fs.mkdirSync(dir, { recursive: true });
for (const f of ['shows.json', 'notes.json', 'state.json']) if (fs.existsSync(path.join(__dirname, f))) fs.copyFileSync(path.join(__dirname, f), path.join(dir, f));
console.log('Сделана копия:', name);
const all = fs.readdirSync(path.join(__dirname, 'backup')).filter(x => /^\d{4}-W\d{2}$/.test(x)).sort();
for (const old of all.slice(0, Math.max(0, all.length - 8))) fs.rmSync(path.join(__dirname, 'backup', old), { recursive: true, force: true });
