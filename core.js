/* ライブ席替え 本体（Google版から自動で作成） */
/**
 * ライブ席替え（Google Apps Script）
 *
 * 画面は2つ：
 *   ・先生用画面（URLの最後に ?mode=teacher）… 名簿・教室・こっそり設定・設定・座席表
 *   ・授業画面（電子黒板用）                   … 希望を聞く・席替え（ドキドキ演出つき）
 *
 * 【だれでもURLから使える】
 *   デプロイの設定：「次のユーザーとして実行」＝ウェブアプリにアクセスしているユーザー
 *                   「アクセスできるユーザー」＝学校のドメイン内の全員
 *   → 開いた先生のアカウントで動き、データはその先生のGoogleドライブに
 *     自動で作られる「席替えアプリのデータ」スプレッドシートに保存されます。
 *     ほかの先生のデータは見えません。
 *   ※ このスクリプトの持ち主の先生は、今までのスプレッドシートのデータをそのまま使います。
 */

const DATA_SHEET = 'データ（さわらないでください）';
const HISTORY_SHEET = '席替えの記録';
const MAX_TRY = 5000;          // 条件を満たす並びを探す回数
const TRY_MS = 8000;           // 探す時間の上限（ミリ秒）
// 離すペアの「離し方」：1〜4＝まわり○マスに入れない（1はとなり）
//   9＝すみとすみ（ななめ向かいにいちばん離す）、10＝左端と右端（左右にいちばん離す）、11＝一番前と一番後ろ（前後にいちばん離す）
const FAR = 9, FAR_LR = 10, FAR_FB = 11;
const isFar_ = lv => lv === FAR || lv === FAR_LR || lv === FAR_FB;
const LAYOUT_MAX = 20;         // 教室の大きさ（20行×20列まで。広い教室で、通路を入れても足りるように）
const DESK_POS = ['左', '真ん中', '右'];
const NAME_MODES = ['フルネーム', '苗字だけ', '名前だけ'];

/* ============================================================
 * 画面を開く
 * ========================================================== */
function doGet(e) {
  const mode = e && e.parameter ? e.parameter.mode : '';
  if (mode === 'teacher' || mode === 'board') {
    const teacher = mode === 'teacher';
    return HtmlService.createHtmlOutputFromFile(teacher ? 'Teacher' : 'Index')
      .setTitle(teacher ? 'ライブ席替え（準備・設定）' : 'ライブ席替え（本番）')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  // URLをそのまま開いたとき：トップ画面（先生用画面か授業画面かを選ぶ）
  return HtmlService.createHtmlOutput(homeHtml_())
    .setTitle('ライブ席替え')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** 授業画面のアイコン：黒板に貼ったスクリーンと、上から映す短焦点プロジェクター */
function boardIcon_(w, h) {
  return '<svg viewBox="0 0 120 100" width="' + w + '" height="' + h + '" style="vertical-align:middle" aria-hidden="true"><rect x="57" y="0" width="6" height="6" fill="#8a8f98"/><rect x="42" y="5" width="36" height="11" rx="3" fill="#4a5160"/><rect x="54" y="14" width="12" height="4" rx="2" fill="#9fd3ff"/><rect x="4" y="27" width="112" height="64" rx="4" fill="#2f6b4f" stroke="#b07a3c" stroke-width="4"/><rect x="19" y="31" width="82" height="50" rx="2" fill="#fff" stroke="#d8dde6" stroke-width="1.5"/><polygon points="55,17 65,17 101,40 19,40" fill="#ffe680" opacity=".55"/><rect x="49" y="35" width="22" height="5" rx="1.5" fill="#ffd27a"/><rect x="25" y="44" width="14" height="9" rx="2" fill="#ff8a5c"/><rect x="43" y="44" width="14" height="9" rx="2" fill="#6fa8ff"/><rect x="61" y="44" width="14" height="9" rx="2" fill="#7fd17f"/><rect x="79" y="44" width="14" height="9" rx="2" fill="#ffbf47"/><rect x="25" y="56" width="14" height="9" rx="2" fill="#6fa8ff"/><rect x="43" y="56" width="14" height="9" rx="2" fill="#7fd17f"/><rect x="61" y="56" width="14" height="9" rx="2" fill="#ffbf47"/><rect x="79" y="56" width="14" height="9" rx="2" fill="#ff8a5c"/><rect x="25" y="68" width="14" height="9" rx="2" fill="#7fd17f"/><rect x="43" y="68" width="14" height="9" rx="2" fill="#ffbf47"/><rect x="61" y="68" width="14" height="9" rx="2" fill="#ff8a5c"/><rect x="79" y="68" width="14" height="9" rx="2" fill="#6fa8ff"/><rect x="14" y="91" width="92" height="5" rx="2" fill="#b07a3c"/><rect x="30" y="88" width="10" height="3" rx="1" fill="#fff"/><rect x="44" y="88" width="8" height="3" rx="1" fill="#ffd84d"/></svg>';
}

/** 背景の絵を読む。name のファイル（TopBg.html など）に、画像を文字にしたもの「data:image/jpeg;base64,…」が入っている。なければ ''
 *  貼り付けるときに最初から入っていた文字が残っていたり、改行が入ったりしても読めるようにしておく */
function bgData_(name) {
  // 何度もファイルを読みに行くと、Google のサーバーが重いときにエラー（DEADLINE_EXCEEDED）が出やすいので、
  // 一度読んだら6時間おぼえておく（大きいので、9万字ずつに分けておぼえる）
  const cache = CacheService.getScriptCache();
  try {
    const head = cache.get('bg:' + name);
    if (head) {
      const n = Number(head);
      if (n === 0) return '';
      const keys = Array.from({ length: n }, (_, i) => 'bg:' + name + ':' + i);
      const got = cache.getAll(keys);
      if (keys.every(k => got[k] != null)) return keys.map(k => got[k]).join('');
    }
  } catch (e) {}
  let data = '';
  const names = [name, name + '.html', name.toLowerCase()];
  for (let i = 0; i < names.length && !data; i++) {
    try {
      const s = HtmlService.createHtmlOutputFromFile(names[i]).getContent();
      const m = s.match(/data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=\s]+/);
      if (m) data = m[0].replace(/\s+/g, '');
    } catch (e) {}
  }
  if (!data) return '';   // まだファイルがないときは、おぼえない（あとで作ったらすぐ出るように）
  try {
    const parts = {};
    const n = Math.ceil(data.length / 90000);
    for (let i = 0; i < n; i++) parts['bg:' + name + ':' + i] = data.slice(i * 90000, (i + 1) * 90000);
    parts['bg:' + name] = String(n);
    cache.putAll(parts, 21600);
  } catch (e) {}
  return data;
}
function topBg_() { return bgData_('TopBg'); }

/** 先生用画面・授業画面が、開いたあとに背景の絵を取りに来る（'teacher' → TeacherBg、'board' → BoardBg） */
function getBg(kind) {
  if (kind === 'teacher') return bgData_('TeacherBg');
  if (kind === 'board') return bgData_('BoardBg');
  return '';
}

/** 学校の椅子のアイコン（木の座面と背もたれ、銀色のパイプの脚） */
function schoolChair_(h) {
  return '<svg viewBox="0 0 64 80" height="' + h + '" style="vertical-align:-0.12em" aria-hidden="true">' +
    // うしろのパイプ（背もたれの支え）
    '<rect x="15" y="10" width="4" height="66" rx="2" fill="#9aa3ad"/><rect x="45" y="10" width="4" height="66" rx="2" fill="#9aa3ad"/>' +
    // 背もたれ（木）
    '<rect x="11" y="8" width="42" height="17" rx="4" fill="#e2a65e" stroke="#a9692a" stroke-width="2"/>' +
    '<rect x="15" y="12" width="34" height="3" rx="1.5" fill="#f3c98e"/>' +
    // 前の脚（パイプ）
    '<rect x="9" y="47" width="4" height="29" rx="2" fill="#b7bec7"/><rect x="51" y="47" width="4" height="29" rx="2" fill="#b7bec7"/>' +
    // 座面（木）
    '<path d="M6 41 h52 l-3 9 h-46 z" fill="#e2a65e" stroke="#a9692a" stroke-width="2" stroke-linejoin="round"/>' +
    '<rect x="10" y="43" width="44" height="2.5" rx="1.2" fill="#f3c98e"/>' +
    // 脚をつなぐ横のパイプ
    '<rect x="11" y="66" width="42" height="3" rx="1.5" fill="#9aa3ad"/>' +
    '</svg>';
}

/** トップ画面 */
function homeHtml_() {
  const u = getUrls_();
  const bg = topBg_();
  const card = (href, icon, title, sub, color, tint) =>
    '<a href="' + href + '" target="_top" class="card" style="border-color:' + color + ';--tint:' + tint + '">' +
    '<div class="icon">' + icon + '</div>' +
    '<div class="tx"><div class="t" style="color:' + color + '">' + title + '</div><div class="s">' + sub + '</div></div>' +
    '<div class="go" style="background:' + color + '">›</div></a>';
  // 大きさの単位：横長の画面では画面の高さ、細い画面では横はばに合わせる（細くしても形がくずれないように）
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>:root{--u:min(1vh,.5625vw)}' + (
    'html,body{margin:0;height:100%}' +
    // タイトルは上の壁のあたり、カードは黒板の下半分のあたりに来るように
    'body{display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:3.5vh;min-height:100vh;box-sizing:border-box;padding:7vh 0 4vh;' +
    'font-family:"Hiragino Sans","Noto Sans JP","Meiryo",sans-serif;color:#222;' +
    (bg ? 'background:#f3ead8 url(' + bg + ') center/cover no-repeat;' : 'background:#f3f6fb;') + '}' +
    // タイトル（白いふちで、背景の上でも読みやすく）
    '.title{text-align:center}' +
    'h1{font-size:12.5vh;margin:0;line-height:1.15;color:#163a6b;letter-spacing:.06em;' +
    'text-shadow:0 0 .6vh #fff,0 0 1.2vh #fff,0 0 2.4vh rgba(255,255,255,.95),0 0 4vh rgba(255,255,255,.9)}' +
    'h1 .chair{display:inline-block;filter:drop-shadow(0 0 .8vh #fff) drop-shadow(0 0 1.6vh rgba(255,255,255,.9))}' +
    '.catch{display:inline-block;margin-top:1.2vh;font-size:3.4vh;font-weight:bold;color:#163a6b;' +
    'background:rgba(255,255,255,.82);border-radius:99px;padding:.6vh 2.4vw;box-shadow:0 .4vh 1.6vh rgba(0,0,0,.08)}' +
    '.catch b{color:#e8590c}' +
    '.row{display:flex;gap:3vw;flex-wrap:wrap;justify-content:center;margin-top:13vh}' +
    // 押せるカード（少しすけた白）
    '.card{position:relative;display:flex;align-items:center;gap:1.8vw;width:38vw;min-width:300px;min-height:26vh;box-sizing:border-box;' +
    'padding:4vh 2.2vw;background:linear-gradient(135deg,rgba(255,255,255,.95),var(--tint));' +
    'backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);' +
    'border:.6vh solid;border-radius:3vh;text-decoration:none;color:inherit;' +
    'box-shadow:0 1.2vh 3.6vh rgba(0,0,0,.18);transition:transform .15s,box-shadow .15s}' +
    '.card:hover{transform:translateY(-.8vh);box-shadow:0 2vh 4.4vh rgba(0,0,0,.22)}' +
    '.icon{font-size:14vh;line-height:1;flex:none}' +
    '.tx{flex:1;min-width:0}.t{font-size:5.4vh;font-weight:bold;margin:0 0 1.6vh;white-space:nowrap}' +
    '.s{font-size:2.5vh;color:#444;line-height:1.7;white-space:nowrap}' +
    '.go{flex:none;width:7vh;height:7vh;border-radius:50%;color:#fff;font-size:5.6vh;line-height:6.4vh;text-align:center;font-weight:bold}' +
    '.hint{margin-top:1.5vh;color:#333;font-size:2.6vh;text-align:center;line-height:1.6;background:rgba(255,255,255,.88);' +
    'border-radius:99px;padding:1vh 2.6vw;box-shadow:0 .4vh 1.6vh rgba(0,0,0,.1)}'
    ).replace(/(\d*\.?\d+)vh/g, (m, n) => n === '100' ? m : 'calc(' + n + '*var(--u))') +
    '</style></head><body>' +
    '<div class="title"><h1><span class="chair">' + schoolChair_('1.1em') + '</span> ライブ席替え</h1>' +
    '<div class="catch">ドキドキの発表を、<b>みんなでライブで！</b></div></div>' +
    '<div class="row">' +
    card(u.teacher, '⚙️', '準備・設定', '名簿や教室の登録<br>座席表の印刷', '#2f6fd6', 'rgba(220,234,255,.92)') +
    card(u.board, boardIcon_('1.21em', '1em'), '本番', '電子黒板で、生徒と一緒に<br>希望を聞いて席替え', '#ff6b3d', 'rgba(255,232,218,.92)') +
    '</div>' +
    '<div class="hint pwaHint">📲 この画面で「ホーム画面に追加」（パソコンのChrome・Edgeでは「アプリをインストール」）をすると、アプリとして使えます。</div>' +
    '</body></html>';
}

