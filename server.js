// ビューHQ ローカル版サーバー
// 追加のインストールは不要（Node.js 18 以上だけで動きます）
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const IMPORT_DIR = path.join(ROOT, 'import');
const DATA_FILE = path.join(DATA_DIR, 'town.json');
const CONFIG_FILE = path.join(ROOT, 'config.json');
const KEEP_BACKUPS = 60;

const config = Object.assign({ mode: 'this-mac', port: 8080 }, readJson(CONFIG_FILE) || {});
const MODES = { 'this-mac': 'このMacだけ', office: '社内限定（社内のネットワークから）', anywhere: 'どこからでも（Cloudflare Tunnel経由）' };
if (!MODES[config.mode]) config.mode = 'this-mac';
config.host = config.mode === 'office' ? '0.0.0.0' : '127.0.0.1';
const os = require('os');
function isPrivate(ip) { ip = String(ip || '').replace(/^::ffff:/, ''); return ip === '::1' || /^127\./.test(ip) || /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || /^169\.254\./.test(ip) || /^f[cd][0-9a-f]{2}:/i.test(ip) || /^fe80:/i.test(ip); }
function lanUrls() { const out = []; for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push('http://' + a.address + ':' + config.port); out.push('http://' + os.hostname().replace(/\.local$/, '') + '.local:' + config.port); return out; }
function clientIp(req) { return (config.mode === 'anywhere' && req.headers['cf-connecting-ip']) || req.socket.remoteAddress || ''; }

// ---------- 権限 ----------
const PERMS = {
  tasks_all: '他の人のタスクを作る・編集する',
  expense_add: '経費・SaaSを登録する',
  review_write: '振り返りを書く',
  kgi_edit: 'KGI・施策を編集する',
  company_view: '会社の数字（資金・固定費・売上）を見る',
  company_edit: '会社の数字を編集する',
  cash_plan: '資金繰りの予定を編集する（銀行）',
  payroll: '給与を見る・編集する',
  members_manage: '社員を追加する・クビにする',
  teams_create: '部署・チームプロジェクトを作る（責任者）',
  campaign_start: 'キャンペーンを始める',
  sales_edit: '商談・顧客を編集する（営業）',
  contracts_manage: '契約と期限を管理する',
  hiring: '採用（候補者を見る・編集する）',
  hr: '人事（全員の1on1・評価を見る・書く）',
  message_post: '「社長・副社長から」を書く',
  column_write: '社内コラムを書く',
  industry_curate: '業界ニュースを選ぶ・RSSを登録する',
  accounts_manage: 'アカウントとポジションを管理する'
};
const ALL = Object.fromEntries(Object.keys(PERMS).map(k => [k, true]));
const DEFAULT_POSITIONS = {
  owner: { name: '持ち主（代表）', order: 1, system: true, perms: { ...ALL } },
  vice: { name: '副社長', order: 1.5, perms: { tasks_all: true, expense_add: true, review_write: true, kgi_edit: true, company_view: true, company_edit: true, cash_plan: true, members_manage: true, teams_create: true, campaign_start: true, message_post: true, column_write: true, industry_curate: true, sales_edit: true, contracts_manage: true, hiring: true, hr: true } },
  manager: { name: 'マネージャー', order: 2, perms: { tasks_all: true, expense_add: true, review_write: true, kgi_edit: true, company_view: true, teams_create: true, campaign_start: true, column_write: true, industry_curate: true, sales_edit: true } },
  member: { name: 'メンバー', order: 3, perms: { tasks_all: true, expense_add: true, review_write: true, company_view: true, column_write: true } },
  contractor: { name: '業務委託・インターン', order: 4, perms: { expense_add: true } },
  parttime: { name: 'アルバイト', order: 5, perms: { expense_add: true } }
};
const MONEY_FIELDS = ['cash', 'burn', 'revenue', 'cashDate'];
const SELF_MEMBER_FIELDS = ['goal', 'kpis', 'color', 'hair', 'hstyle', 'outfit', 'skin', 'acc', 'wantJobs'];

