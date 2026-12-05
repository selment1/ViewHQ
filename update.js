// ビューHQの更新：ダウンロードフォルダにある新しい ViewHQ-v◯◯.zip（前の名前 aporon-town-v◯◯.zip も可）を見つけて、このフォルダに上書きします。
// data（町のデータ）・config.json・import・AIのモデルには触りません。
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const ROOT = __dirname;
const KEEP = new Set(['data', 'config.json', 'import', '.runtime']);
function current() { try { return parseInt(fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8'), 10) || 0; } catch (e) { return 0; } }
function findUpdate() {
  const dirs = [path.join(os.homedir(), 'Downloads'), path.dirname(ROOT)];
  let best = null;
  for (const d of dirs) {
    let names = []; try { names = fs.readdirSync(d); } catch (e) { continue; }
    for (const n of names) { const m = /^(?:ViewHQ|aporon-town)-v(\d+)(?: ?\(\d+\))?\.zip$/i.exec(n); if (!m) continue; const v = +m[1]; if (v > current() && (!best || v > best.version)) best = { version: v, zip: path.join(d, n) }; }
  }
  return best;
}
function copyOver(src, dst, top) {
  for (const n of fs.readdirSync(src)) {
    if (top && KEEP.has(n)) continue;
    if (n === '.DS_Store' || n === '__MACOSX') continue;
    const s = path.join(src, n), t = path.join(dst, n), st = fs.lstatSync(s);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) { fs.mkdirSync(t, { recursive: true }); copyOver(s, t, false); }
    else if (!(n.endsWith('.bin') && path.basename(src) === 'ai')) { fs.copyFileSync(s, t); fs.chmodSync(t, st.mode & 0o777); }
  }
}
function apply(u) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'town-update-'));
  try {
    try { execFileSync('/usr/bin/ditto', ['-x', '-k', u.zip, tmp]); } catch (e) { execFileSync('unzip', ['-q', '-o', u.zip, '-d', tmp]); }
    const src = [tmp, ...fs.readdirSync(tmp).map(n => path.join(tmp, n))].find(d => fs.existsSync(path.join(d, 'server.js'))) || path.join(tmp, 'ViewHQ');
    if (!fs.existsSync(path.join(src, 'server.js')) || !fs.existsSync(path.join(src, 'public', 'index.html'))) throw new Error('zipの中身が町のファイルではありません');
    const v = parseInt(fs.readFileSync(path.join(src, 'VERSION'), 'utf8'), 10) || u.version;
    if (v <= current()) throw new Error('今の版より新しくありません');
    copyOver(src, ROOT, true);
    try { execFileSync('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', ROOT]); } catch (e) {}
    return v;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
module.exports = { current, findUpdate, apply };
if (require.main === module) {
  const u = findUpdate();
  if (!u) { console.log('  更新はありません（今の版：v' + current() + '）'); process.exit(0); }
  try { const v = apply(u); console.log('  v' + v + ' に更新しました（' + path.basename(u.zip) + '）。町のデータはそのままです。'); }
  catch (e) { console.log('  更新できませんでした：' + e.message); }
}