/** スプレッドシートのメニュー */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('席替え')
    .addItem('ライブ席替えを開く', 'showAppLinks')
    .addItem('アプリのURLを登録しなおす', 'registerUrl')
    .addSeparator()
    .addItem('このスプレッドシートのデータをアプリで使う', 'useThisBook')
    .addToUi();
}

/** 今開いているスプレッドシートを、この先生のデータの保存先にする（今までのデータを引き継ぐとき） */
function useThisBook() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss.getSheetByName(DATA_SHEET)) {
    ui.alert('このスプレッドシートには、ライブ席替えのデータがありません。');
    return;
  }
  PropertiesService.getUserProperties().setProperty(bookKey_(), ss.getId());
  ui.alert('このスプレッドシートのデータを、アプリで使うようにしました。\nアプリの画面を再読み込みしてください。');
}

/**
 * アプリのURL
 *   ScriptApp.getService().getUrl() は、実際のURLとちがうものを返すことがあるため、
 *   「デプロイを管理」に出ているURLを先生に1回だけ貼り付けてもらい、保存して使う
 */
function savedUrl_() {
  return PropertiesService.getScriptProperties().getProperty('APP_URL') || '';
}

function registerUrl() {
  const ui = SpreadsheetApp.getUi();
  const res = ui.prompt('アプリのURLを登録',
    'Apps Scriptの「デプロイ」→「デプロイを管理」を開き、\n' +
    '「ウェブアプリ」のURL（最後が /exec）をコピーして、ここに貼り付けてください。',
    ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return false;
  const url = res.getResponseText().trim().replace(/\?.*$/, '');
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) {
    ui.alert('URLの形がちがうようです。\n「https://script.google.com/」で始まり、「/exec」で終わるURLを貼り付けてください。');
    return false;
  }
  PropertiesService.getScriptProperties().setProperty('APP_URL', url);
  return true;
}

function showAppLinks() {
  if (!savedUrl_() && !registerUrl()) return;
  const url = savedUrl_();
  const style = 'font-family:sans-serif;font-size:15px;line-height:1.8';
  const html = '<div style="' + style + '">' +
    '<p><a href="' + url + '?mode=teacher" target="_blank" style="font-size:20px">⚙️ 準備・設定を開く</a><br>' +
    '名簿・教室・こっそり設定をする画面です（生徒に見せないでください）</p>' +
    '<p><a href="' + url + '?mode=board" target="_blank" style="font-size:20px">' + boardIcon_('30', '25') + ' 本番を開く（電子黒板用）</a><br>' +
    '生徒に見せる画面です</p>' +
    '<p style="color:#666;font-size:13px">開いた画面をブックマークしておくと、次からはスプレッドシートを開かなくても使えます。<br>' +
    '開けないときは、メニューの「アプリのURLを登録しなおす」をためしてください。</p></div>';
  SpreadsheetApp.getUi().showModalDialog(
    HtmlService.createHtmlOutput(html).setWidth(480).setHeight(300), 'ライブ席替え');
}

function getUrls_() {
  const url = savedUrl_() || ScriptApp.getService().getUrl() || '';
  return { home: url, teacher: url + '?mode=teacher', board: url + '?mode=board' };
}

/* ============================================================
 * データの保存（スプレッドシートの隠しシートに JSON で保存）
 * ========================================================== */
/**
 * 開いている先生専用の保存先（スプレッドシート）を返す
 *   1回目：持ち主の先生なら今までのスプレッドシート、ほかの先生なら新しく自分のドライブに作る
 *   2回目から：その先生のアカウントに記録したIDで開く
 */
let book_ = null;
/** 今アプリを開いている先生のメールアドレス（先生を見分けるのに使う） */
function me_() {
  let m = '';
  try { m = Session.getActiveUser().getEmail(); } catch (e) {}
  if (!m) { try { m = Session.getEffectiveUser().getEmail(); } catch (e) {} }
  return String(m || 'unknown').toLowerCase();
}
function bookKey_() { return 'DATA_BOOK:' + me_(); }
/** このスプレッドシートが、今の先生のものか（ほかの先生のものなら使わない） */
function ownedByMe_(ss) {
  try {
    const o = ss.getOwner();
    if (!o) return true;                 // 共有ドライブなど、持ち主がわからないとき
    return String(o.getEmail()).toLowerCase() === me_();
  } catch (e) { return false; }
}
function newBook_() {
  const b = SpreadsheetApp.create('席替えアプリのデータ（さわらないでください）');
  const first = b.getSheets()[0];
  first.setName(HISTORY_SHEET);
  first.appendRow(['日時', 'クラス', '教室', '番号', '氏名', '行', '列']);
  first.setFrozenRows(1);
  return b;
}
/** ほかの先生と同じ保存先を使っていたときは、今の中身をコピーして、自分専用の保存先に引っこす */
function copyData_(from, to) {
  try {
    const src = from.getSheetByName(DATA_SHEET);
    if (!src || src.getLastRow() < 1) return;
    const v = src.getRange(1, 1, src.getLastRow(), 3).getValues();
    let sh = to.getSheetByName(DATA_SHEET) || to.insertSheet(DATA_SHEET);
    sh.getRange('A:C').setNumberFormat('@');
    sh.getRange(1, 1, v.length, 3).setValues(v);
    sh.hideSheet();
  } catch (e) {}
}
/**
 * 開いている先生専用の保存先（スプレッドシート）を返す
 *   同じURLでも、先生（Googleアカウント）ごとに別々の保存先を使う
 */
function book_get_() {
  if (book_) return book_;
  const up = PropertiesService.getUserProperties();
  const key = bookKey_();
  const id = up.getProperty(key);
  if (id) {
    try { book_ = SpreadsheetApp.openById(id); return book_; } catch (e) { /* 消されていたら作りなおす */ }
  }
  // 前の版の保存先・このスクリプトのスプレッドシートは、自分のものなら引き継ぐ
  let shared = null;
  const cands = [];
  const legacy = up.getProperty('DATA_BOOK');
  if (legacy) { try { cands.push(SpreadsheetApp.openById(legacy)); } catch (e) {} }
  try { const ss = SpreadsheetApp.getActiveSpreadsheet(); if (ss) cands.push(ss); } catch (e) {}
  for (const c of cands) {
    if (!c.getSheetByName(DATA_SHEET)) continue;
    if (ownedByMe_(c)) { book_ = c; break; }
    if (!shared) shared = c;   // ほかの先生のもの → 使わずに中身だけコピーする
  }
  if (!book_) {
    book_ = newBook_();
    if (shared) copyData_(shared, book_);
  }
  up.setProperty(key, book_.getId());
  return book_;
}

function dataSheet_() {
  const ss = book_get_();
  let sh = ss.getSheetByName(DATA_SHEET);
  if (!sh) {
    sh = ss.insertSheet(DATA_SHEET);
    sh.getRange(1, 1, 1, 3).setValues([['種類', 'ID', '中身（自動で書きこまれます）']]);
    sh.getRange('A:C').setNumberFormat('@');
    sh.hideSheet();
  }
  return sh;
}

/* ---- 読みこみを速くするため、データ（クラス・教室）を Google のサーバーにおぼえさせておく ----
 * 毎回スプレッドシートを開いて読むと1秒前後かかるので、一度読んだらおぼえておき、次からはそれを使う。
 * 書きこむとき（writeObj_ / deleteObj_）は、スプレッドシートに書いたうえで、おぼえている内容も同じように直す。
 * 先生ごとに別々におぼえる（getUserCache）。6時間たつと忘れて、またスプレッドシートから読む。
 */
