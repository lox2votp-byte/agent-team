/* واجهة المحادثة: شاشة المفتاح، محادثة الوكلاء، بطاقات النتيجة، والتعديلات بعد البناء. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  window.__build = 'b18';   /* بصمة النسخة: تُقرأ في الاختبار للتأكد أن المتصفح لم يحمّل نسخة قديمة */
  var KEY = null;          /* ذاكرة الجلسة فقط */
  var GKEY = null;
  var LS_GKEY = 'agent-team.google-key';
  var AG = {};
  Pipeline.AGENTS.forEach(function (a) { AG[a.id] = a; });

  function avUrl(id) {
    if (window.AVATARS && window.AVATARS[id]) return window.AVATARS[id];
    return 'avatars/' + id + '-round.png';
  }

  var S = { brief: null, code: null, pack: null, version: 0, busy: false };
  var MODELS = [];          /* قائمة النماذج المجانية الحية */
  var MODEL = null;         /* النموذج المختار لهذه الجلسة */
  var VALIDATED = false;
  var REMAINING = null;
  var typings = {};

  /* ---------------- الشاشات ---------------- */
  function show(name) {
    ['welcome', 'key', 'chat'].forEach(function (n) { $('screen-' + n).hidden = (n !== name); });
    if (name === 'chat') setTimeout(function () { $('input').focus(); }, 120);
  }

  function renderTeam() {
    var box = $('teamRow');
    box.innerHTML = '';
    Pipeline.AGENTS.forEach(function (a) {
      var d = document.createElement('div');
      d.className = 'av-item';
      d.innerHTML = '<img src="' + avUrl(a.id) + '" alt="' + a.name + '"><b>' + a.name + '</b><small>' + a.role + '</small>';
      box.appendChild(d);
    });
  }

  /* ---------------- عناصر المحادثة ---------------- */
  function feed() {
    var inner = $('feed').querySelector('.feed-inner');
    if (!inner) { inner = document.createElement('div'); inner.className = 'feed-inner'; $('feed').appendChild(inner); }
    return inner;
  }
  function scrollEnd() {
    var f = $('feed');
    setTimeout(function () { f.scrollTop = f.scrollHeight; }, 40);
  }

  /* تنسيق بسيط آمن: نجوم للخط العريض، شرطات للنقاط، بلا HTML من الخارج */
  function richText(t) {
    var s = String(t == null ? '' : t);
    s = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/^\s*#{1,6}\s*/gm, '');
    s = s.replace(/^\s*[-*]\s+/gm, '• ');
    return s;
  }

  function addMsg(m) {
    var wrap = document.createElement('div');
    var isUser = m.agent === 'user';
    wrap.className = 'msg' + (isUser ? ' user' : '');
    var body = document.createElement('div');
    body.className = 'body';
    if (!isUser) {
      var img = document.createElement('img');
      img.className = 'av'; img.src = avUrl(m.agent); img.alt = AG[m.agent].name;
      wrap.appendChild(img);
    }
    var who = document.createElement('div');
    who.className = 'who';
    who.innerHTML = isUser ? '<b>أنت</b>' : ('<b>' + AG[m.agent].name + '</b><span>' + AG[m.agent].role + '</span>');
    body.appendChild(who);
    var bub = document.createElement('div');
    bub.className = 'bubble';
    bub.innerHTML = richText(m.text);
    if (m.kind === 'note') { bub.className = 'bubble note'; }
    if (m.detail) {
      var dRaw = document.createElement('details');
      dRaw.className = 'raw';
      var sRaw = document.createElement('summary'); sRaw.textContent = 'تفاصيل تقنية من المزوّد';
      var pRaw = document.createElement('pre'); pRaw.textContent = String(m.detail);
      dRaw.appendChild(sRaw); dRaw.appendChild(pRaw);
      bub.appendChild(dRaw);
    }
    if (m.kind === 'code' && m.code) {
      var det = document.createElement('details');
      var sum = document.createElement('summary'); sum.textContent = 'إظهار الكود الكامل';
      var pre = document.createElement('pre'); pre.textContent = m.code;
      det.appendChild(sum); det.appendChild(pre); bub.appendChild(det);
    }
    body.appendChild(bub);
    wrap.appendChild(body);
    feed().appendChild(wrap);
    scrollEnd();
    return wrap;
  }

  var live = {};
  function cleanLine(l) {
    var s = String(l).replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').replace(/[\s|·¦❘❙❚]+$/, '');
    if (/^[^\n:：]{2,14}\s*[:：]\s*$/.test(s)) return null;   /* تسمية بلا قيمة */
    return s;
  }
  function stripNoise(t) {
    return String(t || '').split('\n').map(cleanLine).filter(function (l) {
      if (l === null) return false;
      return !/^\s*(الألوان|الوان)\s*[:：]/.test(l) && !/^\s*ملاحظة\s*[:：]/.test(l);
    }).join('\n');
  }
  /* تحليل جيمس خمسة أسطر مصنّفة. أثناء البث قد يصل السطر الأخير نصف مكتوب،
     فلا نعرضه حتى يكتمل: تظهر الأسطر المكتملة فقط. أما فقرة جيمس العادية فتظهر كلماتها كما تصل. */
  function trimPartialTail(t) {
    var s = String(t || '');
    var labeled = /(^|\n)[^\n:：]{2,14}\s*[:：]/.test(s);
    if (!labeled) return s;
    var lines = s.split('\n');
    if (!/\n$/.test(s)) lines.pop();
    return lines.join('\n').replace(/\n+$/, '');
  }

  function livePaint(agent, text) {
    text = trimPartialTail(stripNoise(text));
    if (!live[agent]) {
      clearTyping(agent);
      live[agent] = addMsg({ agent: agent, text: '' });
      var b0 = live[agent].querySelector('.bubble');
      if (b0) b0.className = 'bubble live';
      if (window.__perf && !window.__perf.firstVisibleMs) {
        window.__perf.firstVisibleMs = Math.round(performance.now() - window.__perf.t0);
      }
    }
    var bub = live[agent].querySelector('.bubble');
    if (bub) bub.innerHTML = richText(text);   /* بلا مؤشر كتابة: كان يبدو كأنه حرف «|» في نهاية السطر */
    scrollEnd();
  }
  function liveDone(agent, text) {
    text = stripNoise(text);
    if (!live[agent]) { livePaint(agent, text); }
    var w = live[agent];
    if (!w) return;
    var bub = w.querySelector('.bubble');
    if (bub) { bub.className = 'bubble'; bub.innerHTML = richText(text); }
    delete live[agent];
    scrollEnd();
  }
  function clearLive(agent) { if (live[agent]) { live[agent].remove(); delete live[agent]; } }

  function addTyping(agentId) {
    if (typings[agentId]) return;
    var wrap = document.createElement('div');
    wrap.className = 'msg';
    wrap.innerHTML = '<img class="av" src="' + avUrl(agentId) + '" alt="">' +
      '<div class="body"><div class="who"><b>' + AG[agentId].name + '</b><span>' + AG[agentId].role + '</span></div>' +
      '<div class="bubble"><span class="typing"><i></i><i></i><i></i></span></div></div>';
    feed().appendChild(wrap);
    typings[agentId] = wrap;
    scrollEnd();
  }
  function typingText(agentId, text) {
    var w = typings[agentId];
    if (!w) return;
    var b = w.querySelector('.bubble');
    if (b) b.textContent = text;
  }
  function clearTyping(agentId) {
    if (typings[agentId]) { typings[agentId].remove(); delete typings[agentId]; }
  }
  function clearAllTyping() { Object.keys(typings).forEach(clearTyping); }

  function setNote(t) { $('composerNote').textContent = t; }

  function toast(msg, isErr) {
    var t = $('toast'); t.textContent = msg; t.className = 'toast on' + (isErr ? ' err' : '');
    clearTimeout(t._h); t._h = setTimeout(function () { t.className = 'toast'; }, 5000);
  }

  /* ---------------- بطاقة النتيجة ---------------- */
  function addCard(pack, code, version, note) {
    var wrap = document.createElement('div');
    wrap.className = 'msg';
    wrap.innerHTML = '<img class="av" src="' + avUrl('olivia') + '" alt="أوليفيا">';
    var body = document.createElement('div');
    body.className = 'body';
    body.innerHTML = '<div class="who"><b>أوليفيا</b><span>التجميع والتسليم</span></div>';

    var card = document.createElement('div');
    card.className = 'card';

    var head = document.createElement('div');
    head.className = 'card-head';
    var cv = document.createElement('canvas'); cv.width = 112; cv.height = 112;
    var icon = ApkBuild.makeIcon(pack, 112);
    cv.getContext('2d').drawImage(icon, 0, 0);
    var h = document.createElement('div');
    h.innerHTML = '<h3>' + esc(pack.appName) + '</h3><small>' + esc(pack.tagline || '') + '</small>';
    var ver = document.createElement('span'); ver.className = 'ver'; ver.textContent = 'نسخة ' + version;
    head.appendChild(cv); head.appendChild(h); head.appendChild(ver);

    var cbody = document.createElement('div');
    cbody.className = 'card-body';
    if (note && note !== (pack.tagline || '')) cbody.innerHTML = '<p class="tag">' + esc(note) + '</p>';

    var acts = document.createElement('div');
    acts.className = 'acts';

    var btnPreview = document.createElement('button');
    btnPreview.className = 'act'; btnPreview.type = 'button'; btnPreview.textContent = 'معاينة ملء الشاشة';
    btnPreview.addEventListener('click', function () { openModal(pack.appName, code); });

    var aCode = document.createElement('a');
    aCode.className = 'act'; aCode.textContent = 'تنزيل الكود';
    var codeBlob = new Blob([code], { type: 'text/html;charset=utf-8' });
    aCode.href = URL.createObjectURL(codeBlob);
    aCode.download = (pack.packageHint || 'app') + '.html';

    var aApk = document.createElement('a');
    aApk.className = 'act primary'; aApk.setAttribute('aria-disabled', 'true');
    aApk.textContent = 'تجهيز APK…';

    acts.appendChild(btnPreview); acts.appendChild(aCode); acts.appendChild(aApk);
    cbody.appendChild(acts);

    var p = document.createElement('p'); p.className = 'card-note'; p.textContent = 'جاري بناء ملف APK وتوقيعه…';
    cbody.appendChild(p);

    card.appendChild(head); card.appendChild(cbody);
    body.appendChild(card);
    wrap.appendChild(body);
    feed().appendChild(wrap);
    scrollEnd();

    ApkBuild.buildApk({ html: code, appName: pack.appName, pack: pack }).then(function (res) {
      var blob = new Blob([res.bytes], { type: 'application/vnd.android.package-archive' });
      aApk.href = URL.createObjectURL(blob);
      aApk.download = (pack.packageHint || 'app') + '.apk';
      aApk.setAttribute('aria-disabled', 'false');
      aApk.textContent = 'تنزيل APK';
      p.textContent = 'APK جاهز: ' + (res.bytes.length / 1048576).toFixed(2) + ' م.ب · الحزمة ' + res.pkg + ' · موقّع v2. لم يُجرَّب التثبيت على جهاز.';
      if (window.__lastRun) window.__lastRun.apkUrl = aApk.href;
    }).catch(function (e) {
      aApk.textContent = 'APK غير متاح';
      p.textContent = 'تعذّر بناء APK: ' + (e && e.message ? e.message : 'خطأ');
    });

    return { card: card, apkLink: aApk };
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function openModal(title, code) {
    $('modalTitle').textContent = title || 'معاينة التطبيق';
    $('modalFrame').srcdoc = injectShim(code, 'modal' + Date.now());
    $('modal').hidden = false;
  }

  /* ---------------- فحص إيما ---------------- */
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
    if (i >= 0) { var end = html.indexOf('>', i) + 1; return html.slice(0, end) + shim + html.slice(end); }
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
    }
    return null;
  }
  function lum(rgb) {
    var a = rgb.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  }
  function contrast(a, b) {
    var l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function staticChecks(html, brief) {
    var checks = [];
    function add(name, ok, detail) { checks.push({ name: name, ok: !!ok, detail: detail || '' }); }
    add('اتجاه الصفحة عربي', /<html[^>]+dir=["']rtl["']/i.test(html), 'يجب <html dir="rtl" lang="ar">');
    add('وسم العرض للهاتف', /<meta[^>]+name=["']viewport["']/i.test(html), 'بدون viewport ستبدو مصغّرة');
    add('حجم معقول', html.length < 900 * 1024, Math.round(html.length / 1024) + ' كيلوبايت');
    var ext = [], re = /(?:src|href)\s*=\s*["'](https?:\/\/[^"']+)["']/gi, mm;
    while ((mm = re.exec(html))) { if (!/w3\.org/i.test(mm[1])) ext.push(mm[1]); }
    add('لا موارد خارجية', ext.length === 0, ext.length ? ('روابط: ' + ext.slice(0, 3).join('، ')) : 'كل شيء داخل الملف');
    var pairs = [], worst = null, ruleRe = /([^{}]{1,200})\{([^{}]*)\}/g, r;
    while ((r = ruleRe.exec(html))) {
      var fg = r[2].match(/(?:^|;)\s*color\s*:\s*([^;]+)/i);
      var bg = r[2].match(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i);
      if (fg && bg) {
        var a = parseColor(fg[1]), b = parseColor(bg[1]);
        if (a && b) { var c = contrast(a, b); pairs.push(c); if (!worst || c < worst.c) worst = { c: c, sel: r[1].trim().slice(0, 40) }; }
      }
    }
    var bad = pairs.filter(function (c) { return c < 3; });
    add('تباين الألوان', bad.length === 0, pairs.length ? (bad.length ? ('أقل تباين ' + worst.c.toFixed(2) + ':1 في «' + worst.sel + '»') : ('أقل تباين ' + Math.min.apply(null, pairs).toFixed(2) + ':1')) : 'لا أزواج صريحة لقياسها');
    if (brief && brief.style) {
      var bt = parseColor(brief.style.text || '#ffffff'), bb = parseColor(brief.style.bg || '#0f172a');
      if (bt && bb) add('تباين النص الأساسي', contrast(bt, bb) >= 3, contrast(bt, bb).toFixed(2) + ':1');
    }
    var interactive = (html.match(/<button|<input|<select|<textarea|onclick=/gi) || []).length;
    add('عناصر تفاعلية', interactive > 0, interactive + ' عنصرا');
    return checks;
  }

  function testApp(html, brief) {
    return new Promise(function (resolve) {
      var errors = [], tag = 't' + Math.random().toString(36).slice(2), done = false;
      var frame = document.createElement('iframe');
      function finish() {
        if (done) return;
        done = true;
        window.removeEventListener('message', onMsg);
        if (frame.parentNode) frame.parentNode.removeChild(frame);
        resolve({ errors: errors.slice(0, 20), checks: staticChecks(html, brief) });
      }
      function onMsg(ev) {
        var d = ev.data;
        if (!d || d.__t !== tag) return;
        if (d.type === 'error') errors.push(String(d.msg).slice(0, 300));
        else if (d.type === 'console') errors.push('console.error: ' + String(d.msg).slice(0, 200));
      }
      window.addEventListener('message', onMsg);
      frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-popups allow-modals');
      frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:390px;height:800px;border:0;visibility:hidden';
      frame.srcdoc = injectShim(html, tag);
      document.body.appendChild(frame);
      setTimeout(finish, 3200);
    });
  }

  /* ---------------- الحكم على الرسالة قبل البناء ---------------- */
  var switchShown = false;
  function switchNote(s) {
    if (switchShown) return;
    switchShown = true;
    addMsg({ agent: 'james', text: 'المسار الأساسي لم يستجب الآن، فتحوّل الفريق تلقائيا إلى ' + s.label + '. لم يتوقف شيء.', kind: 'note' });
  }

  function submitIdea(text) {
    S.busy = true; setBusy(true);
    window.__perf = { t0: performance.now(), firstVisibleMs: null, doneMs: null };
    addMsg({ agent: 'user', text: text });
    setNote('جيمس يقرأ رسالتك…');
    addTyping('james');
    typingText('james', 'يقرأ رسالتك…');
    var switched = false;
    Pipeline.stageIntent(KEY, text, {
      onSwitch: function (s) {
        if (switched) return; switched = true;
        clearTyping('james'); switchNote(s);
      }
    }).then(function (g) {
      clearTyping('james');
      if (g.kind === 'chat') {
        addMsg({ agent: 'james', text: g.reply });
        setNote('اكتب فكرة التطبيق: «تطبيق ملاحظات مع بحث»، «حاسبة بسيطة»، «قائمة مشتريات»…');
        S.busy = false; setBusy(false);
        window.__runState = 'chat';
        return;
      }
      startBuild(g.idea || text);
    }).catch(function (e) {
      clearTyping('james');
      startBuild(text);
    });
  }

  /* ---------------- البناء الأول ---------------- */
  function startBuild(idea) {
    S.busy = true; setBusy(true);
    switchShown = false;
    window.__perf = window.__perf || { t0: performance.now(), firstVisibleMs: null, doneMs: null };
    if (!window.__perf.firstVisibleMs) window.__perf.t0 = performance.now();
    setNote('الفريق يعمل الآن… اترك الصفحة مفتوحة.');
    Pipeline.runPipeline({
      idea: idea, key: KEY, noEcho: true,
      onStatus: function (agent, st) {
        if (window.__perf) (window.__perf.marks = window.__perf.marks || []).push([agent, st, Math.round(performance.now() - (window.__perf.t0 || 0))]);
        if (st === 'work') addTyping(agent); else clearTyping(agent);
      },
      onToken: function (agent, text, final) {
        if (final) liveDone(agent, text); else livePaint(agent, text);
      },
      onMessage: function (m) {
        if (m.agent !== 'user') { clearTyping(m.agent); if (live[m.agent]) clearLive(m.agent); }
        addMsg({ agent: m.agent, text: m.text, kind: m.kind, code: (m.agent === 'michael' ? S.pendingCode : null) });
        if (m.agent === 'michael' && m.kind === 'code') { /* الكود يأتي في البطاقة */ }
      },
      onBrief: function (b) { S.brief = b; },
      onCodeDelta: function (d, total) { typingText('michael', 'يكتب الكود… ' + (total / 1024).toFixed(1) + ' ك.ب'); },
      onSwitch: function (s) { switchNote(s); },
      testFn: testApp
    }).then(function (out) {
      S.brief = out.brief; S.code = out.code; S.pack = out.pack; S.version = 1;
      clearAllTyping();
      var note = (out.brief && out.brief.purpose) || out.pack.tagline || '';
      addCard(out.pack, out.code, 1, note);
      window.__lastRun = { code: out.code, brief: out.brief, pack: out.pack, version: 1, emma: out.emma || null, test: out.test || null, test2: out.test2 || null };
      setNote('يمكنك الآن طلب تعديل: «احذف الشريط العلوي»، «غيّر الألوان»، «أضف زر مشاركة»…');
      setBusy(false);
      if (window.__perf) window.__perf.doneMs = Math.round(performance.now() - window.__perf.t0);
      window.__runState = 'done';
    }).catch(function (e) {
      clearAllTyping();
      addMsg({ agent: 'james', text: (e && e.message ? e.message : 'تعذّر إكمال البناء.') + (e && e.hint ? '\n' + e.hint : '\nاضغط «إعادة» أو غيّر صياغة الفكرة.'), detail: e && e.detail });
      setBusy(false); window.__runState = 'error';
    });
  }

  /* ---------------- التعديل بعد البناء ---------------- */
  function applyEdit(instruction) {
    S.busy = true; setBusy(true);
    switchShown = false;
    addMsg({ agent: 'user', text: instruction });
    setNote('مايكل يطبّق التعديل…');

    var wantsImage = /(صورة|صور|رسم|خلفية|شعار|أيقونة|photo|image|picture|illustration)/i.test(instruction);

    var pre = Promise.resolve({ imgDataUrl: null, note: null });
    if (wantsImage) {
      addTyping('olivia');
      typingText('olivia', 'ترسم الصورة…');
      pre = Pipeline.genImagePollinations(instruction, S.brief).then(function (r) {
        clearTyping('olivia');
        return { imgDataUrl: r.dataUrl, note: 'الصورة: Pollinations (مجاني، بلا مفتاح).' };
      }).catch(function (e1) {
        clearTyping('olivia');
        if (GKEY) {
          return Pipeline.genImage(GKEY, instruction, S.brief).then(function (r) {
            return { imgDataUrl: r.dataUrl, note: 'الصورة: Google AI Studio (بعد رفض Pollinations: ' + (e1.message || '') + ').' };
          }).catch(function (e2) {
            return { imgDataUrl: Pipeline.svgPlaceholder(instruction, S.brief), note: 'تعذّر توليد صورة (' + (e2.message || 'خطأ') + ')، فوضعت رسما بديلا (SVG).' };
          });
        }
        return { imgDataUrl: Pipeline.svgPlaceholder(instruction, S.brief), note: 'تعذّر توليد صورة من Pollinations (' + (e1.message || 'خطأ') + ')، ولا يوجد مفتاح Google، فوضعت رسما بديلا (SVG).' };
      });
    }

    pre.then(function (img) {
      if (img.note) addMsg({ agent: 'olivia', text: img.note });
      addTyping('michael');
      return Pipeline.stageEdit(KEY, S.brief, S.code, instruction, { imgDataUrl: img.imgDataUrl, onSwitch: function (s) { switchNote(s); } }).then(function (r) {
        clearTyping('michael');
        S.code = r.code;
        addMsg({ agent: 'michael', text: 'طبّقت التعديل: ' + instruction + '\nالملف الجديد ' + Math.round(r.code.length / 1024) + ' كيلوبايت.', code: r.code });

        addTyping('emma');
        return testApp(r.code, S.brief).then(function (t) {
          clearTyping('emma');
          var rep = Pipeline.reportText(t);
          addMsg({ agent: 'emma', text: 'أعدت تشغيل النسخة الجديدة.\n' + rep.text });
          if (!rep.errors.length && !rep.failed.length) return t;
          addTyping('emma');
          return Pipeline.stageReview(KEY, S.brief, r.code, rep.text, {}).then(function (rev) {
            clearTyping('emma');
            if (rev.fixed) {
              S.code = rev.code;
              addMsg({ agent: 'emma', text: 'أصلحت: ' + (rev.issues.join('، ') || 'أخطاء ظهرت في التشغيل') + '.' });
              return testApp(rev.code, S.brief).then(function (t2) {
                addMsg({ agent: 'emma', text: 'بعد الإصلاح: ' + (t2.errors.length ? (t2.errors.length + ' خطأ متبقٍ.') : 'لا أخطاء، والفحوص ناجحة.') });
                return t2;
              });
            }
            return t;
          });
        });
      });
    }).then(function (t) {
      S.version += 1;
      addTyping('olivia');
      setTimeout(function () {
        clearTyping('olivia');
        var failed = (t && t.checks || []).filter(function (c) { return !c.ok; });
        addCard(S.pack, S.code, S.version, (S.brief && S.brief.purpose) || S.pack.tagline || '');
        window.__lastRun = window.__lastRun || {};
        window.__lastRun.code = S.code; window.__lastRun.version = S.version;
        setNote('جاهز لتعديل آخر.');
        setBusy(false);
        window.__runState = 'done';
      }, 500);
    }).catch(function (e) {
      clearAllTyping();
      addMsg({ agent: 'michael', text: (e && e.message ? e.message : 'تعذّر تطبيق التعديل.') + (e && e.hint ? '\n' + e.hint : ''), detail: e && e.detail });
      setBusy(false); window.__runState = 'error';
    });
  }

  function setBusy(b) {
    $('btnSend').disabled = b;
    $('input').disabled = b;
    if (!b) setTimeout(function () { $('input').focus(); }, 60);
  }


  function shortModel(id) {
    if (!id) return '';
    return id.replace(/:free$/, '').split('/').pop();
  }

  function showKeyErr(msg) {
    var el = $('keyErr');
    if (!msg) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = msg;
    var opt = $('orOpt');
    if (opt) opt.open = true;
    try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
  }

  function setModelChip() {
    var c = $('chipKey');
    if (KEY && MODEL) {
      c.textContent = shortModel(MODEL) + (REMAINING !== null ? ' · ' + REMAINING : '');
      c.className = 'chip model';
      c.title = MODEL;
    } else if (KEY) {
      c.textContent = 'مفتاح جاهز';
      c.className = 'chip';
    } else if (GKEY) {
      c.textContent = 'Google';
      c.className = 'chip';
      c.title = 'النص عبر مفتاح Google المحفوظ على جهازك، والصور عبر Pollinations المجاني';
    } else {
      c.textContent = 'بدون مفتاح';
      c.className = 'chip';
    }
  }

  function loadModels() {
    if (MODELS.length) return Promise.resolve(MODELS);
    return Pipeline.fetchFreeModels().then(function (list) {
      MODELS = list;
      var sel = $('modelSel');
      sel.innerHTML = '';
      list.forEach(function (m) {
        var o = document.createElement('option');
        o.value = m.id;
        o.textContent = m.name + ' — ' + (m.ctx >= 1000 ? Math.round(m.ctx / 1000) + 'k' : m.ctx) + ' سياق';
        sel.appendChild(o);
      });
      if (!MODEL) MODEL = Pipeline.preferredModel(list);
      if (MODEL) sel.value = MODEL;
      Pipeline.setModel(MODEL);
      $('modelInfo').textContent = list.length + ' نموذجا مجانيا متاحا الآن. النموذج المختار يُستخدم لكل الوكلاء.';
      return list;
    }).catch(function (e) {
      $('modelInfo').textContent = 'تعذّر تحميل قائمة النماذج من OpenRouter. تحقق من الإنترنت ثم أعد المحاولة.';
      return [];
    });
  }

  function verifyKey() {
    if (!KEY) { showKeyErr('ضع مفتاح OpenRouter أولا.'); return Promise.resolve(false); }
    if ($('orOpt')) $('orOpt').open = true;
    $('btnSaveKey').disabled = true;
    $('btnEnterChat').disabled = true;
    showKeyErr('');
    $('keyState').hidden = true;
    var old = $('modelInfo').textContent;
    $('modelInfo').textContent = 'جاري التحقق من المفتاح والنموذج…';
    return loadModels().then(function () {
      if (!MODEL) { $('modelInfo').textContent = old; $('btnSaveKey').disabled = false; $('btnEnterChat').disabled = false; showKeyErr('لا يوجد نموذج مجاني متاح الآن في القائمة.'); return false; }
      return Pipeline.validateKey(KEY, MODEL).then(function (res) {
        $('btnSaveKey').disabled = false;
        $('btnEnterChat').disabled = false;
        if (res.ok) {
          VALIDATED = true;
          REMAINING = (res.remaining === null || res.remaining === undefined) ? null : res.remaining;
          var extra = REMAINING !== null ? (' · المتبقي في المفتاح: ' + REMAINING) : '';
          $('modelInfo').textContent = 'تم التحقق من المفتاح (' + Math.round((res.ms || 0) / 100) / 10 + ' ثانية، بلا استهلاك حصة). النموذج: ' + shortModel(MODEL) + extra;
          $('keyState').hidden = false;
          showKeyErr(REMAINING === 0 ? 'رصيد هذا المفتاح صفر: يمكنك البناء بالنماذج المجانية حتى تنتهي حصتها اليومية، أو الدخول بدون مفتاح في أي وقت.' : '');
          setModelChip();
          return true;
        }
        VALIDATED = false;
        $('modelInfo').textContent = old;
        showKeyErr(res.message);
        setModelChip();
        return false;
      });
    });
  }

  /* ---------------- المفاتيح ---------------- */
  function refreshKeyUI() {
    var kh = $('keylessHint');
    if (kh) kh.textContent = GKEY
      ? 'مفتاح Google محفوظ على هذا الجهاز: الوضع بلا مفتاح سيستخدمه تلقائيا، والصور عبر Pollinations المجاني.'
      : 'بدون مفتاح: حتى 30 رسالة في اليوم لكل شبكة، أي نحو 6 تطبيقات، ونموذج واحد فقط. وإن حفظت مفتاح Google على جهازك يعمل تلقائيا بدلا منه.';
    Pipeline.setKeys({ openrouter: KEY, gemini: GKEY });
    Pipeline.setModel(MODEL);
    $('keyState').hidden = !(KEY && VALIDATED);
    $('gkeyState').hidden = !GKEY;
    setModelChip();
    $('chipKey').style.opacity = (KEY || GKEY) ? '1' : '.75';
  }

  /* ---------------- الإقلاع ---------------- */
  try { GKEY = localStorage.getItem(LS_GKEY) || null; } catch (e) { GKEY = null; }
  renderTeam();
  refreshKeyUI();

  $('btnStart').addEventListener('click', function () { show('key'); loadModels(); });
  $('btnBack').addEventListener('click', function () { show('welcome'); });
  $('btnSaveKey').addEventListener('click', function () {
    var v = $('key').value.trim();
    if (!/^sk-or-[A-Za-z0-9_\-]+$/.test(v)) { showKeyErr('هذا لا يبدو مفتاح OpenRouter (يبدأ بـ sk-or-).'); return; }
    KEY = v; refreshKeyUI();
    verifyKey().then(function (ok) {
      if (ok) {
        $('key').value = '';
        refreshKeyUI();
        show('chat');
        setNote('جاهز. اكتب فكرة تطبيقك في سطر أو سطرين.');
      }
    });
  });

  $('modelSel').addEventListener('change', function () {
    MODEL = this.value || null;
    Pipeline.setModel(MODEL);
    VALIDATED = false;
    refreshKeyUI();
    if (KEY) verifyKey();
  });
  $('btnClearKey').addEventListener('click', function () { KEY = null; refreshKeyUI(); toast('مُسح المفتاح من الذاكرة.'); });
  $('btnSaveGKey').addEventListener('click', function () {
    var btn = this;
    var v = $('gkey').value.trim();
    if (!v) { toast('اكتب مفتاح Google أولا.', true); return; }
    if (!/^[A-Za-z0-9._\-]{20,}$/.test(v)) { toast('هذا لا يبدو مفتاح Google AI Studio صالحا.', true); return; }
    btn.disabled = true;
    var info = $('keylessHint'); var old = info ? info.textContent : '';
    if (info) info.textContent = 'جاري التحقق من مفتاح Google…';
    Pipeline.validateGoogleKey(v).then(function (res) {
      btn.disabled = false;
      if (!res.ok) {
        if (info) info.textContent = old;
        toast(res.message, true);
        return;
      }
      GKEY = v;
      try { localStorage.setItem(LS_GKEY, v); } catch (e) {}
      $('gkey').value = '';
      refreshKeyUI();
      show('chat');
      setNote('جاهز. اكتب فكرة تطبيقك في سطر أو سطرين. (النص عبر مفتاح Google المحفوظ على جهازك، والصور عبر Pollinations المجاني.)');
    });
  });
  $('btnClearGKey').addEventListener('click', function () {
    GKEY = null;
    try { localStorage.removeItem(LS_GKEY); } catch (e) {}
    refreshKeyUI(); toast('مُسح مفتاح Google من هذا الجهاز.');
  });
  $('btnEnterChat').addEventListener('click', function () {
    if (KEY && !VALIDATED) { showKeyErr('لم يتم التحقق من المفتاح بعد. اضغط «حفظ المفتاح» أولا.'); return; }
    if (!KEY && !GKEY) { toast('احفظ مفتاح OpenRouter، أو مفتاح Google، أو ادخل بدون مفتاح.', true); return; }
    show('chat');
    setNote('جاهز. اكتب فكرة تطبيقك في سطر أو سطرين.');
  });
  $('btnNoKey').addEventListener('click', function () {
    KEY = null; MODEL = null; VALIDATED = false; Pipeline.setModel(null); refreshKeyUI();
    show('chat');
    setNote(GKEY ? 'الوضع بلا مفتاح: النص عبر مفتاح Google المحفوظ على جهازك، والصور عبر Pollinations المجاني.' : 'الوضع بلا مفتاح: Pollinations المجاني، حتى 30 ردا في اليوم.');
  });
  $('btnSettings').addEventListener('click', function () { show('key'); });

  $('composer').addEventListener('submit', function (e) {
    e.preventDefault();
    if (S.busy) return;
    var text = $('input').value.trim();
    if (text.length < 3) { toast('اكتب طلبا أوضح.', true); return; }
    $('input').value = '';
    $('input').style.height = 'auto';
    if (!S.code) submitIdea(text);
    else applyEdit(text);
  });
  $('input').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('composer').dispatchEvent(new Event('submit', { cancelable: true })); }
  });
  $('input').addEventListener('input', function () {
    this.style.height = 'auto';
    this.style.height = Math.min(120, this.scrollHeight) + 'px';
  });
  $('btnCloseModal').addEventListener('click', function () { $('modal').hidden = true; $('modalFrame').srcdoc = ''; });

  /* خطافات للاختبار الآلي: نفس شيفرة الفحص ونفس بناء الحزمة */
  window.__testApp = testApp;
  window.__injectShim = injectShim;
  window.__app = {
    setKeys: function (k, g) { KEY = k || null; GKEY = g || null; refreshKeyUI(); },
    seed: function (o) {
      S.brief = o.brief; S.code = o.code; S.pack = o.pack; S.version = o.version || 1; show('chat');
      addMsg({ agent: 'user', text: o.idea || '' });
      addMsg({ agent: 'james', text: 'فهمت الفكرة. التطبيق: «' + o.brief.appName + '» — ' + (o.brief.tagline || '') + '\nالمزايا: ' + (o.brief.features || []).join('، ') });
      addMsg({ agent: 'michael', text: 'كتبت التطبيق كاملا في ملف واحد (' + Math.round(o.code.length / 1024) + ' كيلوبايت).', code: o.code });
      if (o.test) addMsg({ agent: 'emma', text: 'شغّلت التطبيق في إطار اختبار حقيقي.\n' + Pipeline.reportText(o.test).text });
      addCard(o.pack, o.code, S.version, o.pack.tagline || '');
      setNote('يمكنك الآن طلب تعديل: «احذف الشريط العلوي»، «غيّر الألوان»…');
      window.__runState = 'done';
    },
    addMsg: addMsg,
    richText: richText,
    state: function () { return { version: S.version, hasCode: !!S.code, pack: S.pack, busy: S.busy }; }
  };
})();
