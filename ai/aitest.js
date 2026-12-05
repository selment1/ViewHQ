// AIのテスト：デモの町（このMacの中）に、声→タスク と レシート読み取り を何回か頼んで、
// 正しさと、かかった秒数を記録します。データは何も保存しません（読み取りだけ）。
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const URL = process.argv[2] || 'http://127.0.0.1:8090', ID = process.argv[3] || 'demo', PW = process.argv[4] || 'demo12345';
const OUT = path.join(__dirname, 'AIテスト結果.txt');
let cookie = '';
async function call(p, body) {
  const t = Date.now();
  const r = await fetch(URL + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
  return { j, sec: (Date.now() - t) / 1000 };
}
const VOICE = [
  { say: 'はるとに、金曜までに冬のキャンペーンの投稿案を5本作ってもらう。写真つきで、文章は短めにしてほしい。', who: 'はると', words: ['投稿'] },
  { say: 'ゆいさんに、明日までに商店街の会長へ見積もりを送ってもらう。', who: 'ゆい', words: ['見積'] },
  { say: 'れんに、来週中に新アプリの画面の修正をお願いしたい。', who: 'れん', words: ['アプリ', '画面', '修正'] },
  { say: 'みおさんに、今月の経費を今週中にまとめてもらう。', who: 'みお', words: ['経費'] },
  { say: '自分で、月曜までに投資家向けの資料を直す。', who: '', words: ['資料'] }
];
const RECEIPTS = [
  { file: 'receipt1.jpg', amount: 1280, date: '2026-12-03', store: 'まちかど' },
  { file: 'receipt2.jpg', amount: 3360, date: '2026-11-28', store: 'まるやま' }
];
(async () => {
  const L = [], log = s => { console.log(s); L.push(s); };
  log('AIのテスト　' + new Date().toLocaleString('ja-JP') + '　' + os.hostname());
  log('Mac：' + os.cpus()[0].model + '　メモリ ' + Math.round(os.totalmem() / 2 ** 30) + 'GB');
  try { await call('/api/login', { loginId: ID, password: PW }); } catch (e) { log('\nデモの町に入れませんでした（' + e.message + '）。\n先に「デモの町を作る.command」を開いて、町が表示されてからもう一度試してください。'); fs.writeFileSync(OUT, L.join('\n')); return; }
  const st = (await call('/api/ai/status')).j;
  log('AIの準備：声→文字 ' + (st.stt ? 'OK' : 'まだ') + '／文の整理 ' + (st.llm ? 'OK' : 'まだ') + '／写真を読む ' + (st.vision ? 'OK' : 'まだ'));
  // members for name check
  const data = (await call('/api/data')).j;
  const mem = {}; for (const [k, v] of Object.entries(data.docs || {})) if (k.startsWith('members/')) mem[k.slice(8)] = v.name;
  const times = { stt: [], task: [], rec: [] }; let ok = { stt: 0, task: 0, rec: 0 }, n = { stt: 0, task: 0, rec: 0 };
  log('\n■ 話す → タスク（' + VOICE.length + '回）');
  for (const [i, v] of VOICE.entries()) {
    let text = v.say;
    if (st.stt && process.platform === 'darwin') {
      const f = path.join(os.tmpdir(), 'aitest' + i + '.aiff');
      try {
        execFileSync('say', ['-v', 'Kyoko', '-o', f, v.say]);
        const b64 = fs.readFileSync(f).toString('base64'); n.stt++;
        const r = await call('/api/ai/transcribe', { audio: 'data:audio/aiff;base64,' + b64 });
        times.stt.push(r.sec); text = r.j.text || '';
        const hit = v.words.some(w => text.includes(w)); if (hit) ok.stt++;
        log((i + 1) + '. 聞き取り ' + r.sec.toFixed(1) + '秒 ' + (hit ? '○' : '×') + '　「' + text + '」');
      } catch (e) { log((i + 1) + '. 聞き取り 失敗：' + e.message); }
    }
    if (!st.llm) continue;
    try {
      n.task++; const r = await call('/api/ai/task', { text }); times.task.push(r.sec);
      const who = r.j.assignee ? (mem[r.j.assignee] || r.j.assignee) : '';
      const whoOk = v.who ? String(who).includes(v.who) : true, titleOk = v.words.some(w => (r.j.title || '').includes(w)), dueOk = !!r.j.due;
      const good = whoOk && titleOk && dueOk; if (good) ok.task++;
      log('   タスク ' + r.sec.toFixed(1) + '秒 ' + (good ? '○' : '×') + '　題名「' + r.j.title + '」 担当：' + (who || 'なし') + (whoOk ? '' : '（ちがう）') + ' 期限：' + (r.j.due || 'なし') + ' 施策：' + (r.j.facility || '') + ' PJ：' + (r.j.project || ''));
    } catch (e) { log('   タスク 失敗：' + e.message); }
  }
  if (st.vision) {
    log('\n■ レシート読み取り（' + RECEIPTS.length * 2 + '回）');
    for (let k = 0; k < 2; k++) for (const rc of RECEIPTS) {
      try {
        n.rec++; const b64 = fs.readFileSync(path.join(__dirname, 'test', rc.file)).toString('base64');
        const r = await call('/api/ai/receipt', { image: 'data:image/jpeg;base64,' + b64 }); times.rec.push(r.sec);
        const good = r.j.amount === rc.amount && r.j.date === rc.date && String(r.j.store).includes(rc.store); if (good) ok.rec++;
        log(rc.file + ' ' + r.sec.toFixed(1) + '秒 ' + (good ? '○' : '×') + '　金額 ' + r.j.amount + (r.j.amount === rc.amount ? '' : '（正しくは' + rc.amount + '）') + ' 日付 ' + (r.j.date || 'なし') + ' お店「' + r.j.store + '」 種類 ' + r.j.category);
      } catch (e) { log(rc.file + ' 失敗：' + e.message); }
    }
  }
  const avg = a => a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) + '秒（最長 ' + Math.max(...a).toFixed(1) + '秒）' : '—';
  log('\n■ まとめ');
  log('聞き取り：' + ok.stt + '/' + n.stt + '　平均 ' + avg(times.stt));
  log('タスク作り：' + ok.task + '/' + n.task + '　平均 ' + avg(times.task));
  log('レシート：' + ok.rec + '/' + n.rec + '　平均 ' + avg(times.rec));
  log('\n※ 声はMacの読み上げ（Kyoko）で作っています。会場のマイクや雑音での確認は、本番のマイクで実際に話して試してください。');
  fs.writeFileSync(OUT, L.join('\n') + '\n');
})();