const STORE_TTL = 21600;
function storeKey_() {
  const id = PropertiesService.getUserProperties().getProperty(bookKey_()) || 'none';
  return 'store:' + me_() + ':' + id;
}
function storeCacheGet_() {
  try {
    const c = CacheService.getUserCache(), k = storeKey_();
    const head = c.get(k);
    if (!head) return null;
    const n = Number(head);
    const keys = Array.from({ length: n }, (_, i) => k + ':' + i);
    const got = c.getAll(keys);
    if (!keys.every(x => got[x] != null)) return null;
    return JSON.parse(keys.map(x => got[x]).join(''));
  } catch (e) { return null; }
}
function storeCachePut_(store) {
  try {
    const c = CacheService.getUserCache(), k = storeKey_();
    const s = JSON.stringify(store);
    const n = Math.ceil(s.length / 90000) || 1;
    const parts = {};
    for (let i = 0; i < n; i++) parts[k + ':' + i] = s.slice(i * 90000, (i + 1) * 90000);
    c.putAll(parts, STORE_TTL);
    c.put(k, String(n), STORE_TTL);   // 中身を全部入れてから「何個に分けたか」を入れる
  } catch (e) {
    try { CacheService.getUserCache().remove(storeKey_()); } catch (e2) {}
  }
}
function storeCacheDrop_() {
  try { CacheService.getUserCache().remove(storeKey_()); } catch (e) {}
}

function readStore_() {
  const cached = storeCacheGet_();
  if (cached && cached.class && cached.room && cached.meta) return cached;
  const sh = dataSheet_();
  const store = { class: {}, room: {}, meta: {} };
  if (sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(r => {
      const type = String(r[0]);
      if (!store[type]) return;
      try { store[type][String(r[1])] = JSON.parse(r[2]); } catch (e) { /* こわれた行はとばす */ }
    });
  }
  storeCachePut_(store);
  return store;
}

// おぼえている内容を、書きこみに合わせて直す（おぼえていなければ何もしない。次に読むときにスプレッドシートから読む）
function storeCacheApply_(type, id, obj) {
  const st = storeCacheGet_();
  if (!st || !st[type]) { storeCacheDrop_(); return; }
  if (obj === undefined) delete st[type][id];
  else st[type][id] = JSON.parse(JSON.stringify(obj));
  storeCachePut_(st);
}

function writeObj_(type, id, obj) {
  const sh = dataSheet_();
  const json = JSON.stringify(obj);
  if (json.length > 49000) throw new Error('データが大きすぎて保存できません。');
  const last = sh.getLastRow();
  let done = false;
  if (last >= 2) {
    const keys = sh.getRange(2, 1, last - 1, 2).getValues();
    for (let i = 0; i < keys.length; i++) {
      if (String(keys[i][0]) === type && String(keys[i][1]) === id) {
        sh.getRange(i + 2, 3).setValue(json);
        done = true;
        break;
      }
    }
  }
  if (!done) sh.appendRow([type, id, json]);
  storeCacheApply_(type, String(id), obj);
}

function deleteObj_(type, id) {
  const sh = dataSheet_();
  const last = sh.getLastRow();
  if (last >= 2) {
    const keys = sh.getRange(2, 1, last - 1, 2).getValues();
    for (let i = keys.length - 1; i >= 0; i--) {
      if (String(keys[i][0]) === type && String(keys[i][1]) === id) sh.deleteRow(i + 2);
    }
  }
  storeCacheApply_(type, String(id), undefined);
}

function newId_() {
  return Utilities.getUuid().replace(/-/g, '').slice(0, 10);
}

function withLock_(fn) {
  const lock = LockService.getUserLock();   // 先生ごとのデータなので、先生ごとに順番待ち
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

/* ---------- 初期値と、データの点検 ---------- */
function defaultClass_(name, roomId) {
  return {
    name: name,
    roomId: roomId || '',
    students: [],          // { id, kumi(組。なくてもよい), no, name, kana(ふりがな), sex('M'/'F'), front(こっそり前方：前から何行目まで), fixR, fixC(こっそり固定) }
    apart: [],             // [[id, id], …] こっそり離す組
    buddy: [],             // [{ id, with: [id, …] }, …] こっそりペア（id の生徒のペアの相手を、with のだれかにする）
    prefs: {},             // みんなの希望 { id: {type:'前'|'後ろ'|'左'|'右'|'固定', r, c} }
    last: {},              // 前回の席 { id: '行-列' }
    result: null,          // 最新の席替えの結果
    sample: false,         // true＝見本の名前（架空の生徒）が入っている
    settings: { frontN: 2, backN: 2, leftN: 1, rightN: 1, diagonal: true, avoidSame: true, nameMode: '苗字だけ' },
  };
}

/* ---------- 見本の生徒（はじめて開いたときに、すぐ試せるように） ---------- */
// 番号・氏名・ふりがな・性別。同じ苗字（佐藤・鈴木）も入れて、名前の出し方を試せるようにしている
const SAMPLE_STUDENTS = [
  '青木 陽斗,あおき はると,M', '石川 結衣,いしかわ ゆい,F', '井上 蓮,いのうえ れん,M', '上田 美咲,うえだ みさき,F',
  '遠藤 大翔,えんどう ひろと,M', '大野 莉子,おおの りこ,F', '岡田 湊,おかだ みなと,M', '加藤 さくら,かとう さくら,F',
  '木村 悠真,きむら ゆうま,M', '小林 葵,こばやし あおい,F', '斎藤 颯太,さいとう そうた,M', '佐藤 陽菜,さとう ひな,F',
  '佐藤 優斗,さとう ゆうと,M', '清水 心春,しみず こはる,F', '杉山 樹,すぎやま いつき,M', '鈴木 結菜,すずき ゆいな,F',
  '鈴木 陸,すずき りく,M', '高橋 芽依,たかはし めい,F', '田中 蒼,たなか あお,M', '中村 杏奈,なかむら あんな,F',
  '西田 翔,にしだ しょう,M', '野口 彩花,のぐち あやか,F', '橋本 拓海,はしもと たくみ,M', '林 七海,はやし ななみ,F',
  '藤井 健太,ふじい けんた,M', '堀 千尋,ほり ちひろ,F', '前田 春樹,まえだ はるき,M', '松本 美月,まつもと みづき,F',
  '三浦 隼人,みうら はやと,M', '村上 紗希,むらかみ さき,F', '森 大和,もり やまと,M', '山口 花音,やまぐち かのん,F',
  '山本 翼,やまもと つばさ,M', '吉田 凛,よしだ りん,F', '渡辺 晴,わたなべ はる,M',
];
// 見本の生徒。名前の後ろに「(ｻﾝﾌﾟﾙ)」を付けて、本物の生徒でないことがすぐ分かるようにする
// n を渡すと、その人数だけ（教室の机の数に合わせるため。最大35人）
function sampleStudents_(n) {
  const list = n > 0 ? SAMPLE_STUDENTS.slice(0, n) : SAMPLE_STUDENTS;
  return list.map((line, i) => {
    const a = line.split(',');
    return { id: newId_(), no: String(i + 1), name: a[0] + '(ｻﾝﾌﾟﾙ)', kana: a[1], sex: a[2], front: 0, fixR: 0, fixC: 0 };
  });
}
// その教室の机の数（見本の人数を合わせるため）
function deskCount_(room) {
  return room && room.desks ? room.desks.length : 0;
}
// 見本の教室：6列×6行から、いちばん後ろの左はしを1つあけた35席
function sampleRoom_() {
  const room = defaultRoom_('見本の教室（35席）');
  room.desks = room.desks.filter(k => k !== '6-1');
  return room;
}

function defaultRoom_(name) {
  const desks = [];
  for (let r = 1; r <= 6; r++) for (let c = 1; c <= 6; c++) desks.push(r + '-' + c);
  return { name: name, rows: 6, cols: 6, desks: desks, deskPos: '左' };
}

const clampInt_ = (v, lo, hi, def) => {
  const n = Math.floor(Number(v));
  return isNaN(n) ? def : Math.min(Math.max(n, lo), hi);
};

const PRINT_KANA = ['ひらがな', 'カタカナ', 'ローマ字', 'なし'];
const PRINT_PAPER = ['A4', 'B4', 'A3'];
// 組と番号をまとめた見出し（「A」「1組」→「A-12」「1-12」。組がなければ番号だけ）
function noLabel_(kumi, no) {
  const k = String(kumi || '').replace(/組$/, '');
  return k ? k + '-' + no : String(no);
}
// 印刷の設定（本番の画面からの印刷でも同じにするため）
function printOpt_(st) {
  st = st || {};
  return {
    name: NAME_MODES.indexOf(st.printName) >= 0 ? st.printName : 'フルネーム',
    kana: PRINT_KANA.indexOf(st.printKana) >= 0 ? st.printKana : 'ひらがな',
    roma: st.printRoma === true,
    role: st.printRole !== false,
    paper: PRINT_PAPER.indexOf(st.printPaper) >= 0 ? st.printPaper : 'A4',
    size: ['大', '中', '小'].indexOf(st.printSize) >= 0 ? st.printSize : '中',
  };
}

function cleanClass_(c, stored) {
  const out = defaultClass_(String(c.name || '').trim() || 'クラス', String(c.roomId || ''));
  const seen = new Set();
  out.students = (c.students || []).map(s => ({
    id: String(s.id || newId_()),
    kumi: String(s.kumi == null ? '' : s.kumi).normalize('NFKC').trim().replace(/組$/, '').slice(0, 20),   // 組（合同の授業で、いくつかの組の生徒が入るとき）
    no: String(s.no == null ? '' : s.no).normalize('NFKC').trim(),
    name: String(s.name || '').replace(/\s+/g, ' ').trim(),
    kana: String(s.kana || '').replace(/\s+/g, ' ').trim(),
    roma: String(s.roma || '').normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 40),   // 印刷のローマ字（空なら、ふりがなから自動）
    role: String(s.role || '').replace(/\s+/g, '').trim().slice(0, 6),   // 役割（室長・副室長・学級委員 など。印刷の札に出す）
    sex: s.sex === 'M' || s.sex === 'F' ? s.sex : '',
    front: clampInt_(s.front, 0, LAYOUT_MAX, 0),
    fixR: clampInt_(s.fixR, 0, LAYOUT_MAX, 0),
    fixC: clampInt_(s.fixC, 0, LAYOUT_MAX, 0),
    side: clampInt_(s.side, -LAYOUT_MAX, LAYOUT_MAX, 0),   // こっそり左右：+N＝左からN列目まで、−N＝右からN列目まで
  })).filter(s => (s.no || s.name) && !seen.has(s.id) && seen.add(s.id));
  const ids = new Set(out.students.map(s => s.id));
  out.apart = (c.apart || [])
    .map(p => [String(p[0]), String(p[1]), isFar_(Number(p[2])) ? Number(p[2]) : clampInt_(p[2], 1, 4, 1)])
    .filter(p => p[0] !== p[1] && ids.has(p[0]) && ids.has(p[1]));
  const bseen = new Set();
  out.buddy = (c.buddy || [])
    .map(b => ({ id: String(b.id), with: Array.from(new Set((b.with || []).map(String))).filter(w => w !== String(b.id) && ids.has(w)) }))
    .filter(b => ids.has(b.id) && b.with.length && !bseen.has(b.id) && bseen.add(b.id));
  const st = c.settings || {};
  out.settings = {
    frontN: clampInt_(st.frontN, 1, LAYOUT_MAX, 2),
    backN: clampInt_(st.backN, 1, LAYOUT_MAX, 2),
    leftN: clampInt_(st.leftN, 1, LAYOUT_MAX, 1),     // 左の列エリア：黒板に向かって左から何列目まで
    rightN: clampInt_(st.rightN, 1, LAYOUT_MAX, 1),   // 右の列エリア：右から何列目まで
    diagonal: st.diagonal !== false,                            // ななめも「となり」（最初はオン）
    avoidSame: st.avoidSame !== false,
    nameMode: NAME_MODES.indexOf(st.nameMode) >= 0 ? st.nameMode : '苗字だけ',
    sexMark: ['MF', '男女', 'なし'].indexOf(st.sexMark) >= 0 ? st.sexMark : 'MF',   // 印刷の性別の書き方（M・F／男・女／出さない）
    printHead: typeof st.printHead === 'string' ? st.printHead.replace(/[^CDW]/g, '') : 'CDW',   // 印刷の見出しに入れるもの（C=クラス名、D=日付、W=「席替え」の文字）
    printName: NAME_MODES.indexOf(st.printName) >= 0 ? st.printName : 'フルネーム',       // 印刷の名前（フルネーム／苗字だけ／名前だけ）
    printKana: PRINT_KANA.indexOf(st.printKana) >= 0 ? st.printKana : 'ひらがな',        // 印刷のふりがな（ひらがな／カタカナ／ローマ字／なし）
    printRoma: st.printRoma === true,                                                   // 印刷の名前を、漢字なしのローマ字だけにする
    printRole: st.printRole !== false,                                                  // 印刷に役割の札を出す（はじめは出す）
    printPaper: PRINT_PAPER.indexOf(st.printPaper) >= 0 ? st.printPaper : 'A4',         // 印刷の紙（A4／B4／A3）
    printSize: ['大', '中', '小'].indexOf(st.printSize) >= 0 ? st.printSize : '中',      // 印刷の文字の大きさ（中＝自動）
    speed: Math.min(2, Math.max(0.5, Number(st.speed) || 1)),   // 発表スピード（0.5＝ゆっくり 〜 2＝はやい）
    dondenMin: clampInt_(st.dondenMin, 0, 5, 0),                // 入れかえチャンスの回数（最少）
    bigRate: st.bigRate == null && st.bigOn === false ? 0 : clampInt_(st.bigRate, 0, 100, 50),   // 大どんでん返しが出る確率（％、0〜100）
    // ②テンポよくでの大どんでん返しの確率（％、0〜100。0なら出ない。はじめは50）。前の「②でも出す」の設定は、③と同じ確率として引きつぐ
    bigRate2: st.bigRate2 != null ? clampInt_(st.bigRate2, 0, 100, 50)
      : st.big2 === true ? (st.bigRate == null && st.bigOn === false ? 0 : clampInt_(st.bigRate, 0, 100, 50)) : 50,
    fakeRate: clampInt_(st.fakeRate, 0, 100, 25),              // ③のフェイントが出る確率（％）
    fakeFarRate: clampInt_(st.fakeFarRate, 0, 100, 50),        // そのうち「ちがう席まで行く」の割合（％）。残りは「途中で引き返す」
    dondenMax: Math.max(clampInt_(st.dondenMin, 0, 5, 0), clampInt_(st.dondenMax, 0, 5, 5)),   // （最多）
    chanceFrom: clampInt_(st.chanceFrom, 10, 90, 33),   // 入れかえチャンスが始まるタイミング（全体の何％が発表されてから）
    bigFrom: clampInt_(st.bigFrom, 10, 90, 67),         // 大どんでん返しが始まるタイミング（同じく％）
    bigLate: st.bigLate !== false,                      // 大どんでん返しを、後ろになるほど出やすくする（最初はオン）
    bigEndRate: clampInt_(st.bigEndRate, 0, 100, 50),   // 大どんでん返しのうち「席替え完了！」のあとに出る割合（％）
    bigFakeRate: clampInt_(st.bigFakeRate, 0, 100, 10), // ニセの大どんでん返し（フリーズ→真っ暗→何も起きずに再開）が出る確率（％）。本物とは別のくじ
    order: cleanOrder_(st.order),                       // 出席番号順の並べ方（はじめの席・向き・折り返し・通路での区切り・組ごとのエリア）
  };
  // みんなの希望・前回の席・結果は、先生用画面からは書きかえない（保存されているものを使う）
  const base = stored || c;
  out.prefs = {};
  Object.keys(base.prefs || {}).forEach(id => { if (ids.has(id)) out.prefs[id] = base.prefs[id]; });
  out.last = base.last || {};
  out.result = base.result || null;
  out.sample = c.sample === true && out.students.length > 0;
  return out;
}