// ---------- データ ----------
function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }
fs.mkdirSync(BACKUP_DIR, { recursive: true });
for (const d of [DATA_DIR, BACKUP_DIR]) try { fs.chmodSync(d, 0o700); } catch (e) {}
try { if (fs.existsSync(DATA_FILE)) fs.chmodSync(DATA_FILE, 0o600); } catch (e) {}
let DB = readJson(DATA_FILE) || { version: 1, setup: null, docs: {}, accounts: {}, positions: {}, rev: 0 };
DB.sessions = DB.sessions || {};
DB.files = DB.files || {};
DB.invites = DB.invites || {};
const INV_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const invHash = c => crypto.createHash('sha256').update(String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');
function findInvite(code) { const h = invHash(code), v = DB.invites[h]; if (!v) return null; if (v.exp < Date.now()) { delete DB.invites[h]; save(); return null; } return { h, ...v }; }
DB.migrations = DB.migrations || [];
if (DB.setup && !DB.migrations.includes('v2-teams')) { const m = DB.positions.manager; if (m) { m.perms = Object.assign({}, m.perms, { teams_create: true, campaign_start: true }); } DB.migrations.push('v2-teams'); }
if (DB.setup && !DB.migrations.includes('v3-news')) {
  if (!DB.positions.vice) DB.positions.vice = JSON.parse(JSON.stringify(DEFAULT_POSITIONS.vice));
  const add = (id, o) => { const q = DB.positions[id]; if (q) q.perms = Object.assign({}, q.perms, o); };
  add('manager', { column_write: true, industry_curate: true }); add('member', { column_write: true });
  DB.migrations.push('v3-news');
}
if (DB.setup && !DB.migrations.includes('v4-cash')) { const q = DB.positions.vice; if (q) q.perms = Object.assign({}, q.perms, { cash_plan: true }); DB.migrations.push('v4-cash'); }
if (DB.setup && !DB.migrations.includes('v5-biz')) {
  const add = (id, o) => { const q = DB.positions[id]; if (q) q.perms = Object.assign({}, q.perms, o); };
  add('vice', { sales_edit: true, contracts_manage: true, hiring: true, hr: true }); add('manager', { sales_edit: true });
  DB.migrations.push('v5-biz');
}
function leaderOf(memberId) { return Object.entries(DB.docs).filter(([k, d]) => k.startsWith('departments/') && d && Array.isArray(d.memberIds) && d.memberIds.includes(memberId)).map(([, d]) => d.leader).filter(Boolean); }
const MONEY_DEAL = ['amount', 'monthly', 'oneTime'];
const hashTok = t => crypto.createHash('sha256').update(String(t || '')).digest('hex');
if (!DB.migrations.includes('v6-hashsess')) { DB.sessions = {}; DB.migrations.push('v6-hashsess'); }
const SESSIONS = { get: t => DB.sessions[hashTok(t)], set: (t, v) => { DB.sessions[hashTok(t)] = v; save(); }, delete: t => { delete DB.sessions[hashTok(t)]; save(); }, drop: k => { delete DB.sessions[k]; save(); }, *[Symbol.iterator]() { yield* Object.entries(DB.sessions); } };
for (const [t, s] of Object.entries(DB.sessions)) if (s.exp < Date.now()) delete DB.sessions[t];
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(DB), { mode: 0o600 });
    fs.renameSync(tmp, DATA_FILE);
  }, 150);
}
function backup() {
  if (!fs.existsSync(DATA_FILE)) return;
  const d = new Date(), name = 'town-' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + '.json';
  fs.copyFileSync(DATA_FILE, path.join(BACKUP_DIR, name)); try { fs.chmodSync(path.join(BACKUP_DIR, name), 0o600); } catch (e) {}
  const files = fs.readdirSync(BACKUP_DIR).filter(f => /^town-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - KEEP_BACKUPS))) fs.unlinkSync(path.join(BACKUP_DIR, f));
  // 30分ごとの控え：直近24時間ぶん（48個）を残す
  const hh = 'town-hh-' + name.slice(5, 15) + '-' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + '.json';
  fs.copyFileSync(DATA_FILE, path.join(BACKUP_DIR, hh)); try { fs.chmodSync(path.join(BACKUP_DIR, hh), 0o600); } catch (e) {}
  const hhs = fs.readdirSync(BACKUP_DIR).filter(f => /^town-hh-\d{4}-\d{2}-\d{2}-\d{4}\.json$/.test(f)).sort();
  for (const f of hhs.slice(0, Math.max(0, hhs.length - 48))) fs.unlinkSync(path.join(BACKUP_DIR, f));
  // 毎月1つはずっと残す
  const mon = 'town-month-' + name.slice(5, 12) + '.json';
  if (!fs.existsSync(path.join(BACKUP_DIR, mon))) { fs.copyFileSync(DATA_FILE, path.join(BACKUP_DIR, mon)); try { fs.chmodSync(path.join(BACKUP_DIR, mon), 0o600); } catch (e) {} }
  // もう一か所（外付けディスクなど）にもコピー：config.json の extraBackupDir
  if (config.extraBackupDir) { try { fs.mkdirSync(config.extraBackupDir, { recursive: true }); fs.copyFileSync(DATA_FILE, path.join(config.extraBackupDir, name)); fs.chmodSync(path.join(config.extraBackupDir, name), 0o600); } catch (e) { console.log('  もう一か所へのバックアップに失敗しました：' + e.message); } }
  DB.lastBackupAt = Date.now();
}
// ---------- 数字の記録（毎日の写真） ----------
function ymdLocal(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function takeSnapshot() {
  if (!DB.setup) return;
  const c = DB.docs['company/main'] || {}, all = Object.entries(DB.docs);
  const of = pre => all.filter(([k]) => k.startsWith(pre + '/')).map(([, v]) => v);
  const cust = of('customers').filter(x => !x.churned), mem = of('members').filter(x => !x.left);
  const num = v => Number(v) || 0, burn = num(c.burn), cash = c.cash === '' || c.cash == null ? null : num(c.cash);
  const snap = { date: ymdLocal(new Date()), source: 'auto', at: Date.now(), cash, burn, revenue: num(c.revenue), mrr: cust.reduce((a, x) => a + num(x.monthly), 0), customers: cust.length, members: mem.length, runway: cash != null && burn > 0 ? Math.round(cash / burn * 10) / 10 : null, round: c.round || '', kgis: of('kgis').map(k => ({ name: k.name, current: num(k.current), unit: k.unit || '' })) };
  const pct = list => { const ks = (list || []).filter(k => k && k.name && num(k.target) > 0); return ks.length ? Math.round(ks.reduce((a, k) => a + Math.min(1, num(k.current) / num(k.target)), 0) / ks.length * 1000) / 10 : null; };
  const withId = pre => all.filter(([k]) => k.startsWith(pre + '/')).map(([k, v]) => ({ id: k.split('/')[1], ...v }));
  snap.kpi = {
    depts: withId('departments').map(d => ({ id: d.id, name: d.name, pct: pct(d.kpis) })).filter(x => x.pct != null),
    facs: withId('facilities').map(f => ({ id: f.id, name: f.name, pct: pct(f.kpis) })).filter(x => x.pct != null),
    projects: withId('projects').map(p => ({ id: p.id, name: p.name, pct: pct(p.kpis) })).filter(x => x.pct != null),
    kgis: withId('kgis').map(k => { const t = num((k.targets || {})[c.nextRound]) || Math.max(0, ...Object.values(k.targets || {}).map(num)); return { id: k.id, name: k.name, pct: t > 0 ? Math.round(Math.min(1, num(k.current) / t) * 1000) / 10 : null }; }).filter(x => x.pct != null),
    people: withId('members').filter(m => !m.left).map(m => ({ id: m.id, name: m.name, pct: pct(m.kpis) })).filter(x => x.pct != null)
  };
  const key = 'snapshots/' + snap.date, before = DB.docs[key];
  if (before && before.source === 'manual') return;
  DB.docs[key] = snap; save();
}
setTimeout(takeSnapshot, 3000);
setInterval(takeSnapshot, 60 * 60 * 1000);
backup();
setInterval(backup, 30 * 60 * 1000);

const newId = () => crypto.randomBytes(10).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20) || String(Date.now());
function hashPw(pw, salt) { return crypto.scryptSync(String(pw), salt, 64).toString('hex'); }
function makeAccount({ name, loginId, password, positionId, memberId, mustChangePw }) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { name, loginId, salt, hash: hashPw(password, salt), positionId, memberId: memberId || '', active: true, mustChangePw: !!mustChangePw, createdAt: Date.now() };
}
function permsOf(acc) {
  const p = acc && DB.positions[acc.positionId];
  if (!p) return {};
  return acc.positionId === 'owner' ? { ...ALL } : { ...p.perms };
}

// ---------- 変更の通知（SSE） ----------
const CLIENTS = new Set();
function bump() { DB.rev = (DB.rev || 0) + 1; save(); for (const res of CLIENTS) { try { res.write('event: change\ndata: ' + DB.rev + '\n\n'); } catch (e) {} } }

