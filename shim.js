/* ============================================================
 * ライブ席替え（PWA版）
 * Google の仕組み（スプレッドシート・google.script.run など）の代わりに、
 * この機械のブラウザの中（localStorage）にデータを保存する。
 *   ・データは「シート名 → 行の配列」の形で、1つのキーにまとめて保存する
 *   ・別のタブ（準備・設定と本番）で同時に開いても食いちがわないように、
 *     呼び出しのたびに読みなおし、終わったら書きもどす
 * ========================================================== */
(function () {
  'use strict';
  var KEY = 'livesekigae:data:v1';
  var META = 'livesekigae:meta:v1';   // 最後にバックアップした日など

  var SHEETS = {};
  function load() {
    var o = {};
    try { o = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { o = {}; }
    SHEETS = {};
    Object.keys(o.sheets || {}).forEach(function (k) { SHEETS[k] = new Sheet(k, o.sheets[k]); });
  }
  var dirty = false;
  function save() {
    if (!dirty) return;
    var o = { app: 'live-sekigae', v: 1, savedAt: new Date().toISOString(), sheets: {} };
    Object.keys(SHEETS).forEach(function (k) { o.sheets[k] = SHEETS[k].data; });
    localStorage.setItem(KEY, JSON.stringify(o));
    try {
      var m = readMeta();
      m.changedAt = Date.now();
      localStorage.setItem(META, JSON.stringify(m));
    } catch (e) {}
    dirty = false;
  }
  function readMeta() {
    try { return JSON.parse(localStorage.getItem(META) || '{}') || {}; } catch (e) { return {}; }
  }

  function Sheet(name, data) { this.name = name; this.data = data || []; }
  Sheet.prototype = {
    getName: function () { return this.name; },
    setName: function (n) { delete SHEETS[this.name]; this.name = n; SHEETS[n] = this; dirty = true; return this; },
    getLastRow: function () { return this.data.length; },
    _ensure: function (r) { while (this.data.length < r) this.data.push([]); },
    getRange: function (a, b, c, d) {
      var sh = this, r, col, nr, nc;
      if (typeof a === 'string') { r = 1; col = 1; nr = 1; nc = 1; } else { r = a; col = b; nr = c || 1; nc = d || 1; }
      return {
        getValues: function () {
          var out = [];
          for (var i = 0; i < nr; i++) {
            var row = sh.data[r - 1 + i] || [];
            out.push([]);
            for (var j = 0; j < nc; j++) out[i].push(row[col - 1 + j] == null ? '' : row[col - 1 + j]);
          }
          return out;
        },
        setValues: function (v) {
          for (var i = 0; i < nr; i++) {
            sh._ensure(r + i);
            for (var j = 0; j < nc; j++) sh.data[r - 1 + i][col - 1 + j] = v[i][j];
          }
          dirty = true; return this;
        },
        setValue: function (v) { sh._ensure(r); sh.data[r - 1][col - 1] = v; dirty = true; return this; },
        setNumberFormat: function () { return this; },
        setFontWeight: function () { return this; }
      };
    },
    appendRow: function (v) { this.data.push(v.slice()); dirty = true; return this; },
    deleteRow: function (r) { this.data.splice(r - 1, 1); dirty = true; return this; },
    hideSheet: function () { return this; },
    setFrozenRows: function () { return this; }
  };

  var BOOK = {
    getId: function () { return 'local'; },
    getOwner: function () { return null; },
    getSheets: function () {
      var k = Object.keys(SHEETS);
      if (!k.length) { SHEETS['シート1'] = new Sheet('シート1', []); k = ['シート1']; dirty = true; }
      return k.map(function (n) { return SHEETS[n]; });
    },
    getSheetByName: function (n) { return SHEETS[n] || null; },
    insertSheet: function (n) { SHEETS[n] = new Sheet(n, []); dirty = true; return SHEETS[n]; }
  };

  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var noCache = { get: function () { return null; }, getAll: function () { return {}; }, put: function () {}, putAll: function () {}, remove: function () {} };
  var noLock = { waitLock: function () {}, tryLock: function () { return true; }, releaseLock: function () {} };
  var props = { getProperty: function () { return null; }, setProperty: function () {}, deleteProperty: function () {} };

  window.SpreadsheetApp = {
    getActiveSpreadsheet: function () { return BOOK; },
    openById: function () { return BOOK; },
    create: function () { return BOOK; },
    getUi: function () { throw new Error('この版では使えません'); }
  };
  window.Session = {
    getActiveUser: function () { return { getEmail: function () { return 'local'; } }; },
    getEffectiveUser: function () { return { getEmail: function () { return 'local'; } }; }
  };
  window.PropertiesService = { getUserProperties: function () { return props; }, getScriptProperties: function () { return props; } };
  window.CacheService = { getUserCache: function () { return noCache; }, getScriptCache: function () { return noCache; } };
  window.LockService = { getUserLock: function () { return noLock; }, getDocumentLock: function () { return noLock; }, getScriptLock: function () { return noLock; } };
  window.Utilities = {
    getUuid: function () {
      if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
      });
    },
    formatDate: function (d) {
      return d.getFullYear() + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    }
  };
  window.ScriptApp = { getService: function () { return { getUrl: function () { return ''; } }; } };
  window.HtmlService = {};

  /* --- google.script.run の代わり：同じページの中の関数を呼ぶ --- */
  function runner() {
    var ok = function () {}, ng = function () {};
    var px = new Proxy({}, {
      get: function (_, name) {
        if (name === 'withSuccessHandler') return function (f) { ok = f || ok; return px; };
        if (name === 'withFailureHandler') return function (f) { ng = f || ng; return px; };
        if (name === 'withUserObject') return function () { return px; };
        return function () {
          var args = JSON.parse(JSON.stringify(Array.prototype.slice.call(arguments)));
          setTimeout(function () {
            var res;
            try {
              load();
              var fn = window[name];
              if (typeof fn !== 'function') throw new Error('見つかりません: ' + name);
              res = fn.apply(null, args);
              save();
            } catch (e) {
              try { save(); } catch (e2) {}
              console.error('[ライブ席替え]', name, e);
              ng(e instanceof Error ? e : new Error(String(e)));
              return;
            }
            ok(res === undefined ? undefined : JSON.parse(JSON.stringify(res)));
          }, 0);
        };
      }
    });
    return px;
  }
  window.google = {
    script: {
      get run() { return runner(); },
      url: {
        getLocation: function (cb) {
          var p = {};
          new URLSearchParams(location.search).forEach(function (v, k) { p[k] = v; });
          cb({ parameter: p, hash: location.hash.slice(1) });
        }
      },
      host: { close: function () {}, setHeight: function () {}, setWidth: function () {} }
    }
  };

  /* --- 書き出し・読みこみ（別の機械へ移す・バックアップ） --- */
  window.LiveSekigae = {
    exportData: function () {
      load();
      var o = { app: 'live-sekigae', v: 1, exportedAt: new Date().toISOString(), sheets: {} };
      Object.keys(SHEETS).forEach(function (k) { o.sheets[k] = SHEETS[k].data; });
      var m = readMeta(); m.backupAt = Date.now(); localStorage.setItem(META, JSON.stringify(m));
      return o;
    },
    importData: function (o) {
      if (!o || o.app !== 'live-sekigae' || !o.sheets || typeof o.sheets !== 'object') {
        throw new Error('ライブ席替えのデータファイルではありません。');
      }
      var sheets = {};
      Object.keys(o.sheets).forEach(function (k) {
        if (!Array.isArray(o.sheets[k])) throw new Error('ファイルが壊れているようです。');
        sheets[k] = o.sheets[k];
      });
      localStorage.setItem(KEY, JSON.stringify({ app: 'live-sekigae', v: 1, savedAt: new Date().toISOString(), sheets: sheets }));
      var m = readMeta(); m.changedAt = Date.now(); m.backupAt = Date.now(); localStorage.setItem(META, JSON.stringify(m));
    },
    // 見本のクラスだけなら「まだ何も入れていない」とみなす
    hasData: function () {
      load();
      return Object.keys(SHEETS).some(function (k) {
        return SHEETS[k].data.some(function (row) {
          if (row[0] !== 'class') return false;
          try { return !JSON.parse(row[2]).sample; } catch (e) { return true; }
        });
      });
    },
    meta: readMeta,
    // 動作確認用：今のデータをそのまま見る
    dump: function () { load(); var o = {}; Object.keys(SHEETS).forEach(function (k) { o[k] = SHEETS[k].data; }); return o; }
  };

  // ブラウザが勝手にデータを消さないようにお願いしておく（できるブラウザだけ）
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
  // オフラインでも開けるようにする
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }
  load();
})();