function classWarnings_(cls) {
  const w = [];
  const nos = {};
  cls.students.forEach(s => {
    const k = (s.kumi ? s.kumi + '組の' : '') + '番号「' + s.no + '」';
    if (!s.no) w.push('「' + (s.name || '名前なし') + '」さんの番号が空です。');
    else if (nos[(s.kumi || '') + '|' + s.no]) w.push(k + 'が2人います。');
    nos[(s.kumi || '') + '|' + s.no] = true;
    if (!s.name) w.push(k + 'の名前が空です。');
  });
  return w;
}

function cleanRoom_(r) {
  const rows = clampInt_(r.rows, 1, LAYOUT_MAX, 6);
  const cols = clampInt_(r.cols, 1, LAYOUT_MAX, 6);
  const desks = Array.from(new Set((r.desks || []).map(String))).filter(k => {
    const a = k.split('-').map(Number);
    return a[0] >= 1 && a[0] <= rows && a[1] >= 1 && a[1] <= cols;
  });
  return {
    name: String(r.name || '').trim() || '教室',
    rows: rows,
    cols: cols,
    desks: desks,
    deskPos: DESK_POS.indexOf(r.deskPos) >= 0 ? r.deskPos : '左',
  };
}

function listOf_(map) {
  return Object.keys(map).map(id => ({ id: id, name: map[id].name }));
}

/* ============================================================
 * 先生用画面から呼ばれる関数（こっそり設定もふくむ）
 * ========================================================== */
function tInit() {
  return withLock_(() => {
    const st = readStore_();
    // はじめて開いたとき：見本の教室（35席）と、見本の生徒35人が入ったクラスを作る（すぐ試せるように）
    if (!Object.keys(st.room).length) {
      const id = newId_();
      st.room[id] = sampleRoom_();
      writeObj_('room', id, st.room[id]);
    }
    if (!Object.keys(st.class).length) {
      const id = newId_();
      st.class[id] = defaultClass_('見本のクラス', Object.keys(st.room)[0]);
      st.class[id].students = sampleStudents_();
      st.class[id].sample = true;
      writeObj_('class', id, st.class[id]);
    }
    // 教室は「1クラスに1つ」。前の版で、いくつかのクラスが同じ教室を使っていたら、コピーして分ける
    const used = {};
    Object.keys(st.class).forEach(cid => {
      const c = st.class[cid];
      if (st.room[c.roomId] && !used[c.roomId]) { used[c.roomId] = true; return; }
      const room = st.room[c.roomId] ? JSON.parse(JSON.stringify(st.room[c.roomId])) : sampleRoom_();
      room.name = c.name + 'の教室';
      const rid = newId_();
      st.room[rid] = room;
      writeObj_('room', rid, room);
      // 最新の座席表も、分けた教室（同じ机の配置）を指すようにする（あとで元の教室が変わっても、図がくずれないように）
      if (c.result && c.result.roomId === c.roomId) c.result.roomId = rid;
      c.roomId = rid;
      writeObj_('class', cid, c);
      used[rid] = true;
    });
    const cur = st.meta.current && st.class[st.meta.current.classId] ? st.meta.current.classId : Object.keys(st.class)[0];
    return { classes: listOf_(st.class), rooms: st.room, current: cur, urls: getUrls_() };
  });
}

function tGetClass(id) {
  const st = readStore_();
  if (!st.class[id]) throw new Error('クラスが見つかりません。');
  return st.class[id];
}

function tSaveClass(id, c) {
  return withLock_(() => {
    const st = readStore_();
    if (!st.class[id]) throw new Error('クラスが見つかりません。');
    const cls = cleanClass_(c, st.class[id]);
    writeObj_('class', id, cls);
    return { warnings: classWarnings_(cls), classes: listOf_(Object.assign(st.class, { [id]: cls })) };
  });
}

// 新しいクラスを作る。クラスごとに机の配置がちがうので、教室もそのクラス専用のものを作る
//   教室：いま開いているクラスの教室をコピーして「（クラス名）の教室」にする（なければ見本の教室）
//   設定：いま開いているクラスの設定を引きつぐ（あとでクラスごとに変えられる）
//   名簿：すぐ試せるように、見本の生徒を机の数だけ入れる（最大35人）
function tCreateClass(name, fromId) {
  return withLock_(() => {
    const st = readStore_();
    const id = newId_();
    const cname = String(name || '').trim() || '新しいクラス';
    const from = st.class[fromId];
    const base = from && st.room[from.roomId] ? st.room[from.roomId] : sampleRoom_();
    const room = JSON.parse(JSON.stringify(base));
    room.name = cname + 'の教室';
    const roomId = newId_();
    writeObj_('room', roomId, room);
    const c = defaultClass_(cname, roomId);
    if (from && from.settings) c.settings = JSON.parse(JSON.stringify(from.settings));
    c.students = sampleStudents_(deskCount_(room));
    c.sample = true;
    writeObj_('class', id, c);
    return { id: id, roomId: roomId, room: room };
  });
}

