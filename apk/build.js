/* بناء ملف APK: أيقونة مرسومة محليا + إعادة تغليف قالب WebView + توقيع v2.
   يعتمد على APKForge (apkforge-core.js) وfflate وAPK_TEMPLATE. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ApkBuild = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DENS = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };

  function b64bytes(b64) {
    var bin = atob(b64), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function canvasBytes(canvas) {
    var durl = canvas.toDataURL('image/png');
    var bin = atob(durl.split(',')[1]);
    var arr = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }

  function slugPkg(name) {
    var ascii = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (ascii.length > 12) ascii = ascii.slice(0, 12);
    if (!ascii) ascii = 'app';
    if (/^[0-9]/.test(ascii)) ascii = 'a' + ascii;
    var h = 5381;
    for (var i = 0; i < String(name).length; i++) h = ((h * 33) ^ String(name).charCodeAt(i)) >>> 0;
    return 'com.agentteam.' + ascii + '_' + h.toString(36).slice(-4);
  }

  /* ---------- رسم الرمز داخل مربع 100×100 ---------- */
  function drawSymbol(ctx, symbol, size, color) {
    var s = size / 100;
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.scale(s, s);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 8;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    var p;
    switch (symbol) {
      case 'bolt':
        p = new Path2D();
        p.moveTo(6, -34); p.lineTo(-18, 6); p.lineTo(2, 6); p.lineTo(-6, 36);
        p.lineTo(20, -6); p.lineTo(0, -6); p.closePath();
        ctx.fill(p);
        break;
      case 'heart':
        p = new Path2D();
        p.moveTo(0, 32);
        p.bezierCurveTo(-42, 4, -30, -32, 0, -14);
        p.bezierCurveTo(30, -32, 42, 4, 0, 32);
        ctx.fill(p);
        break;
      case 'diamond':
        p = new Path2D();
        p.moveTo(0, -34); p.lineTo(32, 0); p.lineTo(0, 34); p.lineTo(-32, 0); p.closePath();
        ctx.fill(p);
        break;
      case 'circle':
        ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.fill();
        break;
      case 'wave':
        ctx.beginPath();
        ctx.moveTo(-34, 10);
        ctx.bezierCurveTo(-18, -22, -2, 30, 14, -4);
        ctx.bezierCurveTo(22, -22, 28, 2, 34, -8);
        ctx.lineWidth = 12; ctx.stroke();
        break;
      case 'grid':
        for (var i = 0; i < 2; i++) for (var j = 0; j < 2; j++) {
          ctx.beginPath();
          ctx.roundRect ? ctx.roundRect(-32 + i * 34, -32 + j * 34, 28, 28, 7)
                        : ctx.rect(-32 + i * 34, -32 + j * 34, 28, 28);
          ctx.fill();
        }
        break;
      case 'leaf':
        p = new Path2D();
        p.moveTo(-24, 26);
        p.bezierCurveTo(-24, -18, 10, -30, 28, -26);
        p.bezierCurveTo(30, 6, 4, 28, -24, 26);
        ctx.fill(p);
        break;
      default: /* star */
        p = new Path2D();
        for (var k = 0; k < 10; k++) {
          var r = k % 2 === 0 ? 36 : 15;
          var a = -Math.PI / 2 + k * Math.PI / 5;
          var x = Math.cos(a) * r, y = Math.sin(a) * r;
          k === 0 ? p.moveTo(x, y) : p.lineTo(x, y);
        }
        p.closePath();
        ctx.fill(p);
    }
    ctx.restore();
  }

  function makeIcon(pack, size) {
    var c = document.createElement('canvas');
    c.width = size; c.height = size;
    var ctx = c.getContext('2d');
    var from = (pack && pack.colors && pack.colors.from) || '#5b7bff';
    var to = (pack && pack.colors && pack.colors.to) || '#a06bff';
    var g = ctx.createLinearGradient(0, 0, size, size);
    g.addColorStop(0, from); g.addColorStop(1, to);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    /* لمعة خفيفة في الأعلى */
    var gl = ctx.createRadialGradient(size * 0.3, size * 0.2, size * 0.05, size * 0.3, size * 0.2, size * 0.85);
    gl.addColorStop(0, 'rgba(255,255,255,.28)');
    gl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gl;
    ctx.fillRect(0, 0, size, size);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.28)';
    ctx.shadowBlur = size * 0.06;
    ctx.shadowOffsetY = size * 0.02;
    drawSymbol(ctx, (pack && pack.symbol) || 'star', size, '#ffffff');
    ctx.restore();
    return c;
  }

  function iconDensities(pack) {
    var base = makeIcon(pack, 512);
    var out = {};
    Object.keys(DENS).forEach(function (k) {
      var s = DENS[k];
      var c = document.createElement('canvas');
      c.width = s; c.height = s;
      c.getContext('2d').drawImage(base, 0, 0, s, s);
      out[k] = canvasBytes(c);
    });
    return out;
  }

  function makeSplash(pack) {
    var c = document.createElement('canvas');
    c.width = 512; c.height = 512;
    var ctx = c.getContext('2d');
    var from = (pack && pack.colors && pack.colors.from) || '#5b7bff';
    var to = (pack && pack.colors && pack.colors.to) || '#a06bff';
    var g = ctx.createLinearGradient(0, 0, 512, 512);
    g.addColorStop(0, from); g.addColorStop(1, to);
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
    drawSymbol(ctx, (pack && pack.symbol) || 'star', 300, 'rgba(255,255,255,.92)');
    return canvasBytes(c);
  }

  /**
   * يبني ملف APK ويعيد Uint8Array.
   * opts: { html, appName, pack }
   */
  function buildApk(opts) {
    if (!window.crypto || !crypto.subtle) {
      return Promise.reject(new Error('التوقيع يحتاج فتح الصفحة عبر https'));
    }
    var name = String(opts.appName || 'تطبيقي').trim().slice(0, 40) || 'تطبيقي';
    var pkg = slugPkg((opts.pack && opts.pack.packageHint) || name);
    var tpl = window.APK_TEMPLATE;
    var files = { 'index.html': new TextEncoder().encode(opts.html) };
    var icons = iconDensities(opts.pack);
    var splash = makeSplash(opts.pack);
    var cfg = {
      mode: 'local',
      orientation: 'portrait',
      barColor: (opts.pack && opts.pack.colors && opts.pack.colors.from) || '#5b7bff'
    };
    return Promise.resolve(window.APKForge.build({
      template: b64bytes(tpl.tpl),
      files: files,
      appName: name,
      pkg: pkg,
      icons: icons,
      config: cfg,
      splash: splash,
      privateKeyB64: tpl.priv,
      certB64: tpl.cert,
      publicKeyB64: tpl.pub,
      labelToReplace: 'تطبيقي',
      packageToReplace: 'com.apkforge.shell'
    })).then(function (bytes) {
      return { bytes: bytes, pkg: pkg, name: name };
    });
  }

  return { buildApk: buildApk, slugPkg: slugPkg, makeIcon: makeIcon, iconDensities: iconDensities, DENS: DENS };
});
