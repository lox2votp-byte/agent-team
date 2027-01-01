/* واجهة الموقع: عرض الفريق، تشغيل الخط، الاختبار الحقيقي، وبناء APK. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var KEY = null;              /* في الذاكرة فقط */
  var ABORT = null;
  var lastCode = '';
  var lastBrief = null;
  var lastPack = null;

  var AG = {};
  Pipeline.AGENTS.forEach(function (a) { AG[a.id] = a; });

  /* ---------------- بناء الواجهة ---------------- */
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  function renderTeam() {
    var box = $('team');
    box.innerHTML = '';
    Pipeline.AGENTS.forEach(function (a) {
      var card = el('div', 'agent');
      card.id = 'agent-' + a.id;
      card.innerHTML =
        '<span class="av"><img src="avatars/' + a.id + '-round.png" alt="' + a.name + '"></span>' +
        '<b>' + a.name + '</b><small>' + a.bio + '</small>' +
        '<span class="state"><i></i><span class="st">بانتظار الفكرة</span></span>';
      box.appendChild(card);
    });
    var steps = $('steps');
    steps.innerHTML = '';
    Pipeline.AGENTS.forEach(function (a) {
      var s = el('div', 'step');
      s.id = 'step-' + a.id;
      s.innerHTML = '<img src="avatars/' + a.id + '-round.png" alt=""><span>' + a.name + ' — ' + a.role + '</span>';
      steps.appendChild(s);
    });
  }

  function setStatus(agentId, state, label) {
    var card = $('agent-' + agentId);
    var step = $('step-' + agentId);
    if (card) {
      card.setAttribute('data-active', state === 'work' ? '1' : '0');
      card.setAttribute('data-done', state === 'done' ? '1' : '0');
      card.setAttribute('data-error', state === 'error' ? '1' : '0');
      card.querySelector('.st').textContent = label || (state === 'work' ? 'يعمل الآن' : state === 'done' ? 'انتهى' : state === 'error' ? 'تعذّر' : 'بانتظار');
    }
    if (step) step.setAttribute('data-s', state);
  }

  function avatarFor(id) {
    if (id === 'user') return null;
    var a = AG[id];
    return a ? 'avatars/' + a.id + '-round.png' : null;
  }

  function addMessage(m) {
    var wrap = el('div', 'msg');
    wrap.setAttribute('data-role', m.agent === 'user' ? 'user' : 'agent');
    var body = el('div', 'body');
    var who = el('div', 'who');
    var av = avatarFor(m.agent);
    if (av) {
      var img = el('img', 'av');
      img.src = av;
      img.alt = AG[m.agent].name;
      wrap.appendChild(img);
      who.innerHTML = '<b>' + AG[m.agent].name + '</b> · ' + AG[m.agent].role;
    } else {
      who.innerHTML = '<b>أنت</b>';
    }
    body.appendChild(who);
    var bub = el('div', 'bubble');
    if (m.kind === 'code') {
      bub.textContent = m.text;
      var det = el('details', 'code');
      var sum = el('summary', null, 'إظهار الكود الكامل');
      var pre = el('pre');
      pre.textContent = lastCode;
      det.appendChild(sum);
      det.appendChild(pre);
      bub.appendChild(det);
    } else {
      bub.textContent = m.text;
    }
    body.appendChild(bub);
    wrap.appendChild(body);
    $('transcript').appendChild(wrap);
    wrap.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }

  function toast(msg, isErr) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'toast on' + (isErr ? ' err' : '');
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.className = 'toast'; }, 5200);
  }

  /* ---------------- فحص إيما الحقيقي ---------------- */
  var SHIM = [
    '(function(){',
    'try{window.localStorage.getItem("__t")}catch(e){',
    ' var m={};var mk={getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null},',
    ' setItem:function(k,v){m[k]=String(v)},removeItem:function(k){delete m[k]},clear:function(){m={}},',
    ' key:function(i){return Object.keys(m)[i]||null}};',
    ' Object.defineProperty(mk,"length",{get:function(){return Object.keys(m).length}});',
    ' try{Object.defineProperty(window,"localStorage",{value:mk,configurable:true})}catch(e2){}',
    ' try{Object.defineProperty(window,"sessionStorage",{value:mk,configurable:true})}catch(e3){}',
    '}',
    'try{',
    ' window.addEventListener("error",function(e){parent.postMessage({__t:TAG,type:"error",msg:(e.message||"خطأ")+" (سطر "+(e.lineno||"?")+")"},"*")},true);',
    ' window.addEventListener("unhandledrejection",function(e){parent.postMessage({__t:TAG,type:"error",msg:"وعد مرفوض: "+((e.reason&&e.reason.message)||e.reason)},"*")},true);',
    ' var ce=console.error;console.error=function(){try{parent.postMessage({__t:TAG,type:"console",msg:Array.prototype.map.call(arguments,String).join(" ")},"*")}catch(_){};ce.apply(console,arguments)};',
    '}catch(e){}',
    '})();'
  ].join('\n');

  function injectShim(html, tag) {
    var shim = '<script>' + SHIM.replace(/TAG/g, JSON.stringify(tag)) + '<\/script>';
    var i = html.search(/<head[^>]*>/i);
    if (i >= 0) {
      var end = html.indexOf('>', i) + 1;
      return html.slice(0, end) + shim + html.slice(end);
    }
    return shim + html;
  }

  function parseColor(c) {
    if (!c) return null;
    c = String(c).trim().toLowerCase();
    var m = c.match(/^#([0-9a-f]{3})$/);
    if (m) return [parseInt(m[1][0] + m[1][0], 16), parseInt(m[1][1] + m[1][1], 16), parseInt(m[1][2] + m[1][2], 16)];
    m = c.match(/^#([0-9a-f]{6})$/);
    if (m) return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)];
    m = c.match(/^rgba?\(([^)]+)\)$/);
    if (m) {
      var p = m[1].split(',').map(function (x) { return parseFloat(x); });
      if (p.length >= 3 && (p.length < 4 || p[3] >= 0.85)) return [p[0] | 0, p[1] | 0, p[2] | 0];
      return null;
    }
    return null;
  }

  function lum(rgb) {
    var a = rgb.map(function (v) {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  }

  function contrast(a, b) {
    var l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function staticChecks(html, brief) {
    var checks = [];
    function add(name, ok, detail) { checks.push({ name: name, ok: !!ok, detail: detail || '' }); }

    add('اتجاه الصفحة عربي', /<html[^>]+dir=["']rtl["']/i.test(html), 'يجب أن يكون <html dir="rtl" lang="ar">');
    add('وسم العرض للهاتف', /<meta[^>]+name=["']viewport["']/i.test(html), 'بدون viewport ستبدو الصفحة مصغّرة على الهاتف');
    add('حجم معقول', html.length < 600 * 1024, 'الحجم ' + Math.round(html.length / 1024) + ' كيلوبايت');

    var ext = [];
    var re = /(?:src|href)\s*=\s*["'](https?:\/\/[^"']+)["']/gi, mm;
    while ((mm = re.exec(html))) {
      if (!/w3\.org/i.test(mm[1])) ext.push(mm[1]);
    }
    add('لا موارد خارجية', ext.length === 0, ext.length ? ('روابط خارجية: ' + ext.slice(0, 3).join('، ')) : 'كل شيء داخل الملف');

    /* تباين الألوان المعلنة */
    var pairs = [], worst = null;
    var ruleRe = /([^{}]{1,200})\{([^{}]*)\}/g, r;
    while ((r = ruleRe.exec(html))) {
      var decls = r[2];
      var fg = decls.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i);
      var bg = decls.match(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i);
      if (fg && bg) {
        var a = parseColor(fg[1]), b = parseColor(bg[1]);
        if (a && b) {
          var c = contrast(a, b);
          pairs.push(c);
          if (!worst || c < worst.c) worst = { c: c, sel: r[1].trim().slice(0, 40), fg: fg[1].trim(), bg: bg[1].trim() };
        }
      }
    }
    var bad = pairs.filter(function (c) { return c < 3; });
    add('تباين الألوان', bad.length === 0,
      pairs.length ? (bad.length ? ('أقل تباين ' + (worst ? worst.c.toFixed(2) : '?') + ':1 في «' + worst.sel + '»') : ('أقل تباين ' + Math.min.apply(null, pairs).toFixed(2) + ':1')) : 'لم أجد أزواج ألوان صريحة لقياسها');

    /* تباين ألوان الموجز */
    if (brief && brief.style) {
      var bt = parseColor(brief.style.text || '#ffffff');
      var bb = parseColor(brief.style.bg || '#0f172a');
      if (bt && bb) {
        var bc = contrast(bt, bb);
        add('تباين النص الأساسي', bc >= 3, 'النسبة ' + bc.toFixed(2) + ':1 بين ' + brief.style.text + ' و' + brief.style.bg);
      }
    }

    /* عناصر تفاعلية */
    var interactive = (html.match(/<button|<input|<select|<textarea|onclick=/gi) || []).length;
    add('عناصر تفاعلية', interactive > 0, interactive + ' عنصرا');

    return checks;
  }

  function testApp(html, brief) {
    return new Promise(function (resolve) {
      var errors = [];
      var tag = 't' + Math.random().toString(36).slice(2);
      var done = false;
      function finish() {
        if (done) return;
        done = true;
        window.removeEventListener('message', onMsg);
        if (frame && frame.parentNode) frame.parentNode.removeChild(frame);
        resolve({ errors: errors.slice(0, 20), checks: staticChecks(html, brief) });
      }
      function onMsg(ev) {
        var d = ev.data;
        if (!d || d.__t !== tag) return;
        if (d.type === 'error') errors.push(String(d.msg).slice(0, 300));
        else if (d.type === 'console') errors.push('console.error: ' + String(d.msg).slice(0, 200));
      }
      window.addEventListener('message', onMsg);
      var frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-popups allow-modals');
      frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:390px;height:800px;border:0;visibility:hidden';
      frame.srcdoc = injectShim(html, tag);
      document.body.appendChild(frame);
      setTimeout(finish, 3200);
    });
  }

  /* ---------------- التحميل ---------------- */
  function download(blob, name) {
    var u = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = u; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 10000);
  }

  function fmtSize(n) { return (n / 1048576).toFixed(2) + ' م.ب'; }

  /* ---------------- التشغيل ---------------- */
  function run() {
    var idea = $('idea').value.trim();
    if (!KEY) { openKey(true); toast('ضع مفتاح OpenRouter أولا.', true); return; }
    if (idea.length < 8) { toast('اكتب فكرة أوضح قليلا (سطر واحد يكفي).', true); return; }

    $('run').hidden = false;
    $('result').hidden = true;
    $('transcript').innerHTML = '';
    lastCode = ''; lastBrief = null; lastPack = null;
    window.__lastRun = null;
    window.__runState = 'running';
    Pipeline.AGENTS.forEach(function (a) { setStatus(a.id, 'idle', 'بانتظار الدور'); });
    $('start').disabled = true;
    $('stop').hidden = false;
    $('run').scrollIntoView({ behavior: 'smooth', block: 'start' });

    ABORT = new AbortController();

    Pipeline.runPipeline({
      idea: idea,
      key: KEY,
      signal: ABORT.signal,
      onStatus: function (agent, state, label) { setStatus(agent, state, label); },
      onMessage: function (m) {
        if (m.agent === 'michael' && m.kind === 'code') lastCode = '';
        addMessage(m);
      },
      onBrief: function (b) { lastBrief = b; },
      testFn: testApp
    }).then(function (out) {
      lastCode = out.code;
      lastBrief = out.brief;
      lastPack = out.pack;
      showResult(out);
    }).catch(function (e) {
      console.error(e);
      var aborted = e && e.name === 'AbortError';
      window.__runState = aborted ? 'aborted' : 'error';
      toast(aborted ? 'أوقفت العمل.' : ('توقف البناء: ' + (e && e.message ? e.message : 'خطأ غير معروف')), !aborted);
      addMessage({ agent: 'james', text: aborted ? 'أوقفت العمل بناء على طلبك.' : ('تعذّر إكمال البناء: ' + (e && e.message ? e.message : 'خطأ') + '\nجرّب مرة أخرى، أو غيّر صياغة الفكرة.'), kind: 'text' });
      $('start').disabled = false;
      $('stop').hidden = true;
    });
  }

  function showResult(out) {
    $('result').hidden = false;
    $('appName').textContent = out.pack.appName;
    $('appTag').textContent = out.pack.tagline || out.brief.tagline || '';
    var pkg = ApkBuild.slugPkg(out.pack.packageHint || out.pack.appName);
    $('appPkg').textContent = pkg;

    /* الأيقونة الكبيرة */
    var big = $('iconBig');
    var src = ApkBuild.makeIcon(out.pack, 256);
    var ctx = big.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    ctx.drawImage(src, 0, 0);

    /* المعاينة */
    var pv = $('preview');
    pv.srcdoc = injectShim(out.code, 'pv' + Date.now());

    /* الكود */
    var codeBlob = new Blob([out.code], { type: 'text/html;charset=utf-8' });
    var hl = $('htmlLink');
    hl.href = URL.createObjectURL(codeBlob);
    hl.download = (out.pack.packageHint || 'app') + '.html';

    var notes = [];
    if (out.emma && out.emma.issues && out.emma.issues.length) notes.push('ما أصلحته إيما: ' + out.emma.issues.join('، ') + '.');
    var t = out.test || {};
    var failed = (t.checks || []).filter(function (c) { return !c.ok; });
    notes.push('فحص إيما: ' + ((t.errors || []).length) + ' خطأ تشغيل، و' + ((t.checks || []).length - failed.length) + '/' + (t.checks || []).length + ' فحصا ناجحا.');
    if (failed.length) notes.push('ملاحظات متبقية: ' + failed.map(function (c) { return c.name; }).join('، ') + '.');
    notes.push('ما لا تستطيع إيما فحصه: الشكل البصري، صحة المحتوى، وسلوك التطبيق على جهاز حقيقي.');
    $('emmaNotes').innerHTML = notes.map(function (n) { return '• ' + escapeHtml(n); }).join('<br>');

    $('apkProg').hidden = false;
    $('apkProg').querySelector('i').style.width = '18%';
    $('apkNote').textContent = 'جاري تجهيز ملف APK (الأيقونة، التغليف، التوقيع)…';
    $('apkLink').setAttribute('aria-disabled', 'true');
    $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });

    ApkBuild.buildApk({ html: out.code, appName: out.pack.appName, pack: out.pack }).then(function (res) {
      var blob = new Blob([res.bytes], { type: 'application/vnd.android.package-archive' });
      var url = URL.createObjectURL(blob);
      var a = $('apkLink');
      a.href = url;
      a.download = (out.pack.packageHint || 'app') + '.apk';
      a.setAttribute('aria-disabled', 'false');
      $('apkSize').textContent = ' — ' + fmtSize(res.bytes.length);
      $('apkProg').querySelector('i').style.width = '100%';
      $('apkNote').textContent = 'ملف APK جاهز: ' + fmtSize(res.bytes.length) + '، موقّع بمخطط v2، الحزمة ' + res.pkg + '.';
      window.__lastRun = {
        code: out.code, brief: out.brief, pack: out.pack, pkg: res.pkg,
        apkUrl: url, apkSize: res.bytes.length,
        emma: out.emma || null, test: out.test || null, test2: out.test2 || null,
        finalText: out.finalText || '', models: out.modelsUsed || []
      };
      window.__runState = 'done';
      $('start').disabled = false;
      $('stop').hidden = true;
    }).catch(function (e) {
      console.error(e);
      window.__runState = 'apk-error';
      $('apkNote').textContent = 'تعذّر بناء APK: ' + (e && e.message ? e.message : 'خطأ');
      $('start').disabled = false;
      $('stop').hidden = true;
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------------- المفتاح ---------------- */
  function openKey(force) {
    var p = $('keyPanel');
    if (force) p.hidden = false;
    else p.hidden = !p.hidden;
    if (!p.hidden) $('key').focus();
  }

  function saveKey() {
    var v = $('key').value.trim();
    if (!/^sk-or-[A-Za-z0-9_\-]+$/.test(v)) { toast('هذا لا يبدو مفتاح OpenRouter (يبدأ بـ sk-or-).', true); return; }
    KEY = v;
    $('key').value = '';
    $('keyPanel').hidden = true;
    $('keyBtn').className = 'keybtn on';
    $('keyBtn').textContent = 'المفتاح جاهز ✓';
    toast('تم. المفتاح في ذاكرة الصفحة فقط.');
  }

  function clearKey() {
    KEY = null;
    $('keyBtn').className = 'keybtn';
    $('keyBtn').textContent = 'مفتاح OpenRouter';
    $('key').value = '';
    toast('مُسح المفتاح من الذاكرة.');
  }

  /* ---------------- الإقلاع ---------------- */
  renderTeam();
  $('keyBtn').addEventListener('click', function () { openKey(false); });
  $('keySave').addEventListener('click', saveKey);
  $('keyClear').addEventListener('click', clearKey);
  $('key').addEventListener('keydown', function (e) { if (e.key === 'Enter') saveKey(); });
  $('start').addEventListener('click', run);
  $('stop').addEventListener('click', function () {
    if (ABORT) ABORT.abort();
    $('stop').hidden = true;
  });
  if (!window.crypto || !crypto.subtle) {
    toast('هذا المتصفح لا يدعم التوقيع عبر WebCrypto، فلن يعمل بناء APK.', true);
  }

  /* خطافات للاختبار الآلي: نفس شيفرة الفحص التي تستخدمها إيما، ونفس شيفرة بناء الحزمة */
  window.__testApp = testApp;
  window.__injectShim = injectShim;
})();