// ---------- 読み取り・書き込みの権限 ----------
function readable(acc, docPath, data) {
  const perms = permsOf(acc), coll = docPath.split('/')[0];
  if (coll === 'payroll') return perms.payroll ? data : null;
  if (coll === 'msgreads') return (perms.message_post || (acc.memberId && docPath.endsWith('__' + acc.memberId))) ? data : null;
  if (coll === 'rsscand') return perms.industry_curate ? data : null;
  if (coll === 'cashplan' || coll === 'snapshots') return perms.company_view ? data : null;
  const me = acc.memberId;
  if (coll === 'deals' || coll === 'customers') { if (perms.company_view || perms.sales_edit) return data; const d = { ...data }; MONEY_DEAL.forEach(k => delete d[k]); return d; }
  if (coll === 'scrolls') return (perms.contracts_manage || perms.company_view || (me && data.owner === me)) ? data : null;
  if (coll === 'meetings') { if (data.visibility !== 'members' || perms.accounts_manage) return data; return (me && (data.createdBy === me || (data.memberIds || []).includes(me))) ? data : null; }
  if (coll === 'candidates') { if (perms.hiring || (me && (data.interviewers || []).includes(me))) return data; return { stage: data.stage, opening: data.opening, hidden: true }; }
  if (coll === 'oneonones' || coll === 'evals') return (perms.hr || (me && (data.member === me || leaderOf(data.member).includes(me)))) ? data : null;
  if (docPath === 'company/main' && !perms.company_view) { const d = { ...data }; MONEY_FIELDS.forEach(k => delete d[k]); return d; }
  return data;
}
function writable(acc, op, docPath, before, after) {
  const perms = permsOf(acc), [coll, id] = docPath.split('/');
  switch (coll) {
    case 'news': if (perms.accounts_manage) return true; return op === 'set' && !before && !!after && Object.keys(after).every(k => k === 'text' || k === 'at') && String(after.text || '').length <= 300;
    case 'missions': return op !== 'delete';
    case 'campaigns': return !!perms.campaign_start;
    case 'bucket': return !!acc.memberId && id === acc.memberId;
    case 'departments': case 'projects': {
      if (perms.teams_create) return true;
      if (op !== 'update' || !before) return false;
      return !!acc.memberId && before.leader === acc.memberId;
    }
    case 'messages': return !!perms.message_post;
    case 'msgreads': case 'likes': return op !== 'delete' ? (!!acc.memberId && id.endsWith('__' + acc.memberId)) : (!!acc.memberId && id.endsWith('__' + acc.memberId));
    case 'columns': {
      if (op === 'delete' && perms.accounts_manage) return true;
      if (!perms.column_write || !acc.memberId) return false;
      if (before && before.author !== acc.memberId) return false;
      const merged = op === 'update' ? { ...before, ...after } : after;
      return op === 'delete' || (!!merged && merged.author === acc.memberId);
    }
    case 'industry': return !!perms.industry_curate;
    case 'cashplan': return !!perms.cash_plan;
    case 'snapshots': return !!perms.company_edit && op !== 'delete' ? (!!after && after.source === 'manual' && /^\d{4}-\d{2}-\d{2}$/.test(id) && id < ymdLocal(new Date())) : (!!perms.company_edit && !!before && before.source === 'manual');
    case 'deals': case 'customers': return !!perms.sales_edit;
    case 'scrolls': {
      if (perms.contracts_manage) return true;
      return op === 'update' && !!before && !!acc.memberId && before.owner === acc.memberId && Object.keys(after || {}).every(k => k === 'doneKeys');
    }
    case 'meetings': {
      const me = acc.memberId; if (!me) return false;
      if (op === 'set' && !before) return !!after && after.createdBy === me;
      if (op === 'delete') return before.createdBy === me || !!perms.accounts_manage;
      return before.createdBy === me || (before.memberIds || []).includes(me) || !!perms.accounts_manage;
    }
    case 'openings': return !!perms.hiring;
    case 'candidates': {
      if (perms.hiring) return true;
      const me = acc.memberId;
      if (op !== 'update' || !before || !me || !(before.interviewers || []).includes(me)) return false;
      const ks = Object.keys(after || {}); if (ks.length !== 1 || ks[0] !== 'feedback') return false;
      const f = after.feedback || {}; return Object.keys(f).length === 1 && Object.keys(f)[0] === me;
    }
    case 'oneonones': case 'evals': {
      const me = acc.memberId, target = (before || after || {}).member;
      if (perms.hr) return true;
      if (!me || !target) return false;
      if (leaderOf(target).includes(me) && target !== me) return true;
      if (target === me && op === 'update' && before) return Object.keys(after || {}).every(k => k === (coll === 'evals' ? 'selfReview' : 'memberNote'));
      return false;
    }
    case 'rss': return !!perms.industry_curate && id === 'config';
    case 'rsscand': return !!perms.industry_curate && op === 'update' && Object.keys(after || {}).every(k => k === 'hidden');
    case 'company': return !!perms.company_edit;
    case 'kgis': case 'facilities': return !!perms.kgi_edit;
    case 'expenses': case 'saas': return !!perms.expense_add;
    case 'reviews': return !!perms.review_write;
    case 'payroll': return !!perms.payroll;
    case 'members': {
      if (perms.members_manage) return true;
      if (op !== 'update' || !before || id !== acc.memberId) return false;
      return Object.keys(after || {}).every(k => SELF_MEMBER_FIELDS.includes(k));
    }
    case 'tasks': {
      if (perms.tasks_all) return true;
      const mine = acc.memberId;
      if (!mine) return false;
      if (before && before.assignee !== mine) return false;
      if (op === 'delete') return true;
      const merged = op === 'update' ? { ...before, ...after } : after;
      return merged && merged.assignee === mine;
    }
    default: return false;
  }
}
// ---------- AI（このMacの中だけで動く：Whisper と Ollama） ----------
const { execFile } = require('child_process');
// 文章の整理も写真の読み取りも qwen2.5vl:7b 1つで行う（メモリ16GBでも1つだけ乗る）。文字起こしは圧縮版のturboを優先。
const WHISPER_FILES = ['ggml-large-v3-turbo-q5_0.bin', 'ggml-large-v3-turbo.bin'].map(f => path.join(ROOT, 'ai', f));
const AI = Object.assign({ ollama: 'http://127.0.0.1:11434', textModel: 'qwen2.5vl:7b', visionModel: 'qwen2.5vl:7b', whisperModel: WHISPER_FILES.find(f => fs.existsSync(f)) || WHISPER_FILES[0], whisperBin: '', ffmpegBin: '' }, config.ai || {});
function which(names) { const dirs = String(process.env.PATH || '').split(':').concat(['/opt/homebrew/bin', '/usr/local/bin']); for (const n of names) for (const d of dirs) { const f = path.join(d, n); try { fs.accessSync(f, fs.constants.X_OK); return f; } catch (e) {} } return ''; }
function run(bin, args, ms) { return new Promise((ok, ng) => execFile(bin, args, { timeout: ms || 120000, maxBuffer: 8 * 1024 * 1024 }, (e, out, err) => e ? ng(new Error(String(err || e.message).slice(0, 300))) : ok(String(out)))); }
async function ollamaModels() { try { const r = await fetch(AI.ollama + '/api/tags', { signal: AbortSignal.timeout(1500) }); const j = await r.json(); return (j.models || []).map(m => m.name); } catch (e) { return null; } }
async function aiStatus() {
  const wb = AI.whisperBin || which(['whisper-cli', 'whisper-cpp', 'whisper']), fb = AI.ffmpegBin || which(['ffmpeg']), ms = await ollamaModels();
  const has = n => !!ms && ms.some(m => m === n || m.split(':')[0] === n.split(':')[0] && (n.indexOf(':') < 0 || m === n));
  return { stt: !!wb && !!fb && fs.existsSync(AI.whisperModel), llm: has(AI.textModel), vision: has(AI.visionModel), ollama: !!ms, whisperBin: wb, ffmpegBin: fb };
}
async function ollamaJson(model, system, user, images) {
  const r = await fetch(AI.ollama + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(180000), body: JSON.stringify({ model, stream: false, format: 'json', options: { temperature: 0.1 }, messages: [{ role: 'system', content: system }, { role: 'user', content: user, images: images || undefined }] }) });
  if (!r.ok) throw new Error('AIが応答しませんでした（' + r.status + '）');
  const j = await r.json(); const txt = (j.message && j.message.content) || '{}';
  try { return JSON.parse(txt); } catch (e) { const m = txt.match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : {}; }
}
const TMP = path.join(DATA_DIR, 'tmp'); fs.mkdirSync(TMP, { recursive: true });
async function transcribe(b64) {
  const st = await aiStatus(); if (!st.stt) throw new Error('文字起こしの準備ができていません');
  const id = crypto.randomBytes(6).toString('hex'), src = path.join(TMP, id + '.in'), wav = path.join(TMP, id + '.wav');
  const abuf = Buffer.from(b64, 'base64'); if (!['webm', 'ogg', 'mp4', 'wav'].includes(sniff(abuf))) throw new Error('音声の形式が正しくありません');
  fs.writeFileSync(src, abuf, TMP_MODE);
  try {
    await run(st.ffmpegBin, ['-y', '-loglevel', 'error', '-i', src, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav], 60000);
    const out = await run(st.whisperBin, ['-m', AI.whisperModel, '-f', wav, '-l', 'ja', '-nt', '-np'], 180000);
    return out.replace(/\[[^\]]*\]/g, '').replace(/\s*\n\s*/g, '\n').trim();
  } finally { for (const f of [src, wav]) try { fs.unlinkSync(f); } catch (e) {} }
}
function docsOf(coll) { return Object.entries(DB.docs).filter(([k]) => k.startsWith(coll + '/')).map(([k, v]) => ({ id: k.split('/')[1], ...v })); }
function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
async function textToTask(text, acc) {
  const members = docsOf('members').filter(m => !m.left), facs = docsOf('facilities'), projs = docsOf('projects');
  const today = new Date(), me = members.find(m => m.id === acc.memberId);
  const sys = 'あなたは会社のタスク管理アシスタントです。ユーザーが話した日本語から、1つのタスクを取り出してJSONだけを返します。キーは title（30文字以内の短い題名）, detail（話した内容をもとに、やることの詳しい説明。話していないことは足さない）, assignee（担当者の名前。候補の中から選ぶ。言っていなければ空文字）, due（期限。YYYY-MM-DD。言っていなければ空文字）, facility（施策の名前。候補から選ぶ。なければ空文字）, project（プロジェクトの名前。候補から選ぶ。なければ空文字）, kind（dev, mkt, sales, fund, hire, ops, other のどれか）です。';
  const usr = '今日：' + ymd(today) + '（' + '日月火水木金土'[today.getDay()] + '曜日）\n話している人：' + (me ? me.name : '') + '\n社員の候補：' + members.map(m => m.name).join('、') + '\n施策の候補：' + facs.map(f => f.name).join('、') + '\nプロジェクトの候補：' + projs.map(p => p.name).join('、') + '\n\n話した内容：\n' + text;
  const o = await ollamaJson(AI.textModel, sys, usr);
  const find = (list, name) => { name = String(name || '').trim(); if (!name) return ''; const x = list.find(y => y.name === name) || list.find(y => y.name && (name.includes(y.name) || y.name.includes(name))); return x ? x.id : ''; };
  const due = /^\d{4}-\d{2}-\d{2}$/.test(o.due || '') ? o.due : '';
  return { title: String(o.title || text.slice(0, 30)).slice(0, 80), detail: String(o.detail || text).slice(0, 3000), assignee: find(members, o.assignee) || (/自分|私|僕|俺/.test(String(o.assignee || '')) ? acc.memberId || '' : ''), due, facility: find(facs, o.facility), project: find(projs, o.project), kind: ['dev', 'mkt', 'sales', 'fund', 'hire', 'ops', 'other'].includes(o.kind) ? o.kind : 'other', heard: text };
}
const ECATS_S = ['広告費', '外注費', '交通費', '会議費・交際費', '家賃・オフィス', '通信費', '消耗品', 'その他'];
async function readReceipt(b64) {
  const sys = 'あなたは経理のアシスタントです。領収書・レシートの写真から読み取り、JSONだけを返します。キーは date（YYYY-MM-DD。読めなければ空文字）, store（お店・支払先の名前）, amount（税込の合計金額。数字のみ）, category（次のどれか：' + ECATS_S.join('、') + '）, memo（何を買ったかを20文字以内で）です。';
  const o = await ollamaJson(AI.visionModel, sys, 'この領収書を読み取ってください。', [b64]);
  const amount = Math.round(Number(String(o.amount || '').replace(/[^\d.]/g, '')) || 0);
  return { date: /^\d{4}-\d{2}-\d{2}$/.test(o.date || '') ? o.date : '', store: String(o.store || '').slice(0, 40), amount, category: ECATS_S.includes(o.category) ? o.category : 'その他', memo: String(o.memo || '').slice(0, 100) };
}