// クラスを消す。最後の1つを消したときは、はじめの状態（見本の生徒が入った「見本のクラス」）にもどす
function tDeleteClass(id) {
  return withLock_(() => {
    const st = readStore_();
    const oldRoom = (st.class[id] || {}).roomId;
    // 教室は「1クラスに1つ」なので、クラスと一緒に、そのクラスの教室も消す（ほかのクラスが使っていなければ）
    const dropRoom = () => {
      if (oldRoom && st.room[oldRoom] && !Object.keys(st.class).some(k => k !== id && st.class[k].roomId === oldRoom)) {
        deleteObj_('room', oldRoom);
        delete st.room[oldRoom];
      }
    };
    if (Object.keys(st.class).length > 1) {
      deleteObj_('class', id);
      dropRoom();
      return { id: '', reset: false };
    }
    // 教室も、はじめの「見本の教室（35席）」を新しく作る
    dropRoom();
    const sample = sampleRoom_();
    const roomId = newId_();
    writeObj_('room', roomId, sample);
    const c = defaultClass_('見本のクラス', roomId);
    c.students = sampleStudents_();
    c.sample = true;
    writeObj_('class', id, c);
    return { id: id, reset: true, roomId: roomId, room: st.room[roomId] || sample };
  });
}

function tClearPrefs(id) {
  return withLock_(() => {
    const st = readStore_();
    if (!st.class[id]) throw new Error('クラスが見つかりません。');
    st.class[id].prefs = {};
    writeObj_('class', id, st.class[id]);
    return true;
  });
}

function tSetCurrent(classId) {
  withLock_(() => writeObj_('meta', 'current', { classId: classId }));
  return true;
}

function tSaveRoom(id, r) {
  return withLock_(() => {
    const room = cleanRoom_(r);
    writeObj_('room', id, room);
    return room;
  });
}

/**
 * 通路（切れ目）を入れる・消す
 *   axis：'r'＝横の通路（行を1つ入れる）、'c'＝縦の通路（列を1つ入れる）
 *   add = true ：at 行（列）目に、机のない行（列）を入れる。at 行目から後ろは1つずつずれる
 *   add = false：at 行（列）目（机のない行・列）を消す。後ろは1つずつ前にずれる
 *   席を固定した生徒・みんなの希望の「席を指定」・前回の席・最新の座席表も、同じようにずらす
 */
function tAisle(classId, axis, at, add) {
  return withLock_(() => {
    const st = readStore_();
    const cls = st.class[classId];
    if (!cls) throw new Error('クラスが見つかりません。');
    const room = st.room[cls.roomId];
    if (!room) throw new Error('教室が見つかりません。');
    const isR = axis === 'r';
    const size = isR ? room.rows : room.cols;
    at = Math.floor(Number(at));
    if (add) {
      if (size >= LAYOUT_MAX) throw new Error('PUBLIC:教室は ' + LAYOUT_MAX + '行×' + LAYOUT_MAX + '列までです。通路を入れるには、先に行（列）を減らしてください。');
      if (!(at >= 1 && at <= size + 1)) throw new Error('PUBLIC:通路を入れる場所がちがいます。');
    } else {
      if (!(at >= 1 && at <= size)) throw new Error('PUBLIC:通路を消す場所がちがいます。');
      if ((room.desks || []).some(k => Number(String(k).split('-')[isR ? 0 : 1]) === at))
        throw new Error('PUBLIC:この' + (isR ? '行' : '列') + 'には机があるので、通路として消せません。');
      if (size <= 1) throw new Error('PUBLIC:これ以上は消せません。');
    }
    // v（行または列の番号）を、新しい番号にする。消す行（列）そのものは 0（使わない）
    const mv = v => add ? (v >= at ? v + 1 : v) : (v === at ? 0 : v > at ? v - 1 : v);
    const mvKey = k => {
      const a = String(k).split('-').map(Number);
      if (isR) a[0] = mv(a[0]); else a[1] = mv(a[1]);
      return a[0] > 0 && a[1] > 0 ? a[0] + '-' + a[1] : '';
    };
    room.desks = (room.desks || []).map(mvKey).filter(Boolean);
    if (isR) room.rows = size + (add ? 1 : -1); else room.cols = size + (add ? 1 : -1);
    (cls.students || []).forEach(s => {
      if (isR && s.fixR) s.fixR = mv(s.fixR);
      if (!isR && s.fixC) s.fixC = mv(s.fixC);
      if (!s.fixR || !s.fixC) { s.fixR = 0; s.fixC = 0; }
    });
    Object.keys(cls.prefs || {}).forEach(id => {
      const p = cls.prefs[id];
      if (p && p.r && p.c) {
        if (isR) p.r = mv(p.r); else p.c = mv(p.c);
        if (!p.r || !p.c) delete cls.prefs[id];
      }
    });
    Object.keys(cls.last || {}).forEach(id => {
      const k = mvKey(cls.last[id]);
      if (k) cls.last[id] = k; else delete cls.last[id];
    });
    const od = cls.settings && cls.settings.order;
    if (od && od.areas) Object.keys(od.areas).forEach(k => {
      od.areas[k] = (od.areas[k] || []).map(mvKey).filter(Boolean);
    });
    if (cls.result && cls.result.roomId === cls.roomId && cls.result.cells) {
      cls.result.cells.forEach(x => { if (isR) x.r = mv(x.r); else x.c = mv(x.c); });
    }
    const clean = cleanRoom_(room);
    writeObj_('room', cls.roomId, clean);
    writeObj_('class', classId, cls);
    return { room: clean, cls: cls };
  });
}

/** ためしに席替え（保存しない。うまくいかない理由もそのまま見せる） */
function tTest(classId) {
  try {
    const st = readStore_();
    const ctx = context_(st, classId);
    const pub = cleanPublic_(toArr_(ctx.cls.prefs), ctx.students, ctx.seats).prefs;
    const out = assign_(ctx, pub);
    return {
      ok: true,
      note: out.note,
      cells: ctx.students.map(s => ({ id: s.id, no: s.no, name: s.name, kana: s.kana, roma: s.roma, sex: s.sex, r: out.result[s.id].r, c: out.result[s.id].c })),
    };
  } catch (e) {
    return { ok: false, message: String(e.message || e).replace(/^PUBLIC:/, '') };
  }
}

/* ============================================================
 * 授業画面（電子黒板）から呼ばれる関数
 *   こっそり設定（前方配慮・固定・離す組）は、ここからは一切渡さない
 * ========================================================== */
function bInit(classId) {
  return boardInfo_(readStore_(), classId);
}

function bSetClass(classId) {
  return withLock_(() => {
    writeObj_('meta', 'current', { classId: classId });
    return boardInfo_(readStore_(), classId);
  });
}

function bSetNameMode(classId, mode) {
  return withLock_(() => {
    const st = readStore_();
    if (!st.class[classId] || NAME_MODES.indexOf(mode) < 0) return false;
    st.class[classId].settings = st.class[classId].settings || {};
    st.class[classId].settings.nameMode = mode;
    writeObj_('class', classId, st.class[classId]);
    return true;
  });
}

function bSavePrefs(classId, arr) {
  return withLock_(() => {
    const st = readStore_();
    const ctx = context_(st, classId);
    const c = cleanPublic_(arr, ctx.students, ctx.seats);
    ctx.cls.prefs = c.prefs;
    writeObj_('class', classId, ctx.cls);
    return { rejected: c.rejected };
  });
}

// trial = true：演出のお試し（席は決めて見せるが、保存も記録もしない）
function bShuffle(classId, arr, trial) {
  try {
    return withLock_(() => {
      const st = readStore_();
      const ctx = context_(st, classId);
      const pub = cleanPublic_(arr, ctx.students, ctx.seats).prefs;
      ctx.cls.prefs = pub;
      const out = assign_(ctx, pub);
      const now = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
      const cells = ctx.students.map(s => ({
        id: s.id, no: s.no, name: s.name, kana: s.kana, roma: s.roma, sex: s.sex, r: out.result[s.id].r, c: out.result[s.id].c,
      }));
      if (trial) return { time: now, cells: cells, trial: true };
      ctx.cls.result = { time: now, roomId: ctx.cls.roomId, cells: cells };
      ctx.cls.last = {};
      cells.forEach(x => (ctx.cls.last[x.id] = key_(x.r, x.c)));
      writeObj_('class', classId, ctx.cls);
      appendHistory_(ctx.cls.name, ctx.room.name, now, cells);
      return { time: now, cells: cells };
    });
  } catch (e) {
    const m = String(e.message || e);
    if (m.indexOf('PUBLIC:') === 0) throw new Error(m); // みんなの希望が原因 → 画面に出してよい
    console.error(e);                                   // こっそり設定が原因かもしれない → 画面には出さない
    throw new Error('failed');
  }
}

/** 出席番号順の並べ方の点検 */
function cleanOrder_(o) {
  o = o || {};
  const areas = {};
  if (o.areas && typeof o.areas === 'object') {
    Object.keys(o.areas).slice(0, 50).forEach(k => {
      const list = Array.isArray(o.areas[k]) ? o.areas[k] : [];
      const keys = Array.from(new Set(list.map(String).filter(x => /^\d{1,2}-\d{1,2}$/.test(x)))).slice(0, 400);
      if (keys.length) areas[String(k).slice(0, 20)] = keys;
    });
  }
  return {
    right: o.right === true,          // 右前から（生徒から見て）
    dir: o.dir === 'row' ? 'row' : 'col',   // col＝縦（前→後ろ）、row＝横（左→右）
    snake: o.snake === true,          // 折り返す（ジグザグ）
    block: o.block === true,          // 通路で区切られたかたまりごとに埋める
    useArea: o.useArea !== false,     // 組ごとのエリアを使う（はじめは使う）
    areas: areas,                     // 組ごとのエリア { 組: ['行-列', ...] }
  };
}

/**
 * 出席番号順に並べる席の順番を作る
 *   seats：席の一覧（r, c）。room：教室（通路を調べる）。o：並べ方
 */