/* ============================================================
 * ホーム画面に追加した「アプリ」として動いているときの手当て
 *   ・iPad・iPhone のときだけ、「新しいタブで開く」ボタン（本番を開く・今すぐ試す）は、同じ画面のまま切りかえる
 *     （iPad・iPhone では新しいタブが Safari で開き、覚えている中身が別になってしまうため。
 *       Windows・Chromebook は中身が同じで、電子黒板を2つ目の画面にして準備・設定と本番を分けて映せるので、今までどおり）
 *   ・アプリには「もどる」ボタンがないので、準備・設定と本番に 🏠（最初の画面へ）を出す
 *   ・最初の画面の「ホーム画面に追加」の案内は、アプリのときは出さない
 * ========================================================== */
(function () {
  var isApp = false;
  try {
    isApp = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true || localStorage.getItem('livesekigae:testApp') === '1';
  } catch (e) {}
  window.LS_IS_APP = isApp;
  // 最初の画面の「アプリとして入れる」案内：機械に合わせて、押す場所を書く（アプリのときは下で消す）
  if (!isApp) {
    document.addEventListener('DOMContentLoaded', function () {
      var ua = navigator.userAgent || '';
      var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
      var android = /Android/.test(ua);
      // iPhone・iPad の共有ボタンの形（四角から上向きの矢印）を、そのまま絵で見せる
      var share = '<svg viewBox="0 0 24 24" width="1.7em" height="1.7em" style="vertical-align:-.5em;margin:0 .2em" aria-label="共有ボタン">' +
        '<path d="M8.5 9.5H6.5v11h11v-11h-2M12 15V3.5M8.3 7.2 12 3.5l3.7 3.7" fill="none" stroke="#007aff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      var t = ios
        ? '📲 共有ボタン' + share + '→「ホーム画面に追加」で、アプリとして使えます。'
        : android
          ? '📲 右上の「︙」→「ホーム画面に追加」（または「アプリをインストール」）で、アプリとして使えます。'
          : '📲 アドレス欄の右はしの「インストール」のマークを押すと、アプリとして使えます。';
      document.querySelectorAll('.pwaHint').forEach(function (el) { el.innerHTML = t; });
    });
  }
  if (!isApp) return;
  var isIOSApp = window.navigator.standalone === true || localStorage.getItem('livesekigae:testApp') === '1';
  var same = function (u) { try { return new URL(u, location.href).origin === location.origin; } catch (e) { return false; } };
  if (isIOSApp) {
    var open0 = window.open;
    window.open = function (u, n, f) {
      if (u && same(u)) { location.href = u; return null; }
      return open0.call(window, u, n, f);
    };
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest && e.target.closest('a[target="_blank"]');
      if (a && a.href && same(a.href)) a.removeAttribute('target');
    }, true);
  }
  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('.pwaHint').forEach(function (el) { el.style.display = 'none'; });
    var page = location.pathname.split('/').pop();
    if (page !== 'teacher.html' && page !== 'board.html') return;
    var h = document.createElement('a');
    h.href = './';
    h.id = 'pwaHome';
    h.title = '最初の画面へ';
    h.textContent = '🏠';
    var base = 'width:30px;height:30px;line-height:30px;text-align:center;flex:none;' +
      'border-radius:50%;background:rgba(255,255,255,.85);box-shadow:0 1px 4px rgba(0,0,0,.25);font-size:17px;text-decoration:none';
    var hd = document.querySelector('#topFix header');
    if (page === 'teacher.html' && hd) {
      // 準備・設定：見出しの左はしに置く（右上のボタンにかぶらないように）
      h.style.cssText = base + ';display:inline-block;margin-right:10px';
      hd.insertBefore(h, hd.firstChild);
    } else {
      // 本番：「音あり」のボタンのとなりに、同じ形のボタンとして置く
      //   （画面の右上のすみは、iPhone・iPad では画面を引き出す操作の場所で、押してもなかなか反応しないため）
      var snd = document.getElementById('sound');
      if (snd && snd.parentElement) {
        var hb = document.createElement('button');
        hb.id = 'pwaHome';
        hb.className = 'small';
        hb.title = '最初の画面へ';
        hb.textContent = '🏠';
        hb.onclick = function () { location.href = './'; };
        snd.parentElement.appendChild(hb);
      } else {
        h.style.cssText = base + ';position:fixed;right:12px;top:12px;z-index:65';
        document.body.appendChild(h);
      }
    }
  });
})();
