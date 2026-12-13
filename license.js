/* ============================================================
 * ライブ席替え（PWA版）：お試し版と正式版の切りかえ
 *   お試し版：見本のクラスだけ。演出・設定・印刷はすべて何度でも試せる
 *             （クラスの追加・名簿の変更・データの読みこみはできない）
 *   正式版　：購入キーを入れると、その機械ではずっと全部使える
 *   キーそのものはプログラムに書かず、「指紋」（SHA-256）だけを持つ
 * ========================================================== */
(function () {
  'use strict';
  var SHOP_URL = 'https://note.com/classroom_kobo/n/nd77e7ed73c76';   // note の有料記事（購入キーを売っている記事）
  var KEY_STORE = 'livesekigae:license:v1';
  // 受けつける購入キーの指紋（キーを変えても、前のキーで買った人が使えるように並べておく）
  var VALID = ['a22e6824795dcfd98aefb13bdb012415406a02c75a9dde869e21bf3288a0b78d'];

  var licensed = false;
  function norm(k) { return String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function hash(k) {
    var data = new TextEncoder().encode('live-sekigae:' + norm(k));
    return crypto.subtle.digest('SHA-256', data).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    });
  }
  function check(k) { return hash(k).then(function (h) { return VALID.indexOf(h) >= 0; }); }

  // ---- 見本のクラス以外は使わせない（画面の操作だけでなく、保存のところでも止める） ----
  var FREE_MSG = 'お試し版では、見本のクラスだけが使えます。購入キーを入れると、自分のクラスを作って名簿を入れられます。';
  function guard(name, test) {
    var orig = window[name];
    if (typeof orig !== 'function') return;
    window[name] = function () {
      if (!licensed && test.apply(null, arguments)) throw new Error(FREE_MSG);
      return orig.apply(null, arguments);
    };
  }
  var sig = function (c) {
    return JSON.stringify(((c && c.students) || []).map(function (s) { return [s.id, s.no, s.name, s.kana, s.sex].map(function (v) { return String(v == null ? '' : v); }); }));
  };
  guard('tCreateClass', function () { return true; });
  guard('tSaveClass', function (id, c) {
    var now = null;
    try { now = window.tGetClass(id); } catch (e) {}
    var cur = now && (now.cls || now.class || now);
    return !cur || sig(cur) !== sig(c) || String(cur.name || '') !== String((c && c.name) || '');
  });

  // ---- 画面 ----
  var css = document.createElement('style');
  css.textContent =
    '#keyBtn{background:#fff;border:2px solid #ffb300;color:#7a4a00}' +
    '#trialTag{display:inline-block;margin-left:10px;background:#ffb300;color:#fff;border-radius:999px;padding:2px 10px;font-size:13px;vertical-align:3px}' +
    '#keyPop{position:fixed;inset:0;z-index:90;background:rgba(20,30,50,.45);display:flex;align-items:center;justify-content:center}' +
    '#keyPop[hidden]{display:none}' +
    '#keyPop .box{background:#fff;border-radius:16px;padding:24px 26px;width:min(540px,92vw);box-shadow:0 12px 40px rgba(0,0,0,.25)}' +
    '#keyPop h2{margin:0 0 8px;font-size:20px}#keyPop p{color:#444;font-size:14px;line-height:1.7;margin:0 0 12px}' +
    '#keyPop input{width:100%;box-sizing:border-box;font-size:20px;letter-spacing:2px;padding:10px;border:2px solid #c9d3e3;border-radius:10px;text-transform:uppercase}' +
    '#keyPop .err{color:#c0392b;font-size:14px;min-height:20px;margin:6px 0}' +
    '#keyPop .btns{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}' +
    '.trialNote{background:#fff6ea;border:2px solid #ffb300;border-radius:12px;padding:10px 14px;margin:0 0 12px;font-size:14px;line-height:1.6;display:flex;gap:12px;align-items:center;flex-wrap:wrap}' +
    '.trialLock{opacity:.55}';
  document.head.appendChild(css);

  function $(id) { return document.getElementById(id); }
  function build() {
    var header = document.querySelector('header');
    if (!header) return;
    var title = header.querySelector('h1, .title') || header.firstElementChild;
    var tag = document.createElement('span');
    tag.id = 'trialTag';
    tag.textContent = 'お試し版';
    if (title) title.appendChild(tag);
    var btn = document.createElement('button');
    btn.id = 'keyBtn';
    btn.type = 'button';
    btn.textContent = '🔑 購入キーを入れる';
    header.insertBefore(btn, $('dataBtn') || $('boardLink') || null);

    var pop = document.createElement('div');
    pop.id = 'keyPop';
    pop.hidden = true;
    pop.innerHTML =
      '<div class="box" role="dialog" aria-modal="true"><h2>🔑 正式版にする</h2>' +
      '<p>今は<b>お試し版</b>です。見本のクラスで、演出や設定をすべて何度でも試せます。<br>' +
      '購入キーを入れると、このパソコン（タブレット）で<b>自分のクラスを作って名簿を入れられる</b>ようになります（一度入れれば、次からは入れなくてよいです）。</p>' +
      '<input id="keyIn" placeholder="LIVE-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false">' +
      '<div class="err" id="keyErr"></div>' +
      '<div class="btns">' + (SHOP_URL ? '<a class="small" id="keyShop" target="_blank" rel="noopener" href="' + SHOP_URL + '">購入キーを買う</a>' : '') +
      '<button id="keyCancel">閉じる</button><button class="primary" id="keyOk">決定</button></div></div>';
    document.body.appendChild(pop);

    function open(msg) { $('keyErr').textContent = msg || ''; $('keyIn').value = ''; pop.hidden = false; setTimeout(function () { $('keyIn').focus(); }, 50); }
    window.LiveLicense.open = open;
    btn.onclick = function () { open(); };
    $('keyCancel').onclick = function () { pop.hidden = true; };
    pop.onclick = function (e) { if (e.target === pop) pop.hidden = true; };
    function submit() {
      var k = $('keyIn').value;
      check(k).then(function (ok) {
        if (!ok) { $('keyErr').textContent = '購入キーがちがうようです。もう一度確かめてください。'; return; }
        localStorage.setItem(KEY_STORE, norm(k));
        location.reload();
      }).catch(function () { $('keyErr').textContent = 'この画面では確かめられませんでした。インターネットの置き場所（https）から開いてください。'; });
    }
    $('keyOk').onclick = submit;
    $('keyIn').onkeydown = function (e) { if (e.key === 'Enter') submit(); };

    // 「クラスを追加」「データの読みこみ」は、押したら購入の案内を出す
    document.addEventListener('click', function (e) {
      if (licensed) return;
      var t = e.target.closest && e.target.closest('#addClass, #dataIn');
      if (!t) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      var dp = $('dataPop'); if (dp) dp.hidden = true;
      open(t.id === 'dataIn' ? 'お試し版では、データの読みこみはできません。' : 'お試し版では、クラスを増やせません。');
    }, true);

    // 「クラスと名簿」タブは、見るだけにする
    var main = $('main');
    var lock = function () {
      if (licensed || !main) return;
      var on = document.querySelector('#tabs button.on');
      if (!on || on.dataset.tab !== 'roster') return;
      if (main.querySelector('.trialNote')) return;
      main.querySelectorAll('input, textarea, select, button').forEach(function (el) {
        el.disabled = true;
        el.classList.add('trialLock');
      });
      var n = document.createElement('div');
      n.className = 'trialNote';
      n.innerHTML = '<span>🔒 ' + FREE_MSG + '</span><button class="small primary" type="button">🔑 購入キーを入れる</button>';
      n.querySelector('button').onclick = function () { open(); };
      main.insertBefore(n, main.firstChild);
    };
    if (main) new MutationObserver(lock).observe(main, { childList: true, subtree: true });
    lock();
  }

  window.LiveLicense = { isLicensed: function () { return licensed; }, open: function () {} };
  var saved = localStorage.getItem(KEY_STORE);
  var ready = saved ? check(saved).catch(function () { return false; }) : Promise.resolve(false);
  ready.then(function (ok) {
    licensed = !!ok;
    if (licensed) return;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
  });
})();