function orderSeats_(seats, room, o) {
  const usedR = new Set((room.desks || []).map(k => Number(String(k).split('-')[0])));
  const usedC = new Set((room.desks || []).map(k => Number(String(k).split('-')[1])));
  // かたまりの番号：その席より前（左）にある通路の数
  const segR = r => { let n = 0; for (let i = 1; i < r; i++) if (!usedR.has(i)) n++; return n; };
  const segC = c => { let n = 0; for (let j = 1; j < c; j++) if (!usedC.has(j)) n++; return n; };
  const cx = c => o.right ? room.cols + 1 - c : c;   // 右前からのときは、左右を逆にして考える
  const list = seats.map(x => {
    const c2 = cx(x.c), sc = o.right ? segC(room.cols + 1) - segC(x.c) : segC(x.c);
    return { x: x, r: x.r, c: c2, br: o.block ? segR(x.r) : 0, bc: o.block ? sc : 0 };
  });
  // かたまりの順：縦のときは左のかたまりから前→後ろ、横のときは前のかたまりから左→右
  const groups = {};
  list.forEach(y => { const g = o.dir === 'row' ? y.br * 100 + y.bc : y.bc * 100 + y.br; (groups[g] = groups[g] || []).push(y); });
  const out = [];
  Object.keys(groups).map(Number).sort((a, b) => a - b).forEach(g => {
    const ys = groups[g];
    const main = y => o.dir === 'row' ? y.r : y.c, sub = y => o.dir === 'row' ? y.c : y.r;
    const lines = Array.from(new Set(ys.map(main))).sort((a, b) => a - b);
    ys.sort((a, b) => {
      const la = lines.indexOf(main(a)), lb = lines.indexOf(main(b));
      if (la !== lb) return la - lb;
      return o.snake && la % 2 === 1 ? sub(b) - sub(a) : sub(a) - sub(b);   // 折り返すときは、1つおきに逆向き
    });
    ys.forEach(y => out.push(y.x));
  });
  return out;
}

/**
 * 出席番号順に並べる（こっそり設定・みんなの希望は使わない）
 *   fromRight = false：生徒から見て左前から、true：右前から
 *   前から後ろへ、1列ずつ並べる
 */
// 出席番号順の座席を作る。save が false なら、見る・印刷するだけ（席替えの結果や記録には残さない）
//   opt：並べ方。true/false なら「右前から／左前から」（ほかはクラスに保存した並べ方）。{...} ならその並べ方（ためしに見るとき）
function bOrder(classId, opt, save) {
  return withLock_(() => {
    const st = readStore_();
    const ctx = context_(st, classId);
    const saved = cleanOrder_((ctx.cls.settings || {}).order);
    const o = typeof opt === 'object' && opt ? cleanOrder_(opt) : saved;
    if (typeof opt === 'boolean') o.right = opt;
    // 組ごとに、出席番号の順（組がないときは番号だけ）
    const studs = ctx.students.slice().sort((a, b) =>
      String(a.kumi).localeCompare(String(b.kumi), 'ja', { numeric: true }) ||
      (Number(a.rawNo) || 99999) - (Number(b.rawNo) || 99999) || String(a.rawNo).localeCompare(String(b.rawNo)));
    const kumiList = Array.from(new Set(studs.map(s => s.kumi || '')));
    const seatOf = {};
    const allSeats = ctx.cfg.desks.map(x => ({ r: x.r, c: x.c }));   // 余る机もふくめた全部の机（余った席は、並べ方の最後の方が空く）
    allSeats.forEach(x => (seatOf[key_(x.r, x.c)] = x));
    const pairs = [];   // [生徒, 席]
    const usedK = new Set();
    let rest = studs;
    if (kumiList.length > 1 && o.useArea && Object.keys(o.areas).length) {
      rest = [];
      kumiList.forEach(k => {
        const mine = studs.filter(s => (s.kumi || '') === k);
        const keys = (o.areas[k] || []).filter(x => seatOf[x] && !usedK.has(x));
        if (!keys.length) { rest = rest.concat(mine); return; }
        if (keys.length < mine.length) throw new Error('PUBLIC:' + k + '組のエリアの席が ' + (mine.length - keys.length) + ' 席足りません。「座席表・印刷」の「エリア分け」で選びなおしてください。');
        keys.forEach(x => usedK.add(x));
        const ss = orderSeats_(keys.map(x => seatOf[x]), ctx.room, o);
        mine.forEach((s, i) => pairs.push([s, ss[i]]));
      });
    }
    const free = orderSeats_(allSeats.filter(x => !usedK.has(key_(x.r, x.c))), ctx.room, o);
    if (free.length < rest.length) throw new Error('PUBLIC:席が足りません。');
    rest.forEach((s, i) => pairs.push([s, free[i]]));
    const now = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm');
    const cells = pairs.map(([s, x]) => ({
      id: s.id, no: s.no, name: s.name, kana: s.kana, roma: s.roma, sex: s.sex, r: x.r, c: x.c,
    }));
    if (save === false) return { time: now, cells: cells, result: null };
    ctx.cls.result = { time: now, roomId: ctx.cls.roomId, cells: cells, order: true };
    ctx.cls.last = {};
    cells.forEach(x => (ctx.cls.last[x.id] = key_(x.r, x.c)));
    writeObj_('class', classId, ctx.cls);
    appendHistory_(ctx.cls.name + '（出席番号順）', ctx.room.name, now, cells);
    return { time: now, cells: cells, result: ctx.cls.result };
  });
}

function boardInfo_(st, classId) {
  const ids = Object.keys(st.class);
  if (!ids.length) return { error: '「準備・設定」で、クラスと名簿を登録してください。' };
  if (!st.class[classId]) {
    classId = st.meta.current && st.class[st.meta.current.classId] ? st.meta.current.classId : ids[0];
  }
  const base = { classes: listOf_(st.class), classId: classId, rooms: listOf_(st.room) };
  let ctx;
  try {
    ctx = context_(st, classId);
  } catch (e) {
    const m = String(e.message || e);
    // 机が足りない・名簿が空・教室が未設定は、そのまま理由を出す。「席の調整」に関わる理由は出さない
    const ok = /^PUBLIC:|名簿に生徒がいません|教室が決まっていません|机がありません/.test(m);
    return Object.assign(base, {
      error: ok ? m.replace(/^PUBLIC:/, '') + (/机が足りません/.test(m) ? '　「準備・設定」の「教室の設定」で机を増やすか、名簿を見直してください。' : '')
        : '「準備・設定」で、このクラスの名簿と教室を確認してください。',
    });
  }
  const pub = cleanPublic_(toArr_(ctx.cls.prefs), ctx.students, ctx.seats).prefs;
  const cfg = ctx.cfg;
  return Object.assign(base, {
    roomId: ctx.cls.roomId,
    title: ctx.cls.name + '　席替え',
    sample: ctx.cls.sample === true,
    rows: cfg.rows,
    cols: cfg.cols,
    frontLimit: cfg.frontLimit,
    backLimit: cfg.backLimit,
    leftLimit: cfg.leftLimit,
    rightLimit: cfg.rightLimit,
    deskPos: cfg.deskPos,
    nameMode: cfg.nameMode,
    sexMark: (ctx.cls.settings || {}).sexMark || 'MF',
    printHead: typeof (ctx.cls.settings || {}).printHead === 'string' ? ctx.cls.settings.printHead : 'CDW',
    printOpt: printOpt_(ctx.cls.settings),
    speed: Math.min(2, Math.max(0.5, Number((ctx.cls.settings || {}).speed) || 1)),
    dondenMin: clampInt_((ctx.cls.settings || {}).dondenMin, 0, 5, 0),
    bigRate: (() => { const s = ctx.cls.settings || {}; return s.bigRate == null && s.bigOn === false ? 0 : clampInt_(s.bigRate, 0, 100, 50); })(),
    bigRate2: (() => { const s = ctx.cls.settings || {};
      return s.bigRate2 != null ? clampInt_(s.bigRate2, 0, 100, 50) : s.big2 === true ? clampInt_(s.bigRate, 0, 100, 50) : 50; })(),
    fakeRate: clampInt_((ctx.cls.settings || {}).fakeRate, 0, 100, 25),
    fakeFarRate: clampInt_((ctx.cls.settings || {}).fakeFarRate, 0, 100, 50),
    dondenMax: clampInt_((ctx.cls.settings || {}).dondenMax, 0, 5, 5),
    chanceFrom: clampInt_((ctx.cls.settings || {}).chanceFrom, 10, 90, 33),
    bigFrom: clampInt_((ctx.cls.settings || {}).bigFrom, 10, 90, 67),
    bigLate: (ctx.cls.settings || {}).bigLate !== false,
    bigEndRate: clampInt_((ctx.cls.settings || {}).bigEndRate, 0, 100, 50),
    bigFakeRate: clampInt_((ctx.cls.settings || {}).bigFakeRate, 0, 100, 10),
    desks: cfg.desks.map(d => key_(d.r, d.c)),
    active: ctx.seats.map(s => key_(s.r, s.c)),
    students: ctx.students.map(s => ({ id: s.id, no: s.no, name: s.name, role: s.role || '' })),
    prefs: toArr_(pub),
  });
}

function appendHistory_(className, roomName, now, cells) {
  const ss = book_get_();
  let sh = ss.getSheetByName(HISTORY_SHEET);
  if (!sh) {
    sh = ss.insertSheet(HISTORY_SHEET);
    sh.appendRow(['日時', 'クラス', '教室', '番号', '氏名', '行', '列']);
    sh.getRange('A1:G1').setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  const rows = cells.map(x => [now, className, roomName, x.no, x.name, x.r, x.c]);
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, 7).setValues(rows);
}

/* ============================================================
 * 席決めの準備
 * ========================================================== */
function context_(st, classId) {
  const cls = st.class[classId];
  if (!cls) throw new Error('クラスが見つかりません。');
  const room = st.room[cls.roomId];
  if (!room) throw new Error('このクラスで使う教室が決まっていません。「教室の設定」のタブで確認してください。');
  const cfg = makeCfg_(cls, room);
  // 組が2つ以上あるときは、番号に組をつけて見分ける（例：A組の12番 → A-12）
  const multi = new Set((cls.students || []).map(s => s.kumi || '')).size > 1;
  const students = (cls.students || []).map(s => ({
    id: s.id,
    kumi: s.kumi || '',
    rawNo: s.no,
    no: multi ? noLabel_(s.kumi, s.no) : s.no,
    name: s.name,
    kana: s.kana || '',
    roma: s.roma || '',
    role: s.role || '',
    sex: s.sex || '',
    front: s.front > 0 ? rowOfRank_(cfg, s.front) : 0, // こっそり前方配慮（前から○行目 → 行番号）
    fixR: s.fixR || 0,
    fixC: s.fixC || 0,
    // こっそり左右（左から○列目まで → その列番号まで／右から○列目まで → その列番号から）
    sideMaxC: s.side > 0 ? cfg.deskCols[Math.min(s.side, cfg.deskCols.length) - 1] : 0,
    sideMinC: s.side < 0 ? cfg.deskCols[cfg.deskCols.length - Math.min(-s.side, cfg.deskCols.length)] : 0,
  }));
  if (!students.length) throw new Error('名簿に生徒がいません。「クラスと名簿」のタブで登録してください。');
  const seats = buildSeats_(cfg, students);
  return { cls: cls, room: room, cfg: cfg, students: students, seats: seats };
}