// ---------- 履歴書の原本（このMacの data/files にだけ置く） ----------
const FILES_DIR = path.join(DATA_DIR, 'files'); fs.mkdirSync(FILES_DIR, { recursive: true, mode: 0o700 }); try { fs.chmodSync(FILES_DIR, 0o700); } catch (e) {}
const TMP_MODE = { mode: 0o600 };
function sniff(buf) { const h = buf.subarray(0, 16), a = h.toString('latin1'); if (h[0] === 0xff && h[1] === 0xd8 && h[2] === 0xff) return 'jpeg'; if (a.startsWith('\x89PNG')) return 'png'; if (a.startsWith('RIFF') && a.slice(8, 12) === 'WEBP') return 'webp'; if (a.startsWith('RIFF') && a.slice(8, 12) === 'WAVE') return 'wav'; if (a.startsWith('%PDF-')) return 'pdf'; if (h[0] === 0x1a && h[1] === 0x45 && h[2] === 0xdf && h[3] === 0xa3) return 'webm'; if (a.startsWith('OggS')) return 'ogg'; if (a.slice(4, 8) === 'ftyp') return 'mp4'; return ''; }
const AIBUSY = { n: 0 };
async function aiSlot(fn) { if (AIBUSY.n >= 2) { const e = new Error('AIが混んでいます。少し待ってからもう一度試してください'); e.busy = true; throw e; } AIBUSY.n++; try { return await fn(); } finally { AIBUSY.n--; } }
function candOfFile(fid) { return Object.entries(DB.docs).filter(([k, d]) => k.startsWith('candidates/') && d && d.resumeFile === fid).map(([, d]) => d); }
function canSeeFile(acc, fid) { const perms = permsOf(acc), f = DB.files[fid]; if (!f) return false; if (f.kind === 'receipt') return !!(perms.expense_add || perms.company_view || f.by === acc.id); if (perms.hiring) return true; return !!acc.memberId && candOfFile(fid).some(c => (c.interviewers || []).includes(acc.memberId)); }
async function pdfToJpeg(pdf, out) {
  const pp = which(['pdftoppm']);
  if (pp) { await run(pp, ['-jpeg', '-r', '170', '-f', '1', '-l', '1', '-singlefile', pdf, out.replace(/\.jpg$/, '')], 60000); return; }
  const sips = which(['sips']); if (!sips) throw new Error('PDFを画像にできません（poppler を入れてください）');
  await run(sips, ['-s', 'format', 'jpeg', pdf, '--out', out], 60000);
}
async function readResume(b64) {
  const sys = 'あなたは採用担当のアシスタントです。日本の履歴書（JIS規格の様式など）の画像から読み取り、JSONだけを返します。読めない項目は空文字にします。本籍・家族・健康状態・宗教・支持政党などは読み取りません。キーは name（氏名）, kana（ふりがな）, birth（生年月日 YYYY-MM-DD）, age（満年齢。数字）, gender（性別。書かれている通り。なければ空文字）, address（現住所）, email, phone, education（最終学歴を1行で）, career（職歴を新しい順に3行まで。改行区切り）, licenses（免許・資格。読点区切り）, skills（得意なこと・スキルを短く）, motivation（志望動機を60文字以内に要約）, desired（本人希望記入欄の要約）です。';
  return await ollamaJson(AI.visionModel, sys, 'この履歴書を読み取ってください。', [b64]);
}
const expOfFile = fid => Object.entries(DB.docs).some(([k, d]) => k.startsWith('expenses/') && d && d.photoFile === fid);
setTimeout(() => { const old = Date.now() - 3 * 864e5; for (const [fid, f] of Object.entries(DB.files)) if (f.at < old && !candOfFile(fid).length && !expOfFile(fid)) { for (const x of f.paths || []) try { fs.unlinkSync(path.join(FILES_DIR, x)); } catch (e) {} delete DB.files[fid]; } save(); }, 5000);

// ---------- 業界ニュース（RSS） ----------
const dns = require('dns').promises;
const RSS = { running: false };
async function safeUrl(u) {
  let url; try { url = new URL(u); } catch (e) { throw new Error('URLの形が正しくありません'); }
  if (!/^https?:$/.test(url.protocol)) throw new Error('http か https のURLだけ使えます');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(host)) throw new Error('社内のアドレスは使えません');
  const addrs = await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some(a => isPrivate(a.address) || a.address === '0.0.0.0' || a.address === '::')) throw new Error('社内のアドレスは使えません');
  return url;
}
async function getText(u) {
  let url = await safeUrl(u);
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'ViewHQ-rss/1.0', Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { url = await safeUrl(new URL(r.headers.get('location'), url).href); continue; }
    if (!r.ok) throw new Error('取得できませんでした（' + r.status + '）');
    if (Number(r.headers.get('content-length') || 0) > 4 * 1024 * 1024) throw new Error('大きすぎます');
    const rd = r.body.getReader(), parts = []; let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > 4 * 1024 * 1024) { try { rd.cancel(); } catch (e) {} throw new Error('大きすぎます'); } parts.push(Buffer.from(value)); }
    return Buffer.concat(parts).toString('utf8');
  }
  throw new Error('転送が多すぎます');
}
function xmlText(s) {
  s = String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, ' ');
  s = s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  return s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}
