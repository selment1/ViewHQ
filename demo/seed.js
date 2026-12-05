// デモ用の架空の会社（株式会社サンプルタウン）を作ります。日付は実行した日を基準にします。
// 使い方：node demo/seed.js http://localhost:8090
const base = process.argv[2] || 'http://localhost:8090';
const now = new Date(), DAY = 864e5;
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const day = n => ymd(new Date(now.getTime() + n * DAY));
const ym = n => { const d = new Date(now.getFullYear(), now.getMonth() + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const t = n => now.getTime() + n * DAY;
const M = { sora: '青木そら', haru: '森はると', akari: '小野あかり', kou: '西田こう', yui: '星野ゆい', riku: '高田りく', ren: '川口れん', yuuki: '浅野ゆうき', sakura: '宮本さくら', mio: '早瀬みお' };
const look = (hs, hair, outfit, color, acc) => ({ hstyle: hs, hair, outfit, color, skin: 0, acc });
const J = {
  company: { main: { name: '株式会社サンプルタウン', product: 'タウンアプリ', cash: 30000000, burn: 6000000, revenue: 800000, round: 'シード', nextRound: 'プレA', dailyTarget: 5, rankUp: 100, eventFreq: 'month' } },
  members: {
    sora: { name: M.sora, role: '代表', ...look(0, 1, 1, 1, 0), goal: '地元の商店街を、世界中から人が来る町にする', wantJobs: ['資金調達', '採用'], kpis: [{ name: '投資家との面談', target: 20, current: 12, unit: '件' }], facility: 'pr', createdAt: t(-400) },
    haru: { name: M.haru, role: 'マーケティング', ...look(6, 2, 2, 3, 3), goal: '自分の企画で100万人を動かす', wantJobs: ['SNS運用', '海外PR'], kpis: [{ name: 'フォロワー', target: 10000, current: 6800, unit: '人' }], facility: 'sns', createdAt: t(-380) },
    akari: { name: M.akari, role: 'デザイナー', ...look(1, 8, 9, 5, 7), goal: '町じゅうの看板をデザインする', wantJobs: ['ブランドデザイン'], kpis: [{ name: '制作物', target: 20, current: 13, unit: '本' }], facility: 'sns', createdAt: t(-200) },
    kou: { name: M.kou, role: 'PR', ...look(10, 0, 5, 9, 1), goal: '地元の新聞の一面に載る', wantJobs: ['広報'], kpis: [{ name: '掲載', target: 10, current: 3, unit: '件' }], facility: 'pr', createdAt: t(-90) },
    yui: { name: M.yui, role: '営業', ...look(3, 3, 8, 5, 5), goal: '47都道府県すべてにお客さんを作る', wantJobs: ['大手企業の営業'], kpis: [{ name: '受注', target: 10, current: 4, unit: '件' }], facility: 'sales', createdAt: t(-300) },
    riku: { name: M.riku, role: '営業', ...look(7, 1, 1, 11, 0), goal: '社長になる', wantJobs: ['新規開拓'], kpis: [{ name: '商談', target: 30, current: 18, unit: '件' }], facility: 'sales', createdAt: t(-120) },
    ren: { name: M.ren, role: 'エンジニア', ...look(11, 0, 9, 11, 1), goal: '自分の作ったアプリを家族が毎日使う', wantJobs: ['AI開発'], kpis: [{ name: 'リリース', target: 4, current: 2, unit: '本' }], facility: 'dev', createdAt: t(-350) },
    yuuki: { name: M.yuuki, role: 'エンジニア', ...look(9, 7, 2, 6, 3), goal: '世界中で使われるサービスを作る', wantJobs: ['インフラ'], kpis: [{ name: '不具合の修正', target: 30, current: 21, unit: '件' }], facility: 'dev', createdAt: t(-150) },
    sakura: { name: M.sakura, role: 'デザイナー（アプリ）', ...look(4, 8, 3, 0, 8), goal: '使いやすさで日本一になる', wantJobs: ['UIデザイン'], kpis: [{ name: '画面のデザイン', target: 15, current: 9, unit: '画面' }], facility: 'dev', createdAt: t(-60) },
    mio: { name: M.mio, role: 'バックオフィス', ...look(5, 4, 6, 8, 7), goal: '数字で会社を守れる人になる', wantJobs: ['経理', '人事'], kpis: [{ name: '月次の締め', target: 5, current: 5, unit: '日以内' }], facility: 'admin', createdAt: t(-250) }
  },
  departments: {
    mkt: { name: 'マーケ部', color: '#e05a9b', leader: 'haru', memberIds: ['haru', 'akari', 'kou'], kpis: [{ name: '問い合わせ', target: 100, current: 72, unit: '件' }], createdAt: 1 },
    sal: { name: '営業部', color: '#e8801a', leader: 'yui', memberIds: ['yui', 'riku'], kpis: [{ name: '受注', target: 12, current: 6, unit: '件' }], createdAt: 2 },
    dev: { name: '開発部', color: '#3d7be0', leader: 'ren', memberIds: ['ren', 'yuuki', 'sakura'], kpis: [{ name: 'リリース', target: 4, current: 1, unit: '本' }], createdAt: 3 },
    adm: { name: '管理部', color: '#3fa52c', leader: 'mio', memberIds: ['mio'], kpis: [{ name: '期限どおりの申告', target: 12, current: 11, unit: '件' }], createdAt: 4 }
  },
  facilities: {
    sns: { name: 'SNS', kind: 'studio', owner: 'haru', dept: 'mkt', kpis: [{ name: 'フォロワー', target: 10000, current: 6800, unit: '人' }], createdAt: 1 },
    pr: { name: 'PR', kind: 'office', owner: 'kou', dept: 'mkt', kpis: [{ name: '掲載', target: 10, current: 3, unit: '件' }], createdAt: 2 },
    sales: { name: '営業', kind: 'shop', owner: 'yui', dept: 'sal', kpis: [{ name: '商談', target: 30, current: 21, unit: '件' }], createdAt: 3 },
    dev: { name: 'アプリ開発', kind: 'lab', owner: 'ren', dept: 'dev', kpis: [{ name: 'リリース', target: 4, current: 1, unit: '本' }], createdAt: 4 },
    admin: { name: '経理', kind: 'cafe', owner: 'mio', dept: 'adm', kpis: [{ name: '月次の締め', target: 12, current: 11, unit: '回' }], createdAt: 5 }
  },
  projects: {
    camp: { name: '冬のキャンペーン', color: '#e05a9b', leader: 'haru', memberIds: ['haru', 'akari', 'kou', 'yui'], kpis: [{ name: '新しいお客さん', target: 5, current: 2, unit: '社' }], createdAt: 1 },
    app2: { name: '新アプリv2', color: '#3d7be0', leader: 'ren', memberIds: ['ren', 'yuuki', 'sakura', 'haru'], kpis: [{ name: '完成した画面', target: 12, current: 7, unit: '画面' }], createdAt: 2 },
    dx: { name: '商店街DX', color: '#e8801a', leader: 'yui', memberIds: ['yui', 'riku', 'sora', 'ren'], kpis: [{ name: '参加するお店', target: 30, current: 14, unit: '店' }], createdAt: 3 }
  },
  kgis: { sales: { name: '月の売上', unit: '円', current: 800000, targets: { 'シード': 1000000, 'プレA': 3000000, 'シリーズA': 10000000 }, createdAt: 1 } },
  tasks: {
    t1: { title: '投資家向けの資料を直す', assignee: 'sora', facility: 'pr', status: 'todo', kind: 'fund', points: 20, due: day(2), detail: '前回の面談で聞かれた、売上の伸びのグラフを足す', createdAt: t(-3) },
    t2: { title: '商店街の会長と打ち合わせ', assignee: 'sora', facility: 'sales', project: 'dx', status: 'todo', kind: 'sales', points: 10, due: day(5), createdAt: t(-2) },
    t3: { title: '冬のキャンペーン投稿', assignee: 'haru', facility: 'sns', project: 'camp', status: 'doing', kind: 'mkt', points: 10, due: day(1), createdAt: t(-2) },
    t4: { title: 'キャンペーンのバナー', assignee: 'akari', facility: 'sns', project: 'camp', status: 'doing', kind: 'mkt', points: 20, due: day(2), createdAt: t(-2) },
    t5: { title: '地元紙にプレスリリース', assignee: 'kou', facility: 'pr', project: 'camp', status: 'doing', kind: 'mkt', points: 20, due: day(3), createdAt: t(-1) },
    t6: { title: 'C社に見積もりを出す', assignee: 'yui', facility: 'sales', project: 'dx', status: 'doing', kind: 'sales', points: 20, due: day(1), createdAt: t(-1) },
    t7: { title: '駅前の10店舗に説明', assignee: 'riku', facility: 'sales', project: 'dx', status: 'doing', kind: 'sales', points: 30, due: day(4), createdAt: t(-2) },
    t8: { title: 'ログイン画面の改善', assignee: 'ren', facility: 'dev', project: 'app2', status: 'doing', kind: 'dev', points: 30, due: day(4), createdAt: t(-4) },
    t9: { title: 'サーバーの引っ越し', assignee: 'yuuki', facility: 'dev', project: 'app2', status: 'doing', kind: 'dev', points: 30, due: day(6), createdAt: t(-4) },
    t10: { title: 'お店の検索画面のデザイン', assignee: 'sakura', facility: 'dev', project: 'app2', status: 'doing', kind: 'dev', points: 20, due: day(3), createdAt: t(-3) },
    t11: { title: '先月の経費を締める', assignee: 'mio', facility: 'admin', status: 'done', kind: 'ops', points: 10, doneAt: now.getTime() - 3600e3, createdAt: t(-3) },
    t12: { title: 'フォロワー向けアンケート', assignee: 'haru', facility: 'sns', project: 'camp', status: 'done', kind: 'mkt', points: 10, doneAt: now.getTime() - 7200e3, createdAt: t(-2) },
    t13: { title: 'B社と打ち合わせ', assignee: 'yui', facility: 'sales', status: 'done', kind: 'sales', points: 10, doneAt: now.getTime() - 5400e3, createdAt: t(-1) },
    t14: { title: '年末調整の書類を集める', assignee: 'mio', facility: 'admin', status: 'todo', kind: 'ops', points: 10, due: day(7), createdAt: t(-1) }
  },
  deals: {
    d1: { company: '北の湯温泉', contact: '女将さん', amount: 150000, billing: 'monthly', stage: 'lead', prob: 10, closeMonth: ym(3), owner: 'yui', source: '展示会', createdAt: t(-10) },
    d2: { company: '港町ホテル', contact: '支配人', amount: 200000, billing: 'monthly', stage: 'lead', prob: 10, closeMonth: ym(2), owner: 'yui', source: '紹介', createdAt: t(-9) },
    d3: { company: '駅前ドラッグ', contact: '店長', amount: 250000, billing: 'monthly', stage: 'meet', prob: 30, closeMonth: ym(1), owner: 'yui', source: '問い合わせ', createdAt: t(-20) },
    d4: { company: '商店街連合会', contact: '会長', amount: 300000, billing: 'monthly', stage: 'propose', prob: 60, closeMonth: ym(0), owner: 'sora', source: '紹介', createdAt: t(-30) }
  },
  customers: {
    c1: { company: '丘の上カフェ', plan: 'スタンダード', monthly: 500000, start: day(-90), churned: false, createdAt: t(-90) },
    c2: { company: '川沿いベーカリー', plan: 'ライト', monthly: 300000, start: day(-40), churned: false, createdAt: t(-40) }
  },
  scrolls: {
    s1: { kind: 'deadline', name: '源泉所得税の納付', due: day(3), repeat: 'monthly', owner: 'mio', place: '経理フォルダ', doneKeys: [], createdAt: 1 },
    s2: { kind: 'contract', name: 'オフィス賃貸契約', party: '駅前ビル', ctype: '賃貸', start: day(-700), end: day(120), renew: 'auto', noticeDays: 90, amount: 250000, owner: 'mio', place: 'キャビネット', doneKeys: [], createdAt: 2 },
    s3: { kind: 'deadline', name: '法人税の申告', due: day(45), repeat: 'yearly', owner: 'mio', doneKeys: [], createdAt: 3 }
  },
  meetings: {
    g1: { title: '冬のキャンペーン会議', date: day(-1) + 'T10:00', project: 'camp', memberIds: ['sora', 'haru', 'akari', 'kou', 'yui'], visibility: 'all', agenda: '冬のキャンペーンの進め方', decisions: [{ text: 'キャンペーンは来週月曜から2週間', by: 'sora' }, { text: '予算は30万円まで', by: 'sora' }], actions: [{ text: '投稿の案を5本つくる', assignee: 'haru', due: day(3), taskId: '' }], createdBy: 'sora', createdAt: t(-1), at: t(-1) }
  },
  openings: { o1: { title: 'マーケター', type: '正社員', count: 1, status: 'open', dept: 'mkt', createdAt: 1 } },
  candidates: {
    k1: { name: '山田あおい', opening: 'o1', stage: 'apply', interviewers: [], resume: { current: '広告代理店', skills: 'SNS運用', motivation: '地域の魅力を発信したい' }, feedback: {}, createdAt: 1 },
    k2: { name: '佐藤ひかる', opening: 'o1', stage: 'iv', interviewers: ['haru'], next: day(2) + 'T15:00', resume: { current: 'メーカーの広報', skills: 'プレスリリース', motivation: '自分で企画したい' }, feedback: {}, createdAt: 2 },
    k3: { name: '鈴木つばさ', opening: 'o1', stage: 'final', interviewers: ['sora'], resume: { current: 'フリーランス', skills: '動画編集', motivation: 'チームで働きたい' }, feedback: {}, createdAt: 3 }
  },
  oneonones: {
    q1: { member: 'haru', by: 'sora', date: day(-8), talk: 'キャンペーンの不安', agreed: '週1で相談の時間をとる', createdAt: t(-8) },
    q2: { member: 'yui', by: 'sora', date: day(-50), talk: '営業の進め方', agreed: '大手向けの資料をつくる', createdAt: t(-50) }
  },
  bucket: { sora: { items: [{ text: 'オーロラを見る', done: false }, { text: '社員全員で旅行に行く', done: true, doneAt: t(-30) }] } },
  news: { n1: { text: '星野ゆいさんが「B社と打ち合わせ」を完了しました', at: now.getTime() - 5400e3 }, n2: { text: '会議「冬のキャンペーン会議」で決まったこと：キャンペーンは来週月曜から2週間', at: t(-1) } }
};
// デモ用：過去11か月の月末の数字（架空）
J.snapshots = {};
for (let i = 11; i >= 1; i--) {
  const d = new Date(now.getFullYear(), now.getMonth() - i + 1, 0), k = ymd(d), step = 11 - i;
  const raised = step >= 3 ? 40000000 : 0;
  J.snapshots[k] = { date: k, source: 'manual', at: d.getTime(), cash: 20000000 + raised - step * 2900000, revenue: 150000 + step * 60000, mrr: 100000 + step * 64000, burn: 3800000 + step * 200000, members: Math.min(10, 3 + Math.floor(step * 0.7)), customers: Math.floor(step / 5) + (step > 6 ? 1 : 0) };
  const r = (a0, a1) => Math.round((a0 + (a1 - a0) * step / 10 + Math.sin(step * 1.7) * 3) * 10) / 10;
  J.snapshots[k].kpi = { depts: [{ id: 'mkt', name: 'マーケ部', pct: r(30, 70) }, { id: 'sal', name: '営業部', pct: r(15, 48) }, ...(step >= 4 ? [{ id: 'dev', name: '開発部', pct: r(5, 24) }] : []), { id: 'adm', name: '管理部', pct: r(70, 92) }], facs: [{ id: 'sns', name: 'SNS', pct: r(35, 66) }, { id: 'pr', name: 'PR', pct: r(5, 28) }, { id: 'sales', name: '営業', pct: r(40, 68) }, { id: 'dev', name: 'アプリ開発', pct: r(0, 24) }], projects: step >= 6 ? [{ id: 'camp', name: '冬のキャンペーン', pct: r(-20, 40) }, { id: 'app2', name: '新アプリv2', pct: r(-30, 58) }, { id: 'dx', name: '商店街DX', pct: r(-10, 46) }].map(x => ({ ...x, pct: Math.max(0, x.pct) })) : [], kgis: [{ id: 'sales', name: '月の売上', pct: r(10, 78) }], people: [{ id: 'haru', name: M.haru, pct: r(30, 66) }, { id: 'yui', name: M.yui, pct: r(10, 38) }, { id: 'ren', name: M.ren, pct: r(20, 48) }] };
  const cats = [['広告費', 180000], ['外注費', 250000], ['交通費', 40000], ['会議費・交際費', 30000], ['消耗品', 15000]];
  J.expenses = J.expenses || {};
  cats.forEach(([c, base], ci) => { if ((step + ci) % 4 === 3) return; const amt = Math.round(base * (0.6 + ((step * 7 + ci * 3) % 10) / 10) / 1000) * 1000; const dd = k.slice(0, 8) + '15'; J.expenses['e' + step + '_' + ci] = { date: dd, month: k.slice(0, 7), cat: c, amount: amt, payee: 'デモ', payer: 'mio', facility: '', memo: '', createdAt: d.getTime() }; });
}
(async () => {
  const r = await fetch(base + '/api/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ companyName: '株式会社サンプルタウン', ownerName: M.sora, loginId: 'demo', password: 'demo12345', importJson: J }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.log('デモの町を作れませんでした：' + (j.error || r.status)); process.exit(1); }
  console.log('デモの町ができました（' + j.imported + '件）。ログインID：demo　パスワード：demo12345');
})();