function makeCfg_(cls, room) {
  const set = cls.settings || {};
  const desks = (room.desks || []).map(k => {
    const a = String(k).split('-').map(Number);
    return { r: a[0], c: a[1] };
  }).filter(d => d.r > 0 && d.c > 0);
  if (!desks.length) throw new Error('教室「' + room.name + '」に机がありません。「教室の設定」のタブで机を置いてください。');
  const cfg = {
    desks: desks,
    rows: Math.max.apply(null, desks.map(d => d.r)),
    cols: Math.max.apply(null, desks.map(d => d.c)),
    diagonal: set.diagonal !== false,
    avoidSame: set.avoidSame !== false,
    nameMode: NAME_MODES.indexOf(set.nameMode) >= 0 ? set.nameMode : '苗字だけ',
    deskPos: DESK_POS.indexOf(room.deskPos) >= 0 ? room.deskPos : '左',
  };
  // 机のある行だけを、前から順に数える（通路の行は数えない）
  cfg.deskRows = Array.from(new Set(desks.map(d => d.r))).sort((a, b) => a - b);
  const n = cfg.deskRows.length;
  cfg.frontLimit = cfg.deskRows[Math.min(set.frontN || 2, n) - 1];
  cfg.backLimit = cfg.deskRows[n - Math.min(set.backN || 2, n)];
  // 机のある列だけを、黒板に向かって左から数える（通路の列は数えない）
  cfg.deskCols = Array.from(new Set(desks.map(d => d.c))).sort((a, b) => a - b);
  const m = cfg.deskCols.length;
  cfg.leftLimit = cfg.deskCols[Math.min(set.leftN || 1, m) - 1];
  cfg.rightLimit = cfg.deskCols[m - Math.min(set.rightN || 1, m)];
  return cfg;
}

function rowOfRank_(cfg, rank) {
  return cfg.deskRows[Math.min(rank, cfg.deskRows.length) - 1];
}

function buildSeats_(cfg, students) {
  const seats = cfg.desks.slice().sort((a, b) => a.r - b.r || a.c - b.c);
  if (students.length > seats.length) {
    throw new Error('PUBLIC:机が足りません（生徒 ' + students.length + ' 人／机 ' + seats.length + ' 台）。');
  }
  // 余る机は、後ろの行の右端から空ける（こっそり固定の机は空けない）
  const fixed = new Set(students.filter(s => s.fixR && s.fixC).map(s => key_(s.fixR, s.fixC)));
  for (let i = seats.length - 1; i >= 0 && seats.length > students.length; i--) {
    if (!fixed.has(key_(seats[i].r, seats[i].c))) seats.splice(i, 1);
  }
  return seats;
}

function checkFixed_(students, seats) {
  const seatKeys = new Set(seats.map(s => key_(s.r, s.c)));
  const used = new Set();
  students.forEach(s => {
    if (!s.fixR && !s.fixC) return;
    const k = key_(s.fixR, s.fixC);
    if (!seatKeys.has(k)) throw new Error(s.name + 'さんの固定の席（' + s.fixR + '行' + s.fixC + '列）には机がありません。「席の調整」で選びなおしてください。');
    if (used.has(k)) throw new Error('固定の席（' + s.fixR + '行' + s.fixC + '列）が2人に指定されています。「席の調整」で選びなおしてください。');
    used.add(k);
  });
}

/* ---------- みんなの希望 ---------- */
function toArr_(prefs) {
  return Object.keys(prefs || {}).map(id => ({
    id: id, type: prefs[id].type, r: prefs[id].r || '', c: prefs[id].c || '',
  }));
}

/** みんなの希望を点検（使えない席・こっそり固定の席・重なり → 選べない） */
function cleanPublic_(arr, students, seats) {
  const byId = {};
  students.forEach(s => (byId[s.id] = s));
  const seatKeys = new Set(seats.map(s => key_(s.r, s.c)));
  const secretFix = new Set(students.filter(s => s.fixR && s.fixC).map(s => key_(s.fixR, s.fixC)));
  const used = new Set();
  const prefs = {};
  const rejected = [];
  (arr || []).forEach(p => {
    const id = String(p.id);
    const s = byId[id];
    if (!s) return;
    const type = String(p.type);
    if (AREA_TYPES.indexOf(type) >= 0) {
      prefs[id] = { type: type };
    } else if (type === '固定') {
      const r = Number(p.r);
      const c = Number(p.c);
      const k = key_(r, c);
      if (!seatKeys.has(k) || secretFix.has(k) || (s.fixR && s.fixC) || used.has(k)) {
        rejected.push(id);
        return;
      }
      used.add(k);
      prefs[id] = { type: type, r: r, c: c };
    }
  });
  return { prefs: prefs, rejected: rejected };
}

const AREA_TYPES = ['前', '後ろ', '左', '右'];
/** 前・後ろ・左・右エリアの希望が席の数より多いときは、抽選で入れる人を決める（入れなかった人は、ほかの席にランダム） */
function trimPublic_(cfg, seats, pub, students) {
  const out = {};
  const near = {};   // 抽選に外れた人 { id: '前'|'後ろ'|'左'|'右' }（なるべくエリアに近い列にする）
  Object.keys(pub).forEach(id => (out[id] = pub[id]));
  const list = Object.keys(out).map(id => out[id]);
  const pinned = new Set(list.filter(p => p.type === '固定').map(p => key_(p.r, p.c)));
  (students || []).forEach(s => { if (s.fixR && s.fixC) pinned.add(key_(s.fixR, s.fixC)); });
  [
    ['前', s => s.r <= cfg.frontLimit],
    ['後ろ', s => s.r >= cfg.backLimit],
    ['左', s => s.c <= cfg.leftLimit],
    ['右', s => s.c >= cfg.rightLimit],
  ].forEach(([type, inZone]) => {
    const ids = shuffle_(Object.keys(out).filter(id => out[id].type === type));
    const cap = seats.filter(s => inZone(s) && !pinned.has(key_(s.r, s.c))).length;
    ids.slice(cap).forEach(id => { delete out[id]; near[id] = type; });
  });
  return { pub: out, near: near };
}

/* ============================================================
 * 席を決める
 *   優先順位：こっそり固定 ＞ みんなの前で席を指定 ＞ こっそり前方配慮 ＞ 前/後ろエリア希望
 * ========================================================== */
function assign_(ctx, pub) {
  const cfg = ctx.cfg;
  checkFixed_(ctx.students, ctx.seats);
  const tr = trimPublic_(cfg, ctx.seats, pub, ctx.students);
  pub = tr.pub;
  const near = tr.near;
  const ids = new Set(ctx.students.map(s => s.id));
  const pairs = (ctx.cls.apart || []).filter(p => ids.has(p[0]) && ids.has(p[1]));
  const buddies = (ctx.cls.buddy || [])
    .map(b => ({ id: b.id, with: (b.with || []).filter(w => ids.has(w) && w !== b.id) }))
    .filter(b => ids.has(b.id) && b.with.length);
  const mates = mateMap_(ctx.seats);
  const last = ctx.cls.last || {};
  const nRows = Math.max(cfg.deskRows.length, cfg.deskCols.length);   // 外れた人を広げるときの上限（行・列の多い方）

  let result = null;
  let note = '';
  // 全体の時間の上限（これをこえたら、あきらめてエラーにする。画面がずっと「シャッフル中」にならないように）
  const deadline = Date.now() + 25000;
  const run = (rules, ms, useLast) => {
    const t = Date.now();
    let r = null;
    for (let i = 0; i < MAX_TRY && !r && Date.now() - t < ms && Date.now() < deadline; i++) r = tryAssign_(rules, ctx.seats, cfg, pairs, last, useLast, buddies, mates);
    return r;
  };
  // 抽選に外れた人は、エリアのすぐとなりの列から。決まらなければ1列ずつ広げる
  const maxExt = Object.keys(near).length ? nRows : 1;
  for (let ext = 1; ext <= maxExt && !result && Date.now() < deadline; ext++) {
    const rules = buildRules_(cfg, ctx.students, pub, near, ext);
    const ms = ext === 1 ? TRY_MS : 1500;
    result = run(rules, ms, cfg.avoidSame);
    if (!result && cfg.avoidSame) {
      result = run(rules, ms, false);
      if (result) note = '条件が厳しいため、「前回と同じ席にしない」は一部守れていない可能性があります。';
    }
  }
  // それでも決まらないときは、前・後ろの希望を抽選で1人ずつ外して、もう一度探す（外れた人は、なるべく近い列に）
  if (!result) {
    const wish = shuffle_(Object.keys(pub).filter(id => AREA_TYPES.indexOf(pub[id].type) >= 0));
    const p2 = {};
    Object.keys(pub).forEach(id => (p2[id] = pub[id]));
    const t2 = Date.now();
    while (!result && wish.length && Date.now() - t2 < 20000 && Date.now() < deadline) {
      const id = wish.pop();
      near[id] = p2[id].type;
      delete p2[id];
      for (const ext of [1, 2, nRows]) {
        if (result) break;
        const rules = buildRules_(cfg, ctx.students, p2, near, ext);
        result = run(rules, 1000, cfg.avoidSame) || run(rules, 1000, false);
      }
    }
  }
  if (!result) {
    throw new Error('条件を満たす席順が見つかりませんでした。「席の調整」の設定と、みんなの希望を見直してください。');
  }
  return { result: result, note: note };
}