function tag(block, names) { for (const n of names) { const m = block.match(new RegExp('<' + n + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + n + '>', 'i')); if (m) return m[1]; } return ''; }
function parseFeed(xml) {
  const out = [];
  for (const b of (xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) || []).slice(0, 40)) {
    let link = xmlText(tag(b, ['link']));
    if (!link) { const m = b.match(/<link[^>]*href=["']([^"']+)["'][^>]*>/i); if (m) link = m[1].replace(/&amp;/g, '&'); }
    const title = xmlText(tag(b, ['title'])).slice(0, 200);
    if (!title || !/^https?:\/\//.test(link)) continue;
    const when = Date.parse(xmlText(tag(b, ['pubDate', 'published', 'updated', 'dc:date']))) || Date.now();
    out.push({ title, link: link.slice(0, 1000), pubAt: when, snippet: xmlText(tag(b, ['description', 'summary', 'content'])).slice(0, 300) });
  }
  return out;
}
async function refreshRss() {
  if (RSS.running) return; RSS.running = true;
  const feeds = ((DB.docs['rss/config'] || {}).feeds || []).filter(f => f && f.url).slice(0, 30);
  const results = [];
  try {
    for (const f of feeds) {
      try {
        const items = parseFeed(await getText(f.url));
        for (const it of items) {
          const id = 'rsscand/c' + crypto.createHash('sha1').update(it.link).digest('hex').slice(0, 16);
          if (!DB.docs[id]) DB.docs[id] = { ...it, source: String(f.name || new URL(f.url).hostname).slice(0, 40), fetchedAt: Date.now() };
        }
        results.push({ name: f.name || f.url, ok: true, count: items.length });
      } catch (e) { results.push({ name: f.name || f.url, ok: false, error: String(e.message || e).slice(0, 120) }); }
    }
    const cands = Object.keys(DB.docs).filter(k => k.startsWith('rsscand/')).sort((a, b) => (DB.docs[b].pubAt || 0) - (DB.docs[a].pubAt || 0));
    for (const k of cands.slice(400)) delete DB.docs[k];
    DB.docs['rss/status'] = { at: Date.now(), results };
    bump();
  } finally { RSS.running = false; }
}
setTimeout(() => refreshRss().catch(() => {}), 20 * 1000);
setInterval(() => refreshRss().catch(() => {}), 3 * 60 * 60 * 1000);

const PATH_RE = /^[A-Za-z0-9_\-.~:@+]+\/[A-Za-z0-9_\-.~:@+]+$/;
function mergeDeep(a, b) {
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && v.__delete__) delete out[k];
    else if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) out[k] = mergeDeep(out[k], v);
    else out[k] = v;
  }
  return out;
}

// ---------- 取り込み ----------
function importExport(json) {
  let n = 0;
  for (const [coll, docs] of Object.entries(json || {})) {
    if (!docs || typeof docs !== 'object' || ['exportedAt', 'source'].includes(coll)) continue;
    for (const [id, data] of Object.entries(docs)) {
      if (!PATH_RE.test(coll + '/' + id) || !data || typeof data !== 'object') continue;
      DB.docs[coll + '/' + id] = data; n++;
    }
  }
  return n;
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
const SEC = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin', 'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()', 'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" };
function send(res, code, body, headers) {
  const isObj = body && typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(code, Object.assign({ 'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, SEC, headers || {}));
  res.end(isObj ? JSON.stringify(body) : body);
}
function cookies(req) { const o = {}; (req.headers.cookie || '').split(';').forEach(c => { const i = c.indexOf('='); if (i > 0) o[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim()); }); return o; }
function current(req) {
  const t = cookies(req).sid, s = t && SESSIONS.get(t);
  if (!s || s.exp < Date.now()) return null;
  const acc = DB.accounts[s.accountId];
  return acc && acc.active ? { id: s.accountId, ...acc, token: t } : null;
}
function body(req, limit) {
  return new Promise((ok, ng) => {
    let n = 0; const chunks = [];
    req.on('data', c => { n += c.length; if (n > (limit || 5e6)) { ng(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { const v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8'), (k, x) => (k === '__proto__' || k === 'constructor' || k === 'prototype') ? undefined : x) : {}; ok(v && typeof v === 'object' && !Array.isArray(v) ? v : {}); } catch (e) { ng(e); } });
  });
}
function serveFile(res, rel) {
  const f = path.normalize(path.join(PUB, rel));
  if (!f.startsWith(PUB)) return send(res, 404, 'not found');
  fs.readFile(f, (err, buf) => {
    if (err) return send(res, 404, 'not found');
    res.writeHead(200, Object.assign({ 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }, SEC));
    res.end(buf);
  });
}
const loginTries = new Map();
function newSession(res, accountId) {
  const token = crypto.randomBytes(32).toString('hex');
  SESSIONS.set(token, { accountId, exp: Date.now() + 30 * 864e5 });
  res.setHeader('Set-Cookie', 'sid=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + 30 * 86400 + (config.mode === 'anywhere' ? '; Secure' : ''));
}
function publicAccount(id, a) { return { id, name: a.name, loginId: a.loginId, positionId: a.positionId, memberId: a.memberId, active: a.active, mustChangePw: a.mustChangePw }; }

const server = http.createServer(async (req, res) => {
  if (config.mode === 'office' && !isPrivate(req.socket.remoteAddress)) { res.writeHead(403); return res.end('社内のネットワークからだけ開けます'); }
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'HEAD') return send(res, 405, { error: 'method not allowed' });
    if (req.method === 'POST' && !/^application\/json\b/i.test(String(req.headers['content-type'] || ''))) return send(res, 415, { error: 'json only' });
    if (req.method === 'POST') { const sfs = String(req.headers['sec-fetch-site'] || ''); let ok = sfs === 'same-origin' || (!sfs && !req.headers.origin); if (!ok && req.headers.origin && sfs !== 'cross-site' && sfs !== 'same-site') { try { ok = new URL(req.headers.origin).host === String(req.headers.host || ''); } catch (e) {} } if (!ok) return send(res, 403, { error: 'この操作はこの町の画面からだけできます' }); }
    // 初期設定
    const isLocal = /^(127\.|::1$|::ffff:127\.)/.test(String(req.socket.remoteAddress || '')) && !req.headers['cf-connecting-ip'];
    if (p === '/api/setup/info') return send(res, 200, { setup: !!DB.setup, local: isLocal, importFiles: !DB.setup && isLocal && fs.existsSync(IMPORT_DIR) ? fs.readdirSync(IMPORT_DIR).filter(f => f.endsWith('.json')) : [] });
    if (p === '/api/setup' && req.method === 'POST') {
      if (DB.setup) return send(res, 409, { error: 'すでに初期設定が終わっています' });
      if (!isLocal) return send(res, 403, { error: '初期設定は、町を動かしているMacの上で（http://localhost から）行ってください' });
      const b = await body(req);
      if (!b.companyName || !b.ownerName || !b.loginId || !b.password || String(b.password).length < 8) return send(res, 400, { error: '会社名・名前・ID・8文字以上のパスワードを入れてください' });
      DB.positions = JSON.parse(JSON.stringify(DEFAULT_POSITIONS));
      let imported = 0;
      if (b.importFile) { const f = path.join(IMPORT_DIR, path.basename(String(b.importFile))); const j = readJson(f); if (j) imported = importExport(j); }
      else if (b.importJson && typeof b.importJson === 'object') imported = importExport(b.importJson);
      const company = DB.docs['company/main'] || {};
      DB.docs['company/main'] = { ...company, name: String(b.companyName), dailyTarget: company.dailyTarget || 5, rankUp: company.rankUp || 100 };
      let memberId = Object.keys(DB.docs).filter(k => k.startsWith('members/')).map(k => k.split('/')[1]).find(id => DB.docs['members/' + id].name === String(b.ownerName) && !DB.docs['members/' + id].left);
      if (!memberId) { memberId = newId(); DB.docs['members/' + memberId] = { name: String(b.ownerName), role: '代表', color: 1, hair: 0, kpis: [], goal: '', facility: '', createdAt: Date.now() }; }
      const accId = newId();
      DB.accounts[accId] = makeAccount({ name: String(b.ownerName), loginId: String(b.loginId), password: b.password, positionId: 'owner', memberId });
      DB.docs['news/' + newId()] = { text: String(b.companyName) + 'の町が、この社内サーバーで始まりました！', at: Date.now() };
      DB.setup = { companyName: String(b.companyName), at: Date.now() };
      bump(); newSession(res, accId); setTimeout(() => { try { save(); setTimeout(() => { backup(); takeSnapshot(); }, 500); } catch (e) {} }, 100);
      return send(res, 200, { ok: true, imported });
    }
    // ログイン
    if (p === '/api/login' && req.method === 'POST') {
      const b = await body(req), ip = clientIp(req), t = loginTries.get(ip) || { n: 0, at: 0 };
      if (t.n >= 8 && Date.now() - t.at < 5 * 60e3) return send(res, 429, { error: 'ログインの失敗が続いたので、5分待ってからもう一度試してください' });
      const lid = 'id:' + String(b.loginId || '').slice(0, 60), ta = loginTries.get(lid) || { n: 0, at: 0 };
      if (ta.n >= 10 && Date.now() - ta.at < 15 * 60e3) return send(res, 429, { error: 'このIDでの失敗が続いたので、15分待ってからもう一度試してください' });
      const entry = Object.entries(DB.accounts).find(([, a]) => a.loginId === String(b.loginId || ''));
      if (!entry || !entry[1].active || hashPw(b.password || '', entry[1].salt) !== entry[1].hash) { loginTries.set(ip, { n: t.n + 1, at: Date.now() }); loginTries.set(lid, { n: ta.n + 1, at: Date.now() }); return send(res, 401, { error: 'IDかパスワードが違います' }); }
      loginTries.delete(ip); loginTries.delete(lid); newSession(res, entry[0]);
      return send(res, 200, { ok: true, mustChangePw: entry[1].mustChangePw });
    }
    if ((p === '/api/join/check' || p === '/api/join') && req.method === 'POST') {
      const b = await body(req), ip = 'join:' + clientIp(req), t = loginTries.get(ip) || { n: 0, at: 0 };
      if (t.n >= 8 && Date.now() - t.at < 10 * 60e3) return send(res, 429, { error: '失敗が続いたので、10分待ってからもう一度試してください' });
      const inv = findInvite(b.code), m = inv && DB.docs['members/' + inv.memberId];
      if (!inv || !m || m.left) { loginTries.set(ip, { n: t.n + 1, at: Date.now() }); return send(res, 400, { error: '招待コードが違うか、期限が切れています' }); }
      if (p === '/api/join/check') return send(res, 200, { name: m.name, position: (DB.positions[inv.positionId] || {}).name || '' });
      const loginId = String(b.loginId || '').trim();
      if (!/^[A-Za-z0-9_.@-]{3,40}$/.test(loginId)) return send(res, 400, { error: 'IDは半角英数字3〜40文字にしてください' });
      if (String(b.password || '').length < 8) return send(res, 400, { error: 'パスワードは8文字以上にしてください' });
      if (Object.values(DB.accounts).some(a => a.loginId === loginId)) return send(res, 400, { error: 'このIDはもう使われています。別のIDにしてください' });
      if (Object.values(DB.accounts).some(a => a.memberId === inv.memberId && a.active)) { delete DB.invites[inv.h]; save(); return send(res, 400, { error: 'この住民はもうログインできます' }); }
      if (!DB.positions[inv.positionId]) return send(res, 400, { error: 'ポジションが見つかりません。招待した人に連絡してください' });
      const accId = newId(); DB.accounts[accId] = makeAccount({ name: m.name, loginId, password: b.password, positionId: inv.positionId, memberId: inv.memberId, mustChangePw: false });
      delete DB.invites[inv.h]; loginTries.delete(ip);
      DB.docs['news/' + newId()] = { text: m.name + 'さんが町に入れるようになりました', at: Date.now() };
      bump(); newSession(res, accId); return send(res, 200, { ok: true });
    }
    if (p === '/api/logout' && req.method === 'POST') { const me = current(req); if (me) SESSIONS.delete(me.token); res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); return send(res, 200, { ok: true }); }

    // ページ
    if (!p.startsWith('/api/')) {
      if (p === '/fonts.css' || p.startsWith('/fonts/') || p === '/ui.css') return serveFile(res, p);
      if (!DB.setup) return p === '/setup.html' ? serveFile(res, 'setup.html') : send(res, 302, '', { Location: '/setup.html' });
      if (p === '/login.html') return serveFile(res, 'login.html');
      if (p === '/join.html') return serveFile(res, 'join.html');
      const me = current(req);
      if (!me) return send(res, 302, '', { Location: '/login.html' });
      if (p === '/' || p === '/index.html') return me.mustChangePw ? send(res, 302, '', { Location: '/settings.html#password' }) : serveFile(res, 'index.html');
      if (p === '/settings.html' || p === '/shim.js') return serveFile(res, p.slice(1));
      return send(res, 404, 'not found');
    }

    // ここから下はログインが必要
    const me = current(req);
    if (!me) return send(res, 401, { error: 'ログインしてください' });
    const perms = permsOf(me);
    if (me.mustChangePw && !['/api/me', '/api/password', '/api/logout'].includes(p)) return send(res, 403, { error: '先にパスワードを変えてください', code: 'must_change_password' });

    if (p === '/api/me') return send(res, 200, { account: publicAccount(me.id, me), position: { id: me.positionId, name: (DB.positions[me.positionId] || {}).name || '', perms }, company: DB.setup, permLabels: PERMS, mode: config.mode, modes: MODES, urls: config.mode === 'office' ? lanUrls() : ['http://localhost:' + config.port] });
    if (p === '/api/password' && req.method === 'POST') {
      const b = await body(req);
      if (hashPw(b.old || '', me.salt) !== me.hash) return send(res, 400, { error: '今のパスワードが違います' });
      if (!b.new || String(b.new).length < 8) return send(res, 400, { error: '新しいパスワードは8文字以上にしてください' });
      const a = DB.accounts[me.id]; a.salt = crypto.randomBytes(16).toString('hex'); a.hash = hashPw(b.new, a.salt); a.mustChangePw = false;
      for (const [k, s] of SESSIONS) if (s.accountId === me.id && k !== hashTok(me.token)) SESSIONS.drop(k);
      save(); return send(res, 200, { ok: true });
    }
    if (p === '/api/stream') {
      res.writeHead(200, Object.assign({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' }, SEC));
      res.write('event: change\ndata: ' + DB.rev + '\n\n');
      CLIENTS.add(res); const ka = setInterval(() => res.write(': ping\n\n'), 25000);
      req.on('close', () => { clearInterval(ka); CLIENTS.delete(res); });
      return;
    }
    if (p === '/api/data') {
      const docs = {};
      for (const [k, v] of Object.entries(DB.docs)) { const r = readable(me, k, v); if (r) docs[k] = r; }
      return send(res, 200, { rev: DB.rev, docs });
    }
    if (p === '/api/write' && req.method === 'POST') {
      const b = await body(req), op = b.op;
      let docPath = String(b.path || '');
      if (op === 'add') { if (!/^[A-Za-z0-9_\-]+$/.test(docPath)) return send(res, 400, { code: 'invalid_argument' }); docPath = docPath + '/' + newId(); }
      if (!PATH_RE.test(docPath) || !['add', 'set', 'update', 'delete'].includes(op)) return send(res, 400, { code: 'invalid_argument' });
      const before = DB.docs[docPath];
      if (op === 'update' && !before) return send(res, 400, { code: 'invalid_argument' });
      if (op !== 'delete' && (!b.data || typeof b.data !== 'object' || Array.isArray(b.data) || JSON.stringify(b.data).length > 256 * 1024)) return send(res, 400, { code: 'invalid_argument' });
      if (!writable(me, op === 'add' ? 'set' : op, docPath, before, b.data)) return send(res, 403, { code: 'invalid_argument', error: 'この操作の権限がありません' });
      if (op === 'delete') delete DB.docs[docPath];
      else if (op === 'update') DB.docs[docPath] = mergeDeep(before, b.data);
      else {
        let d = b.data;
        if (docPath === 'company/main' && before && !perms.company_view) { d = { ...d }; MONEY_FIELDS.forEach(k => { if (k in before) d[k] = before[k]; }); }
        DB.docs[docPath] = d;
      }
      bump();
      return send(res, 200, { ok: true, id: docPath.split('/')[1] });
    }

    if (p === '/api/ai/status') { const st = await aiStatus(); return send(res, 200, { stt: st.stt, llm: st.llm, vision: st.vision, ollama: st.ollama }); }
    if (p === '/api/ai/transcribe' && req.method === 'POST') {
      const b = await body(req, 16e6); const m = /^data:[^,]*;base64,(.+)$/.exec(String(b.audio || ''));
      if (!m) return send(res, 400, { error: '音声がありません' });
      try { return send(res, 200, { text: await aiSlot(() => transcribe(m[1])) }); } catch (e) { return send(res, 500, { error: String(e.message || e) }); }
    }
    if (p === '/api/ai/task' && req.method === 'POST') {
      const b = await body(req); const text = String(b.text || '').trim().slice(0, 4000);
      if (!text) return send(res, 400, { error: '内容がありません' });
      try { return send(res, 200, await aiSlot(() => textToTask(text, me))); } catch (e) { return send(res, 500, { error: String(e.message || e) }); }
    }
    if (p === '/api/files/receipt' && req.method === 'POST') {
      if (!perms.expense_add) return send(res, 403, { error: '経費を登録する権限がありません' });
      const b = await body(req, 16e6); const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(String(b.image || ''));
      if (!m) return send(res, 400, { error: '写真がありません' });
      const fid = 'f' + crypto.randomBytes(9).toString('hex'), name = fid + (m[1] === 'png' ? '.png' : '.jpg');
      const rb = Buffer.from(m[2], 'base64'); if (!['jpeg', 'png', 'webp'].includes(sniff(rb))) return send(res, 400, { error: '写真の形式が正しくありません' });
      fs.writeFileSync(path.join(FILES_DIR, name), rb, TMP_MODE);
      DB.files[fid] = { kind: 'receipt', by: me.id, at: Date.now(), orig: name, page: name, type: 'image', paths: [name] }; save();
      return send(res, 200, { fid });
    }
    if (p === '/api/ai/receipt' && req.method === 'POST') {
      if (!perms.expense_add) return send(res, 403, { error: '経費を登録する権限がありません' });
      const b = await body(req, 16e6); const m = /^data:image\/[a-z]+;base64,(.+)$/.exec(String(b.image || ''));
      if (!m) return send(res, 400, { error: '写真がありません' });
      if (!['jpeg', 'png', 'webp'].includes(sniff(Buffer.from(m[1].slice(0, 64), 'base64')))) return send(res, 400, { error: '写真の形式が正しくありません' });
      try { return send(res, 200, await aiSlot(() => readReceipt(m[1]))); } catch (e) { return send(res, e.busy ? 429 : 500, { error: String(e.message || e) }); }
    }
    if (p === '/api/hire/resume-read' && req.method === 'POST') {
      if (!perms.hiring) return send(res, 403, { error: '採用の権限がありません' });
      const st = await aiStatus(); if (!st.vision) return send(res, 503, { error: '写真を読むAIの準備ができていません' });
      const b = await body(req, 20e6); const m = /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,(.+)$/.exec(String(b.file || ''));
      if (!m) return send(res, 400, { error: '写真かPDFを選んでください' });
      const fid = 'f' + crypto.randomBytes(9).toString('hex'), isPdf = m[1] === 'application/pdf', orig = fid + (isPdf ? '.pdf' : m[1] === 'image/png' ? '.png' : '.jpg'), page = fid + '-p1.jpg';
      const ob = Buffer.from(m[2], 'base64'), kind = sniff(ob); if (isPdf ? kind !== 'pdf' : !['jpeg', 'png', 'webp'].includes(kind)) return send(res, 400, { error: 'ファイルの形式が正しくありません' });
      if (AIBUSY.n >= 2) return send(res, 429, { error: 'AIが混んでいます。少し待ってからもう一度試してください' });
      fs.writeFileSync(path.join(FILES_DIR, orig), ob, TMP_MODE);
      try {
        if (isPdf) await pdfToJpeg(path.join(FILES_DIR, orig), path.join(FILES_DIR, page)); else fs.copyFileSync(path.join(FILES_DIR, orig), path.join(FILES_DIR, page));
        DB.files[fid] = { by: me.id, at: Date.now(), orig, page, type: isPdf ? 'pdf' : 'image', name: String(b.name || '').slice(0, 120), paths: [orig, page] }; save();
        const fields = await aiSlot(() => readResume(fs.readFileSync(path.join(FILES_DIR, page)).toString('base64')));
        return send(res, 200, { fid, fields });
      } catch (e) { return send(res, 500, { error: String(e.message || e), fid: DB.files[fid] ? fid : '' }); }
    }
    { const fm = /^\/api\/files\/(f[0-9a-f]{18})\/(page|orig)$/.exec(p);
      if (fm) { const f = DB.files[fm[1]]; if (!f || !canSeeFile(me, fm[1])) return send(res, 404, { error: 'not found' });
        const rel = fm[2] === 'orig' ? f.orig : f.page, type = rel.endsWith('.pdf') ? 'application/pdf' : rel.endsWith('.png') ? 'image/png' : 'image/jpeg';
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline', 'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self'", 'Cross-Origin-Resource-Policy': 'same-origin', 'Referrer-Policy': 'no-referrer' }); return fs.createReadStream(path.join(FILES_DIR, rel)).pipe(res); } }
    if (p === '/api/rss/refresh' && req.method === 'POST') {
      if (!perms.industry_curate) return send(res, 403, { error: '権限がありません' });
      await refreshRss();
      return send(res, 200, { ok: true, status: DB.docs['rss/status'] || null });
    }

    // 管理（アカウントとポジション）
    if (p.startsWith('/api/admin/')) {
      if (!perms.accounts_manage) return send(res, 403, { error: '権限がありません' });
      if (p === '/api/admin/list') return send(res, 200, { accounts: Object.entries(DB.accounts).map(([id, a]) => publicAccount(id, a)), positions: DB.positions, permLabels: PERMS });
      const b = req.method === 'POST' ? await body(req) : {};
      if (p === '/api/admin/backup') {
        if (me.positionId !== 'owner') return send(res, 403, { error: '持ち主だけが使えます' });
        if (req.method === 'POST') { try { backup(); } catch (e) { return send(res, 500, { error: 'バックアップできませんでした：' + e.message }); } }
        const files = fs.readdirSync(BACKUP_DIR).filter(f => /^town-.*\.json$/.test(f));
        return send(res, 200, { last: DB.lastBackupAt || null, daily: files.filter(f => /^town-\d{4}-\d{2}-\d{2}\.json$/.test(f)).length, monthly: files.filter(f => f.startsWith('town-month-')).length, dir: BACKUP_DIR, extra: config.extraBackupDir || '' });
      }
      if (p === '/api/admin/update') {
        if (me.positionId !== 'owner') return send(res, 403, { error: '持ち主だけが更新できます' });
        const UP = require('./update'); const u = UP.findUpdate();
        if (req.method !== 'POST') return send(res, 200, { current: UP.current(), available: u ? { version: u.version, file: path.basename(u.zip) } : null });
        if (!u) return send(res, 400, { error: '新しい版が見つかりません' });
        let v; try { v = UP.apply(u); } catch (e) { return send(res, 500, { error: '更新できませんでした：' + e.message }); }
        send(res, 200, { ok: true, version: v });
        setTimeout(restartSelf, 400); return;
      }
      if (p === '/api/admin/invite' && req.method === 'POST') {
        const memberId = String(b.memberId || ''), m = DB.docs['members/' + memberId];
        if (!m || m.left) return send(res, 400, { error: '住民が見つかりません' });
        if (!DB.positions[b.positionId] || b.positionId === 'owner') return send(res, 400, { error: 'ポジションを選んでください' });
        if (Object.values(DB.accounts).some(a => a.memberId === memberId && a.active)) return send(res, 400, { error: 'この住民はもうログインできます' });
        for (const [h, v] of Object.entries(DB.invites)) if (v.memberId === memberId || v.exp < Date.now()) delete DB.invites[h];
        let raw = ''; const bytes = crypto.randomBytes(8); for (const x of bytes) raw += INV_CH[x % INV_CH.length];
        const code = raw.slice(0, 4) + '-' + raw.slice(4), exp = Date.now() + 72 * 3600e3;
        DB.invites[invHash(code)] = { memberId, positionId: String(b.positionId), exp, by: me.id }; save();
        return send(res, 200, { code, exp, urls: (config.mode === 'office' ? lanUrls() : ['http://localhost:' + config.port]).map(u => u + '/join.html') });
      }
      if (p === '/api/admin/invites') return send(res, 200, { invites: Object.values(DB.invites).filter(v => v.exp > Date.now()).map(v => ({ memberId: v.memberId, positionId: v.positionId, exp: v.exp })) });
      if (p === '/api/admin/account/create' && req.method === 'POST') {
        if (!b.name || !b.loginId || !b.password || String(b.password).length < 8) return send(res, 400, { error: '名前・ID・8文字以上の仮パスワードを入れてください' });
        if (Object.values(DB.accounts).some(a => a.loginId === String(b.loginId))) return send(res, 400, { error: 'このIDはもう使われています' });
        if (!DB.positions[b.positionId]) return send(res, 400, { error: 'ポジションを選んでください' });
        if (b.positionId === 'owner' && me.positionId !== 'owner') return send(res, 403, { error: '持ち主のポジションを付けられるのは持ち主だけです' });
        let memberId = String(b.memberId || '');
        if (memberId && !DB.docs['members/' + memberId]) return send(res, 400, { error: '住民が見つかりません' });
        if (!memberId) { memberId = newId(); DB.docs['members/' + memberId] = { name: String(b.name), role: String(b.role || ''), color: Math.floor(Math.random() * 8), hair: Math.floor(Math.random() * 5), kpis: [], goal: '', facility: '', createdAt: Date.now() }; DB.docs['news/' + newId()] = { text: String(b.name) + 'さんが町に引っ越してきました', at: Date.now() }; }
        DB.accounts[newId()] = makeAccount({ name: String(b.name), loginId: String(b.loginId), password: b.password, positionId: b.positionId, memberId, mustChangePw: true });
        bump(); return send(res, 200, { ok: true });
      }
      if (p === '/api/admin/account/update' && req.method === 'POST') {
        const a = DB.accounts[b.id]; if (!a) return send(res, 404, { error: 'アカウントが見つかりません' });
        if (me.positionId !== 'owner' && (a.positionId === 'owner' || b.positionId === 'owner')) return send(res, 403, { error: '持ち主のアカウントを変えられるのは持ち主だけです' });
        const owners = Object.entries(DB.accounts).filter(([, x]) => x.positionId === 'owner' && x.active);
        const losesOwner = a.positionId === 'owner' && ((b.positionId && b.positionId !== 'owner') || b.active === false);
        if (losesOwner && owners.length <= 1) return send(res, 400, { error: '持ち主は最低1人必要です' });
        if (b.positionId) { if (!DB.positions[b.positionId]) return send(res, 400, { error: 'ポジションが見つかりません' }); a.positionId = b.positionId; }
        if (typeof b.active === 'boolean') { a.active = b.active; if (!b.active) for (const [k, s] of SESSIONS) if (s.accountId === b.id) SESSIONS.drop(k); }
        if (b.resetPassword) { if (String(b.resetPassword).length < 8) return send(res, 400, { error: '仮パスワードは8文字以上にしてください' }); for (const [k, s] of SESSIONS) if (s.accountId === b.id) SESSIONS.drop(k); a.salt = crypto.randomBytes(16).toString('hex'); a.hash = hashPw(b.resetPassword, a.salt); a.mustChangePw = true; for (const [k, s] of SESSIONS) if (s.accountId === b.id) SESSIONS.drop(k); }
        if (typeof b.memberId === 'string' && (b.memberId === '' || DB.docs['members/' + b.memberId])) a.memberId = b.memberId;
        bump(); return send(res, 200, { ok: true });
      }
      if ((p === '/api/admin/position/save' || p === '/api/admin/position/delete') && me.positionId !== 'owner') return send(res, 403, { error: 'ポジションの権限を変えられるのは持ち主だけです' });
      if (p === '/api/admin/position/save' && req.method === 'POST') {
        const id = b.id || ('pos' + newId().slice(0, 8));
        if (id === 'owner') return send(res, 400, { error: '持ち主のポジションは変えられません' });
        if (!b.name) return send(res, 400, { error: 'ポジション名を入れてください' });
        const prev = DB.positions[id] || { order: Object.keys(DB.positions).length + 1 };
        const perms2 = {}; for (const k of Object.keys(PERMS)) if (b.perms && b.perms[k] === true) perms2[k] = true;
        DB.positions[id] = { ...prev, name: String(b.name), perms: perms2 };
        bump(); return send(res, 200, { ok: true, id });
      }
      if (p === '/api/admin/mode' && req.method === 'POST') {
        if (me.positionId !== 'owner') return send(res, 403, { error: '持ち主だけが変えられます' });
        if (!MODES[b.mode]) return send(res, 400, { error: 'モードが正しくありません' });
        const cur = readJson(CONFIG_FILE) || {}; cur.mode = b.mode; delete cur.host;
        fs.writeFileSync(CONFIG_FILE, JSON.stringify(cur, null, 2) + '\n');
        return send(res, 200, { ok: true, restart: true });
      }
      if (p === '/api/admin/position/delete' && req.method === 'POST') {
        if (b.id === 'owner' || !DB.positions[b.id]) return send(res, 400, { error: 'このポジションは消せません' });
        if (Object.values(DB.accounts).some(a => a.positionId === b.id)) return send(res, 400, { error: 'このポジションの人がいるので消せません。先に別のポジションに移してください' });
        delete DB.positions[b.id]; bump(); return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'not found' });
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) {
    if (e instanceof SyntaxError) return send(res, 400, { error: 'データの形が正しくありません' });
    console.error(e);
    return send(res, 500, { error: 'サーバーでエラーが起きました' });
  }
});

server.listen(config.port, config.host, () => {
  console.log('');
  console.log('  ビューHQが動いています　モード：' + MODES[config.mode]);
  console.log('  このMacで開く:  http://localhost:' + config.port);
  if (config.mode === 'office') lanUrls().forEach(u => console.log('  社内の端末から:  ' + u));
  if (config.mode === 'anywhere') console.log('  社外から開くには、別のターミナルで  cloudflared tunnel --url http://localhost:' + config.port + '  を動かしてください');
  console.log('  データの保存先:  ' + DATA_FILE);
  console.log('  止めるときは、このウィンドウで Ctrl + C');
  console.log('');
});

// 更新したあと、自分をもう一度起動する（このウィンドウのまま）
function restartSelf() {
  console.log('  新しい版を入れました。町を起動し直します…');
  try { fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify(DB), { mode: 0o600 }); fs.renameSync(DATA_FILE + '.tmp', DATA_FILE); } catch (e) {}
  for (const r of CLIENTS) { try { r.end(); } catch (e) {} }
  server.close(() => {
    const child = require('child_process').spawn(process.execPath, [path.join(ROOT, 'server.js')], { stdio: 'inherit', cwd: ROOT });
    child.on('exit', c => process.exit(c || 0));
    for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
  });
  if (server.closeAllConnections) server.closeAllConnections();
}