function buildRules_(cfg, students, pub, near, ext) {
  near = near || {};
  const fRank = cfg.deskRows.indexOf(cfg.frontLimit);   // 前エリアの一番後ろの列（0から数える）
  const bRank = cfg.deskRows.indexOf(cfg.backLimit);    // 後ろエリアの一番前の列
  const lRank = cfg.deskCols.indexOf(cfg.leftLimit);    // 左エリアの一番右の列
  const rRank = cfg.deskCols.indexOf(cfg.rightLimit);   // 右エリアの一番左の列
  return students.map(s => {
    const p = pub[s.id];
    let fix = null;
    if (s.fixR && s.fixC) fix = { r: s.fixR, c: s.fixC };
    else if (p && p.type === '固定') fix = { r: p.r, c: p.c };
    let minR = 1;
    let maxR = cfg.rows;
    if (p && p.type === '前') maxR = cfg.frontLimit;
    if (p && p.type === '後ろ') minR = cfg.backLimit;
    // 抽選に外れた人：前エリアのすぐ後ろ（後ろエリアのすぐ前）から ext 列まで
    if (!p && near[s.id] === '前') maxR = cfg.deskRows[Math.min(cfg.deskRows.length - 1, fRank + (ext || 1))];
    if (!p && near[s.id] === '後ろ') minR = cfg.deskRows[Math.max(0, bRank - (ext || 1))];
    let minC = 1;
    let maxC = cfg.cols;
    if (p && p.type === '左') maxC = cfg.leftLimit;
    if (p && p.type === '右') minC = cfg.rightLimit;
    if (!p && near[s.id] === '左') maxC = cfg.deskCols[Math.min(cfg.deskCols.length - 1, lRank + (ext || 1))];
    if (!p && near[s.id] === '右') minC = cfg.deskCols[Math.max(0, rRank - (ext || 1))];
    // こっそり左右：希望と両立できればその中で、できなければこっそりの方を優先
    if (s.sideMaxC) {
      if (Math.min(maxC, s.sideMaxC) >= minC) maxC = Math.min(maxC, s.sideMaxC);
      else { minC = 1; maxC = s.sideMaxC; }
    }
    if (s.sideMinC) {
      if (Math.max(minC, s.sideMinC) <= maxC) minC = Math.max(minC, s.sideMinC);
      else { minC = s.sideMinC; maxC = cfg.cols; }
    }
    if (s.front > 0) {
      if (Math.min(maxR, s.front) >= minR) {
        maxR = Math.min(maxR, s.front); // 希望とこっそり配慮の両方を満たす
      } else {
        minR = 1;                       // 両立できないときは、こっそり配慮を優先
        maxR = s.front;
      }
    }
    return { id: s.id, fix: fix, minR: minR, maxR: maxR, minC: minC, maxC: maxC };
  });
}

/**
 * ペアワークのペアの相手の席 { '行-列': 相手の席 }
 *   机のある列を左から数えて、1番目と2番目、3番目と4番目…がペア（通路の列は数えない）
 *   同じ行で、相手の机がないときはペアなし
 */
function mateMap_(seats) {
  const cols = Array.from(new Set(seats.map(s => s.c))).sort((a, b) => a - b);
  const byKey = {};
  seats.forEach(s => (byKey[key_(s.r, s.c)] = s));
  const map = {};
  seats.forEach(s => {
    const i = cols.indexOf(s.c);
    const j = i % 2 === 0 ? i + 1 : i - 1;
    const m = j >= 0 && j < cols.length ? byKey[key_(s.r, cols[j])] : null;
    if (m) map[key_(s.r, s.c)] = m;
  });
  return map;
}

function tryAssign_(rules, seats, cfg, pairs, last, useLast, buddies, mates) {
  buddies = buddies || [];
  mates = mates || {};
  const result = {};
  const taken = new Set();
  rules.forEach(u => {
    if (u.fix) {
      result[u.id] = u.fix;
      taken.add(key_(u.fix.r, u.fix.c));
    }
  });
  const free = shuffle_(seats.filter(s => !taken.has(key_(s.r, s.c))));
  // 座れる席が少ない人から先に決める（同じ条件の人どうしはランダム）
  const order = shuffle_(rules.filter(u => !u.fix))
    .map(u => ({ u: u, n: free.filter(s => fits_(u, s)).length }))
    .sort((a, b) => a.n - b.n)
    .map(x => x.u);
  for (const u of order) {
    const idx = free.findIndex(seat =>
      fits_(u, seat) && !(useLast && last[u.id] === key_(seat.r, seat.c)));
    if (idx === -1) return null;
    result[u.id] = free.splice(idx, 1)[0];
  }
  // 離すペアの条件を満たすまで、2人ずつ席を入れかえて直していく
  const rule = {};
  rules.forEach(u => (rule[u.id] = u));
  const movable = order.map(u => u.id);
  const canSit = (id, seat) => {
    const u = rule[id];
    return fits_(u, seat) && !(useLast && last[id] === key_(seat.r, seat.c));
  };
  const swap = (x, y) => { const t = result[x]; result[x] = result[y]; result[y] = t; };
  // ペアにする生徒：今ペアの相手の席にだれがいるか
  const seatOf = {};
  seats.forEach(st => (seatOf[key_(st.r, st.c)] = st));
  const whoAt = k => Object.keys(result).find(id => key_(result[id].r, result[id].c) === k) || null;
  const buddyBad = b => {
    const s = result[b.id];
    const m = s && mates[key_(s.r, s.c)];
    if (!m) return true;
    return b.with.indexOf(whoAt(key_(m.r, m.c))) < 0;
  };
  const apartBad = () => pairs.reduce((n, p) => n + (result[p[0]] && result[p[1]] && pairBad_(p, result[p[0]], result[p[1]], cfg.diagonal) ? 1 : 0), 0);
  const badCount = () => apartBad() + buddies.reduce((n, b) => n + (buddyBad(b) ? 1 : 0), 0);
  // x を席 seat にうつす（だれかいれば入れかえ、空いていればそのままうつる）。もどす関数を返す。うつせないときは null
  const moveTo = (x, seat) => {
    if (!rule[x] || rule[x].fix) return null;
    const k = key_(seat.r, seat.c);
    const y = whoAt(k);
    if (y === x) return null;
    if (y) {
      if (!rule[y] || rule[y].fix || !canSit(x, result[y]) || !canSit(y, result[x])) return null;
      swap(x, y);
      return () => swap(x, y);
    }
    if (!canSit(x, seatOf[k] || seat)) return null;
    const old = result[x];
    result[x] = seatOf[k] || seat;
    return () => { result[x] = old; };
  };
  let bad = badCount();
  for (let k = 0; k < 800 && bad > 0; k++) {
    const wrongB = buddies.filter(buddyBad);
    if (wrongB.length && (!pairs.length || Math.random() < 0.6 || apartBad() === 0)) {
      // ペアにする：①本人のペアの席に相手を入れる か ②相手のペアの席に本人がうつる
      const b = wrongB[Math.floor(Math.random() * wrongB.length)];
      const w = b.with[Math.floor(Math.random() * b.with.length)];
      let undo = null;
      if (Math.random() < 0.5) {
        const m = mates[key_(result[b.id].r, result[b.id].c)];
        if (m) undo = moveTo(w, m);
      } else {
        const m = result[w] && mates[key_(result[w].r, result[w].c)];
        if (m) undo = moveTo(b.id, m);
      }
      if (!undo) continue;
      const nb = badCount();
      if (nb < bad || (nb === bad && Math.random() < 0.3)) bad = nb;
      else undo();
      continue;
    }
    const wrong = pairs.filter(p => result[p[0]] && result[p[1]] && pairBad_(p, result[p[0]], result[p[1]], cfg.diagonal));
    if (!wrong.length) continue;
    const p = wrong[Math.floor(Math.random() * wrong.length)];
    const who = [p[0], p[1]].filter(id => rule[id] && !rule[id].fix);
    if (!who.length) return null;   // 2人とも席が固定で、条件を満たせない
    const x = who[Math.floor(Math.random() * who.length)];
    for (const y of shuffle_(movable)) {
      if (y === x || !canSit(x, result[y]) || !canSit(y, result[x])) continue;
      swap(x, y);
      const nb = badCount();
      if (nb < bad || (nb === bad && Math.random() < 0.15)) { bad = nb; break; }
      swap(x, y);
    }
  }
  if (bad > 0) return null;
  // 「いちばん離す」組は、ほかの条件を守ったまま、もっと離れる入れかえを探す
  //   すみとすみ＝まっすぐの距離、左端と右端＝左右の差、一番前と一番後ろ＝前後の差 を大きくする
  const far = pairs.filter(p => isFar_(p[2]) && result[p[0]] && result[p[1]]);
  if (far.length) {
    const dist = (p, a, b) => p[2] === FAR_LR ? Math.abs(a.c - b.c)
      : p[2] === FAR_FB ? Math.abs(a.r - b.r) : Math.hypot(a.r - b.r, a.c - b.c);
    const farScore = () => far.reduce((s, p) => s + dist(p, result[p[0]], result[p[1]]), 0);
    let score = farScore();
    for (let k = 0; k < 1500; k++) {
      const p = far[Math.floor(Math.random() * far.length)];
      const who = [p[0], p[1]].filter(id => rule[id] && !rule[id].fix);
      if (!who.length) continue;
      const x = who[Math.floor(Math.random() * who.length)];
      const y = movable[Math.floor(Math.random() * movable.length)];
      if (y === x || !canSit(x, result[y]) || !canSit(y, result[x])) continue;
      swap(x, y);
      const ns = farScore();
      if (ns > score && badCount() === 0) score = ns;
      else swap(x, y);
    }
  }
  return result;
}

// その席が、その人の条件（前後・左右の範囲）に入っているか
function fits_(u, seat) {
  return seat.r >= u.minR && seat.r <= u.maxR && seat.c >= (u.minC || 1) && seat.c <= (u.maxC || LAYOUT_MAX);
}

// その組の2人が、決めた「離し方」を守れていないか
function pairBad_(p, a, b, diagonal) {
  const level = p[2] || 1;
  const near = Math.max(Math.abs(a.r - b.r), Math.abs(a.c - b.c));   // まわり○マス（ななめもふくむ）
  if (level === 1) return isNeighbor_(a, b, diagonal);               // となり
  if (isFar_(level)) return near <= 1;                               // いちばん離す（最低でも、となりにはしない）
  return near <= level;                                              // まわり2〜4マスに入れない
}

function isNeighbor_(a, b, diagonal) {
  const dr = Math.abs(a.r - b.r);
  const dc = Math.abs(a.c - b.c);
  if (dr + dc === 1) return true;                    // 前後・左右
  if (diagonal && dr === 1 && dc === 1) return true; // ななめ
  return false;
}

function key_(r, c) {
  return r + '-' + c;
}

function shuffle_(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}


/* ===== PWA版の差しかえ ===== */
getUrls_ = function () { return { home: './', teacher: 'teacher.html', board: 'board.html' }; };
topBg_ = function () { return "bg/top.jpg"; };
getBg = function (kind) { return ({ teacher: "bg/teacher.jpg", board: "bg/board.jpg" })[kind] || ''; };
