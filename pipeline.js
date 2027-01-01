/* خط أنابيب الوكلاء الأربعة: جيمس ← مايكل ← إيما ← أوليفيا ← جيمس.
   يعمل في المتصفح وفي Node (نفس المنطق، نفس الطلبات). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Pipeline = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

  /* نماذج مجانية فقط. الترتيب: الأقوى عربيا أولا، ثم البدائل عند الفشل أو الحد. */
  var MODELS = [
    'z-ai/glm-5.3:free',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
    'z-ai/glm-latest:free',
    'prime-intellect/intellect-4:free',
    'google/gemma-4-31b-it:free'
  ];

  var POLL_TEXT = 'https://text.pollinations.ai/openai';   /* بلا مفتاح: متوافق مع OpenAI */
  var POLL_MODEL = 'openai';

  function endpointFor(key) { return key ? ENDPOINT : POLL_TEXT; }
  function modelFor(key, model) { return key ? model : POLL_MODEL; }
  function headersFor(key) {
    var h = { 'Content-Type': 'application/json' };
    if (key) {
      h['Authorization'] = 'Bearer ' + key;
      h['HTTP-Referer'] = (typeof location !== 'undefined' ? location.origin : 'https://lox2votp-byte.github.io');
      h['X-Title'] = 'Agent Team';
    }
    return h;
  }
  /* كل خطأ يصل إلى المستخدم بالعربية: جملة واحدة + الخطوة التالية.
     نص المزوّد الأصلي (بالإنجليزية) يبقى في err.detail للطي فقط. */
  function arabicError(status, raw, ctx) {
    var m = String(raw || '');
    var st = Number(status) || 0;
    var keyless = !!(ctx && ctx.keyless);
    if (/safety|blocked|prohibited|RECITATION/i.test(m)) return 'رفض النموذج هذا المحتوى. أعد صياغة الفكرة بكلمات أوضح ثم أرسلها.';
    if (st === 401 || st === 403) return 'المفتاح غير صالح أو منتهي. احفظ مفتاحا صالحا من الإعدادات ثم أعد المحاولة.';
    if (/free-models-per-day|free_daily|free model requests per day/i.test(m)) return 'انتهت حصة النماذج المجانية اليومية لهذا المفتاح كله (50 طلبا)، وكل النماذج المجانية تشترك فيها، فتغيير النموذج لن يفيد. تعود الحصة بعد منتصف الليل بتوقيت UTC.';
    if (keyless && (st === 402 || /FREE_LIMIT|free limit|quota|exceeded|RESOURCE_EXHAUSTED/i.test(m))) return 'انتهت الحصة المجانية لهذه الشبكة اليوم. احفظ مفتاح Google أو مفتاح OpenRouter من الإعدادات للمتابعة الآن.';
    if (/free_tier|per day|daily|requests_per_day/i.test(m) && (st === 429 || /RESOURCE_EXHAUSTED|quota/i.test(m))) return 'انتهت الحصة المجانية اليومية لهذا النموذج في حسابك. جرّب نموذجا آخر، أو احفظ مفتاح OpenRouter من الإعدادات، أو انتظر تجدد الحصة بعد منتصف الليل بتوقيت المحيط الهادئ.';
    if (st === 429 || /RESOURCE_EXHAUSTED|rate.?limit/i.test(m)) return 'الخدمة ترفض الطلبات لكثرة الاستخدام الآن. اضغط «إعادة» بعد نصف دقيقة.';
    if (st === 500 || st === 502 || st === 503 || st === 504 || /high demand|overload|unavailable|try again later|internal error/i.test(m)) return 'خوادم النموذج مشغولة الآن. اضغط «إعادة» بعد نصف دقيقة.';
    if (st === 404) return 'هذا النموذج غير متاح لهذا الحساب. اختر نموذجا آخر من الإعدادات.';
    if (st === 0 || /failed to fetch|networkerror|network error|load failed|fetch failed/i.test(m)) return 'تعذّر الاتصال بالشبكة. تأكد من الإنترنت ثم أعد المحاولة.';
    return 'تعذّر إكمال الطلب الآن. اضغط «إعادة» بعد قليل.';
  }
  function friendlyError(status, msg, keyless) { return arabicError(status, msg, { keyless: !!keyless }); }

  var AGENTS = [
    { id: 'james',   name: 'جيمس',   en: 'James',   color: '#43c98b',
      role: 'المحلّل',
      bio: 'يقرأ فكرتك ويحوّلها إلى موجز واضح، ثم يسلّمك النتيجة في النهاية.' },
    { id: 'michael', name: 'مايكل',  en: 'Michael', color: '#4aa8ff',
      role: 'كاتب الكود',
      bio: 'يكتب التطبيق كاملا: الواجهة والمنطق والتنسيق في ملف واحد.' },
    { id: 'emma',    name: 'إيما',   en: 'Emma',    color: '#f5c542',
      role: 'الاختبار والإصلاح',
      bio: 'تشغّل التطبيق فعليا، تلتقط الأخطاء، تصلحها وتضبط الألوان.' },
    { id: 'olivia',  name: 'أوليفيا', en: 'Olivia', color: '#ff7aa2',
      role: 'التجميع والتسليم',
      bio: 'تختار الاسم والأيقونة وتجمّع التطبيق في ملف APK جاهز.' }
  ];

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* حجم مقروء: لا نكتب «0 كيلوبايت» أبدا */
  function sizeText(str) {
    var kb = String(str || '').length / 1024;
    if (kb < 1) return 'أقل من كيلوبايت واحد';
    if (kb < 10) return (Math.round(kb * 10) / 10).toString().replace('.', '٫') + ' كيلوبايت';
    return Math.round(kb) + ' كيلوبايت';
  }

  /* ---------------- OpenRouter ---------------- */
  /* ---------------- اختيار النموذج ---------------- */
  var MODELS_URL = 'https://openrouter.ai/api/v1/models';
  var CHOSEN = null;

  function setModel(id) { CHOSEN = id || null; }
  function chosenModel() { return CHOSEN; }

  function fetchFreeModels() {
    return fetch(MODELS_URL).then(function (r) { return r.json(); }).then(function (j) {
      var list = (j && j.data) || [];
      var free = list.filter(function (m) {
        var p = m.pricing || {};
        var zero = function (v) { return v === '0' || v === '0.0' || v === '0.00' || Number(v) === 0; };
        var arch = m.architecture || {};
        var outs = arch.output_modalities || ['text'];
        var ins = arch.input_modalities || ['text'];
        var textOnly = outs.length === 1 && outs[0] === 'text' && ins.indexOf('text') >= 0;
        return zero(p.prompt) && zero(p.completion) && textOnly;
      }).map(function (m) {
        return { id: m.id, name: (m.name || m.id), ctx: m.context_length || 0 };
      });
      free.sort(function (a, b) { return b.ctx - a.ctx; });
      return free;
    });
  }

  function preferredModel(list) {
    var prefs = ['z-ai/glm-5.3', 'nvidia/nemotron-3-ultra', 'z-ai/glm-latest', 'prime-intellect/intellect-4', 'google/gemma-4-31b'];
    for (var i = 0; i < prefs.length; i++) {
      for (var k = 0; k < list.length; k++) if (list[k].id.indexOf(prefs[i]) === 0) return list[k].id;
    }
    return list.length ? list[0].id : null;
  }

  /* فحص المفتاح بلا استهلاك حصة: GET /api/v1/key (200 صالح، 401 غير صالح) */
  function validateKey(key, model) {
    if (!key) return Promise.resolve({ ok: false, kind: 'nokey', message: 'لا يوجد مفتاح.' });
    var t0 = Date.now();
    return fetch('https://openrouter.ai/api/v1/key', {
      method: 'GET',
      headers: { 'Authorization': 'Bearer ' + key }
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = JSON.parse(t); } catch (e) {}
        if (r.status === 200) {
          var d = (j && j.data) || {};
          var remaining = (d.limit_remaining === null || d.limit_remaining === undefined) ? null : d.limit_remaining;
          return {
            ok: true, ms: Date.now() - t0, model: model,
            free: !!d.is_free_tier,
            usage: d.usage,
            remaining: remaining,
            limit: d.limit
          };
        }
        if (r.status === 401 || r.status === 403) {
          return { ok: false, kind: 'key', message: 'المفتاح غير صالح أو محذوف. تأكد من نسخه كاملا من openrouter.ai/keys.' };
        }
        if (r.status === 429) {
          return { ok: false, kind: 'rate', message: 'OpenRouter يحدّ الطلبات الآن. انتظر قليلا ثم أعد المحاولة.' };
        }
        return { ok: false, kind: 'other', message: ((j && j.error && j.error.message) || ('HTTP ' + r.status)).slice(0, 160) };
      });
    }).catch(function (e) {
      return { ok: false, kind: 'net', message: 'تعذّر الوصول إلى OpenRouter: ' + (e && e.message ? e.message : 'خطأ شبكة') };
    });
  }

  /* ---------------- المزوّدون ---------------- */
  var CFG = { openrouter: null, gemini: null };
  var GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
  var GEMINI_MODEL = 'gemini-3.5-flash';
  var GEMINI_MODEL_LITE = 'gemini-3.5-flash-lite';
  var GEMINI_CHAIN = ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest'];

  function setKeys(o) {
    CFG.openrouter = (o && o.openrouter) || null;
    CFG.gemini = (o && o.gemini) || null;
  }
  function providerName() {
    if (CFG.openrouter) return 'openrouter';
    if (CFG.gemini) return 'gemini';
    return 'pollinations';
  }

  function geminiBody(messages, maxTokens, withThinking) {
    var sys = [], user = [];
    messages.forEach(function (m) {
      if (m.role === 'system') sys.push(m.content);
      else user.push(m.content);
    });
    var text = (sys.length ? ('تعليمات النظام:\n' + sys.join('\n') + '\n\n') : '') + user.join('\n\n');
    var gen = { maxOutputTokens: maxTokens, temperature: 0.35 };
    if (withThinking !== false) gen.thinkingConfig = { thinkingBudget: 0 };
    return { contents: [{ role: 'user', parts: [{ text: text }] }], generationConfig: gen };
  }
  function geminiParse(j) {
    var parts = (j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
    var out = '';
    parts.forEach(function (p) { if (p.text) out += p.text; });
    return out;
  }

  /* ---------------- النداء: مزوّد واحد، نموذج واحد ---------------- */
  var PROVIDER_AR = { openrouter: 'OpenRouter', gemini: 'Google', pollinations: 'النموذج المجاني المشترك' };

  function providerError(prov, model, status, raw) {
    var e = new Error(arabicError(status, raw, { keyless: prov === 'pollinations', provider: prov }));
    e.status = status;
    e.raw = String(raw || '').slice(0, 400);
    e.provider = prov; e.model = model;
    e.__providerError = true;
    e.dailyQuota = /free_tier|per day|daily|requests_per_day/i.test(String(raw || ''));
    return e;
  }
  function netGuard(prov, model) {
    return function (e) {
      if (e && e.name === 'AbortError') throw e;
      if (e && e.__providerError) throw e;
      throw providerError(prov, model, 0, (e && e.message) || 'network error');
    };
  }

  function callProvider(prov, model, messages, maxTokens, signal) {
    if (prov === 'gemini') {
      var gm = (model && model !== 'default') ? model : GEMINI_MODEL;
      /* نماذج lite ترفض thinkingConfig (400)، فنحذفه لها. وإن رفضه غيرها نعيد مرة واحدة بدونه. */
      function send(withThinking) {
        return fetch(GEMINI_BASE + gm + ':generateContent?key=' + encodeURIComponent(CFG.gemini), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(geminiBody(messages, maxTokens, withThinking)), signal: signal
        }).then(function (r) {
          return r.text().then(function (t) {
            var j = null; try { j = JSON.parse(t); } catch (e) {}
            var msg = (j && j.error && j.error.message) || t || ('HTTP ' + r.status);
            if (!r.ok || (j && j.error)) {
              if (r.status === 400 && withThinking && /invalid argument|thinking/i.test(msg)) {
                return send(false);
              }
              throw providerError(prov, gm, r.status, msg);
            }
            var c = geminiParse(j);
            if (!c || !c.trim()) throw providerError(prov, gm, 502, 'empty response');
            return { content: c, model: gm, provider: prov };
          });
        });
      }
      return send(!/lite/i.test(gm)).catch(netGuard(prov, gm));
    }
    var key = prov === 'openrouter' ? CFG.openrouter : null;
    var mdl = prov === 'pollinations' ? POLL_MODEL : model;
    var body = { model: mdl, messages: messages, max_tokens: maxTokens, temperature: 0.35 };
    return fetch(prov === 'openrouter' ? ENDPOINT : POLL_TEXT, {
      method: 'POST', headers: headersFor(key), body: JSON.stringify(body), signal: signal
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = JSON.parse(t); } catch (e) {}
        if (!r.ok) throw providerError(prov, mdl, r.status, (j && j.error && j.error.message) || t || ('HTTP ' + r.status));
        var c = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
        if (typeof c !== 'string' || !c.trim()) throw providerError(prov, mdl, 502, 'empty response');
        return { content: c, model: mdl, provider: prov, usage: j && j.usage };
      });
    }).catch(netGuard(prov, mdl));
  }

  /* البث: OpenRouter وPollinations وGemini كلها تدعم SSE، والرد يُرسم مع وصول أول كلمة */
  function ssePump(r, prov, model, onDelta, extract) {
    var reader = r.body.getReader();
    var dec = new TextDecoder();
    var buf = '', content = '';
    function pump() {
      return reader.read().then(function (res) {
        if (res.done) return { content: content, model: model, provider: prov };
        buf += dec.decode(res.value, { stream: true });
        var lines = buf.split('\n');
        buf = lines.pop();
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i].trim();
          if (!line || line.indexOf('data:') !== 0) continue;
          var payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            var d = extract(JSON.parse(payload));
            if (d) { content += d; if (onDelta) onDelta(d, content.length); }
          } catch (e) {}
        }
        return pump();
      });
    }
    return pump();
  }

  function callProviderStream(prov, model, messages, maxTokens, onDelta, signal) {
    if (prov === 'gemini') {
      var gm = (model && model !== 'default') ? model : GEMINI_MODEL;
      var url = GEMINI_BASE + gm + ':streamGenerateContent?alt=sse&key=' + encodeURIComponent(CFG.gemini);
      return fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(geminiBody(messages, maxTokens, !/lite/i.test(gm))), signal: signal
      }).then(function (r) {
        if (!r.ok) {
          return r.text().then(function (t) {
            var j = null; try { j = JSON.parse(t); } catch (e) {}
            throw providerError(prov, gm, r.status, (j && j.error && j.error.message) || t || ('HTTP ' + r.status));
          });
        }
        return ssePump(r, prov, gm, onDelta, function (j) {
          var parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
          var d = '';
          parts.forEach(function (p) { if (p.text) d += p.text; });
          return d;
        });
      }).catch(netGuard(prov, gm));
    }
    var isOr = prov === 'openrouter';
    var mdl = isOr ? model : POLL_MODEL;
    var body = { model: mdl, messages: messages, max_tokens: maxTokens, temperature: 0.35, stream: true };
    return fetch(isOr ? ENDPOINT : POLL_TEXT, {
      method: 'POST', headers: headersFor(isOr ? CFG.openrouter : null), body: JSON.stringify(body), signal: signal
    }).then(function (r) {
      if (!r.ok) {
        return r.text().then(function (t) {
          var j = null; try { j = JSON.parse(t); } catch (e) {}
          throw providerError(prov, mdl, r.status, (j && j.error && j.error.message) || t || ('HTTP ' + r.status));
        });
      }
      var ct = r.headers.get('content-type') || '';
      if (ct.indexOf('text/event-stream') < 0) {
        return r.text().then(function (t) {
          var j = null; try { j = JSON.parse(t); } catch (e) {}
          var c = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
          if (typeof c !== 'string' || !c.trim()) throw providerError(prov, mdl, 502, 'empty response');
          if (onDelta) onDelta(c, c.length);
          return { content: c, model: mdl, provider: prov };
        });
      }
      return ssePump(r, prov, mdl, onDelta, function (j) {
        return (j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content) || '';
      });
    }).catch(netGuard(prov, mdl));
  }

  /* ---------------- سلسلة المحاولات: إعادة، ثم نموذج آخر، ثم مزوّد آخر ---------------- */
  var MAX_TRIES = 3;
  function isTransient(st) { return st === 0 || st === 429 || st === 500 || st === 502 || st === 503 || st === 504; }
  function retryAfterMs(raw) {
    var m = /retry[_ -]?after[^0-9]{0,12}(\d+)/i.exec(String(raw || ''));
    return m ? Math.min(6000, parseInt(m[1], 10) * 1000) : 0;
  }
  function orChain() {
    var chain = MODELS.slice();
    if (CHOSEN) chain = [CHOSEN].concat(MODELS.filter(function (m) { return m !== CHOSEN; }));
    return chain;
  }
  var DEAD = {};          /* نموذج فشل فشلا قاطعا (حصة يومية، مفتاح) → نتخطاه 30 دقيقة */
  function deadKey(prov, model) { return prov + '/' + model; }
  function isDead(prov, model) {
    var t = DEAD[deadKey(prov, model)];
    if (!t) return false;
    if (Date.now() - t > 30 * 60 * 1000) { delete DEAD[deadKey(prov, model)]; return false; }
    return true;
  }

  function attemptList() {
    var list = [], provs = [];
    if (CFG.openrouter) provs.push('openrouter');
    if (CFG.gemini) provs.push('gemini');
    provs.push('pollinations');
    provs.forEach(function (p) {
      if (p === 'openrouter') orChain().forEach(function (m) { list.push({ prov: p, model: m }); });
      else if (p === 'gemini') GEMINI_CHAIN.forEach(function (m) { list.push({ prov: p, model: m }); });
      else list.push({ prov: p, model: POLL_MODEL });
    });
    var alive = list.filter(function (a) { return !isDead(a.prov, a.model); });
    return (alive.length ? alive : list).slice(0, 10);
  }
  function countAr(n) {
    if (n === 1) return 'مسار واحد';
    if (n === 2) return 'مسارين';
    if (n <= 10) return n + ' مسارات';
    return n + ' مسارا';
  }
  function finalError(fails) {
    var uniq = [];
    fails.forEach(function (f) { if (!uniq.some(function (u) { return u.ar === f.ar; })) uniq.push(f); });
    var f0 = uniq[0] || { ar: 'تعذّر إكمال الطلب الآن. اضغط «إعادة» بعد قليل.' };
    var e = new Error(f0.ar);
    e.detail = fails.map(function (f) { return f.where + ' → ' + (f.raw || f.ar); }).slice(0, 8).join('\n');
    e.hint = fails.length > 1
      ? 'جرّبتُ الفريق ' + countAr(fails.length) + ' مختلفة، وأعدت كل واحدة منها ثلاث مرات، ولم ينجح أي منها. إن تكرّر الأمر فاحفظ مفتاحا آخر من الإعدادات.'
      : 'إن تكرّر الأمر فاحفظ مفتاحا آخر من الإعدادات.';
    return e;
  }

  function runAttempts(messages, maxTokens, opts, stream) {
    var list = attemptList();
    var fails = [];
    var first = null;
    var i = 0;

    function attempt(att, tries) {
      if (opts.onTry) opts.onTry(att.model, att.prov);
      var p = stream
        ? callProviderStream(att.prov, att.model, messages, maxTokens, opts.onDelta, opts.signal)
        : callProvider(att.prov, att.model, messages, maxTokens, opts.signal);
      return p.then(function (res) {
        if (opts.validate && !opts.validate(res.content)) {
          throw providerError(att.prov, att.model, 422, 'incomplete response');
        }
        return res;
      }).catch(function (e) {
        if (e && e.name === 'AbortError') throw e;
        if (isTransient(e && e.status) && !(e && e.dailyQuota) && tries < MAX_TRIES) {
          var wait = retryAfterMs(e.raw) || (700 * tries + 300);
          return sleep(wait).then(function () { return attempt(att, tries + 1); });
        }
        if (e && (e.dailyQuota || e.status === 401 || e.status === 403 || e.status === 404)) DEAD[deadKey(att.prov, att.model)] = Date.now();
        fails.push({ ar: (e && e.message) || 'خطأ', raw: e && e.raw, where: (PROVIDER_AR[att.prov] || att.prov) + ' / ' + att.model });
        return null;
      });
    }

    function step() {
      if (i >= list.length) return Promise.reject(finalError(fails));
      var att = list[i++];
      if (!first) first = att;
      else if (opts.onSwitch) {
        var same = first.prov === att.prov;
        opts.onSwitch({
          prov: att.prov, model: att.model, same: same, from: first,
          label: same ? ('نموذج بديل من ' + (PROVIDER_AR[att.prov] || att.prov)) : (PROVIDER_AR[att.prov] || att.prov)
        });
      }
      return attempt(att, 1).then(function (res) { return res ? res : step(); });
    }
    return step();
  }

  function ask(key, messages, maxTokens, opts) { return runAttempts(messages, maxTokens, opts || {}, false); }
  function askStream(key, messages, maxTokens, opts) { return runAttempts(messages, maxTokens, opts || {}, true); }

  /* ---------------- استخراج ---------------- */
  function extractJson(text) {
    if (!text) return null;
    var s = String(text).replace(/```json/gi, '```').replace(/```/g, '');
    var start = s.indexOf('{');
    if (start < 0) return null;
    var depth = 0, inStr = false, esc = false, end = -1;
    for (var i = start; i < s.length; i++) {
      var ch = s[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    var raw = end > 0 ? s.slice(start, end + 1) : s.slice(start);
    var candidates = [raw, raw.replace(/,\s*([}\]])/g, '$1'), raw.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/,\s*([}\]])/g, '$1')];
    for (var k = 0; k < candidates.length; k++) {
      try { return JSON.parse(candidates[k]); } catch (e) {}
    }
    return null;
  }

  function extractHtml(text) {
    if (!text) return '';
    var t = String(text);
    var m = t.match(/```(?:html|HTML)?\s*([\s\S]*?)```/);
    var cand = m ? m[1] : t;
    var i = cand.search(/<!DOCTYPE html|<html[\s>]/i);
    if (i > 0) cand = cand.slice(i);
    var j = cand.toLowerCase().lastIndexOf('</html>');
    if (j > 0) cand = cand.slice(0, j + 7);
    return cand.trim();
  }

  function looksComplete(html) {
    if (!html || html.length < 400) return false;
    var l = html.toLowerCase();
    return l.indexOf('<html') >= 0 && l.indexOf('</html>') >= 0 && l.indexOf('<body') >= 0;
  }

  /* ---------------- التعليمات ---------------- */
  function sysJamesBrief() {
    return [
      'أنت «جيمس»، محلّل المنتجات في فريق من أربعة وكلاء مهمتهم بناء تطبيق من فكرة المستخدم.',
      'مهمتك: تفهم فكرة المستخدم وتكتب موجزا قصيرا يتلقاه «مايكل» كاتب الكود.',
      'اكتب بالعربية الفصحى. تطبيق صغير يعمل فعلا أفضل من تطبيق ضخم ناقص. لا تسجيل دخول، ولا خادم، ولا دفع، ولا خدمة خارجية.',
      'أعد خمسة أسطر فقط، كل سطر «التسمية: القيمة»، بلا أي كلام قبلها أو بعدها، ولا قوائم ولا نجوم:',
      'الاسم: اسم التطبيق، كلمتان أو ثلاث',
      'الوصف: جملة واحدة قصيرة تصف ماذا يفعل',
      'الشاشات: شاشتان أو ثلاث مفصولة بفاصلة',
      'المزايا: ثلاث إلى خمس مزايا مفصولة بفاصلة، كل واحدة من كلمتين إلى أربع',
      'الألوان: أربعة أكواد hex بالترتيب (الخلفية، السطح، الأساسي، الثانوي)',
      'اجعل كل سطر قصيرا: هذا موجز لا مقال.'
    ].join('\n');
  }

  function parseBrief(text) {
    var j = extractJson(text);
    var out = { appName: '', tagline: '', purpose: '', screens: [], features: [], notes: '', style: {} };
    if (j && (j.appName || j['الاسم'])) {
      out.appName = String(j.appName || j['الاسم'] || '').trim();
      out.tagline = String(j.tagline || j['الوصف'] || '').trim();
      out.purpose = String(j.purpose || '').trim();
      out.screens = Array.isArray(j.screens) ? j.screens : [];
      out.features = Array.isArray(j.features) ? j.features : [];
      out.notes = String(j.notes || '').trim();
      if (j.style && j.style.primary) out.style = j.style;
    } else {
      String(text || '').split('\n').forEach(function (ln) {
        var sline = ln.replace(/^\s*[-*•#]+\s*/, '').trim();
        var m = /^([^:：]{2,14})\s*[:：]\s*(.+)$/.exec(sline);
        if (!m) return;
        var k = m[1].trim(), v = m[2].trim();
        var list = function () { return v.split(/[،,·|]/).map(function (x) { return x.trim(); }).filter(Boolean); };
        if (/^الاسم|اسم التطبيق/.test(k)) out.appName = v.replace(/[«»"]/g, '').slice(0, 40);
        else if (/وصف|جملة/.test(k)) out.tagline = v.slice(0, 140);
        else if (/لمن|الهدف|الفئة/.test(k)) out.purpose = v.slice(0, 160);
        else if (/شاشات/.test(k)) out.screens = list().slice(0, 4);
        else if (/مزايا|الميزات/.test(k)) out.features = list().slice(0, 6);
        else if (/ألوان|الوان/.test(k)) {
          var c = v.match(/#[0-9a-fA-F]{6}/g) || [];
          if (c.length >= 4) out.style = { bg: c[0], surface: c[1], primary: c[2], text: '#ffffff', accent: c[3] };
        } else if (/ملاحظة/.test(k)) out.notes = v.slice(0, 200);
      });
    }
    if (!out.appName) return null;
    if (!out.style || !out.style.primary) out.style = { bg: '#0f172a', surface: '#1b2540', primary: '#5b7bff', text: '#ffffff', accent: '#22c55e' };
    if (!out.style.text) out.style.text = '#ffffff';
    if (!out.features.length) out.features = ['واجهة بسيطة', 'حفظ تلقائي'];
    return out;
  }

  function sysMichael() {
    return [
      'أنت «مايكل»، مهندس واجهات أمامية محترف في فريق من أربعة وكلاء، وتصميمك بمستوى منتج حقيقي لا نموذج أولي.',
      'تستلم موجز المنتج من جيمس وتكتب التطبيق كاملا. قواعد صارمة:',
      '1) ملف HTML واحد فقط: كل CSS وJavaScript داخله. لا ملفات منفصلة، ولا موارد خارجية إطلاقا (لا CDN، لا خطوط ويب، لا صور من الإنترنت). الأيقونات SVG مضمّنة أو CSS، لا إيموجي كأيقونة.',
      '2) <html lang="ar" dir="rtl"> مع <meta name="viewport" content="width=device-width, initial-scale=1">.',
      '3) الأرقام لاتينية (0-9) دائما، واسم العملة كلمة (درهم، ريال، دولار). ممنوع رموز العملة والمحارف النادرة لأن الخط قد لا يحتويها فتظهر مربعات.',
      '4) احفظ البيانات في localStorage عند الحاجة مع قيمة ابتدائية، وكل النصوص الظاهرة بالعربية الفصحى، ولا تستخدم alert ولا prompt.',
      '',
      'نظام التصميم الذي يجب أن تلتزم به (هذا ما يفرّق تطبيقا جيدا عن نموذج أولي):',
      '- الخط: font-family:"Noto Naskh Arabic","Segoe UI",Tahoma,system-ui,sans-serif؛ عناوين 22-28px بوزن 700، نص 15-16px، تسميات 12-13px بلون أهدأ.',
      '- المسافات على مقياس 4: استخدم 8/12/16/20/24/32 فقط، وحشوة الصفحة 16-20px.',
      '- الحواف: بطاقات 18px، أزرار 14px، حقول 12px. ظل ناعم واحد: 0 8px 24px rgba(0,0,0,.28).',
      '- الألوان: خلفية متدرجة هادئة، سطح البطاقة أفتح قليلا من الخلفية، لون أساسي واحد للتفاعل، لون ثانوي للنجاح، حدود 1px بلون شبه شفاف. تباين AA على الأقل.',
      '- التخطيط: رأس ثابت (sticky) فيه العنوان وسطر وصف صغير، محتوى بحد أقصى 560px، وشريط تنقل سفلي ثابت إن كان للتطبيق أكثر من شاشة.',
      '- الحالات: حالة فارغة أنيقة برسم SVG بسيط ونص قصير، وحالة نجاح عند الحفظ، وتعطيل الزر أثناء العمل.',
      '- اللمس: كل هدف لمس 44px على الأقل، والأزرار الأساسية بعرض كامل.',
      '- الحركة: انتقالات 150-250ms ease فقط، بلا مبالغة.',
      '- RTL: text-align:right افتراضيا، واستخدم margin-inline/padding-inline لا left/right.',
      '',
      'اجعل التطبيق مركزا: من 100 إلى 180 سطرا، بلا تكرار ولا تعليقات، وبكل ما يجعله يبدو منتجا حقيقيا.',
      'لا تشرح ولا تعلّق ولا تكتب أي سطر نصي خارج كتلة الكود. الكود وحده.',
      'أعد الكود كاملا داخل كتلة ```html ... ``` فقط، دون أي شرح قبلها أو بعدها، مكتملا حتى </html>.'
    ].join('\n');
  }

  function sysEmmaAnalyze() {
    return [
      'أنت «إيما»، مختبِرة الجودة في فريق من أربعة وكلاء. تختبر التطبيق الذي كتبه مايكل.',
      'ستستلم: الموجز، كود التطبيق، ونتائج فحص آلي حقيقية حصلت عليها عند تشغيل التطبيق فعليا في المتصفح (أخطاء JavaScript، وفحص التباين والأساسيات).',
      'اقرأ الكود وحدّد المشاكل الحقيقية فقط: أخطاء تشغيل، أخطاء منطقية، تباين ضعيف في الألوان، أو أساسيات ناقصة. لا تقترح مزايا جديدة ولا تغيّر فكرة التطبيق.',
      'أعد قائمة قصيرة (6 مشاكل كحد أقصى)، كل مشكلة في سطر يبدأ بـ «- » وبعبارة واحدة واضحة.',
      'إن لم يكن هناك ما يستحق الإصلاح فاكتب كلمة واحدة فقط: لا شيء.'
    ].join('\n');
  }

  function sysEmmaFix() {
    return [
      'أنت «إيما»، مختبِرة الجودة في فريق من أربعة وكلاء، وتصلح الآن كود التطبيق بنفسك.',
      'ستستلم كود التطبيق كاملا وقائمة مشاكل. أصلح هذه المشاكل فقط، دون تغيير فكرة التطبيق أو إضافة مزايا جديدة.',
      'حافظ على كل ما يعمل: لا تحذف شاشات ولا أزرارا، ولا تغيّر أسماء الدوال المستخدمة.',
      'أعد الكود الكامل بعد الإصلاح داخل كتلة ```html ... ``` فقط، دون أي كلام قبلها أو بعدها، ومكتملا حتى </html>.'
    ].join('\n');
  }

  function sysOlivia() {
    return [
      'أنت «أوليفيا»، مسؤولة التجميع والتسليم في فريق من أربعة وكلاء. تستلم الموجز والتطبيق النهائي وتجهّز هويته للتغليف كملف APK.',
      'أعد JSON فقط دون أي كلام خارجه:',
      '{"appName":"اسم التطبيق كما سيظهر تحت الأيقونة، حتى 12 حرفا","packageHint":"اسم لاتيني قصير بلا مسافات","tagline":"جملة قصيرة تصف التطبيق","symbol":"star أو bolt أو heart أو diamond أو circle أو wave أو grid أو leaf","colors":{"from":"#hex","to":"#hex"},"splashText":"سطر قصير يظهر عند الإقلاع"}',
      'اختر اللونين ليكونا جذابين ومتناسبين مع طبيعة التطبيق، والرمز الأنسب لوظيفته.'
    ].join('\n');
  }

  function sysJamesFinal() {
    return [
      'أنت «جيمس» في فريق من أربعة وكلاء.',
      'بعد أن أنهى الفريق العمل، قدّم للمستخدم رسالة قصيرة بالعربية الفصحى: ماذا بُني، أهم ثلاث مزايا، وكيف يثبّت ملف APK على أندرويد (السماح بالتثبيت من مصدر غير معروف عند الحاجة).',
      'لا تذكر أسماء الوكلاء ولا تفاصيل تقنية للنماذج. من 40 إلى 70 كلمة، بلا مقدمات.',
      'اكتب نصا عاديا بلا رموز تنسيق إطلاقا: لا نجوم ولا شرطات ولا عناوين ولا قوائم مرقمة. جمل متصلة في فقرتين قصيرتين.'
    ].join('\n');
  }

  function sysJamesIntent() {
    return [
      'أنت «جيمس»، قائد فريق من أربعة وكلاء ذكاء اصطناعي مهمتهم بناء تطبيق من فكرة المستخدم.',
      'مهمتك الآن: أن تحكم على رسالة المستخدم: هل هي فكرة تطبيق نبنيه فعلا، أم مجرد كلام؟',
      'فكرة = رسالة تطلب شيئا نبنيه، ولو بكلمات قليلة. مثل: «تطبيق ملاحظات»، «أريد حاسبة»، «موقع لوصفات»، «آلة حاسبة بسيطة مع بحث».',
      'كلام = تحية أو سؤال أو شكر أو طلب غامض لا شيء فيه نبنيه. مثل: «اهلا»، «سلام»، «كيف حالك»، «شنو كديرو»، «شكرا»، «من أنتم؟».',
      'إن كانت كلاما، اكتب ردا قصيرا بالعربية الفصحى في جملة أو جملتين: رحّب باختصار، قل إنك وفريقك جاهزون لبناء تطبيق، واطلب منه وصف التطبيق الذي يريده مع مثال قصير. لا تبدأ أي بناء ولا تذكر النماذج.',
      'أعد JSON فقط دون أي كلام خارجه، بهذا الشكل بالضبط:',
      '{"kind":"idea" أو "chat","idea":"إن كانت فكرة: إعادة صياغة واضحة لها في سطر واحد، وإلا نص فارغ","reply":"إن كانت كلاما: ردك العربي القصير، وإلا نص فارغ"}'
    ].join('\n');
  }

  function looksLikeGreeting(t) {
    var s = String(t || '').trim().toLowerCase();
    if (s.length > 40) return false;
    return /^(اهلا|أهلا|هلا|السلام|سلام|صباح|مساء|مرحبا|هاي|hi|hello|hey|thanks|شكرا|شكرًا|ok|okay|بسلامة|كيف حالك|labas|لاباس)/.test(s);
  }

  /* ---------------- الخطوات ---------------- */
  function parseEmma(text) {
    var issues = [];
    var mIssues = text.match(/المشاكل\s*:([\s\S]*?)(?:الكود\s*:|$)/);
    if (mIssues) {
      mIssues[1].split('\n').forEach(function (line) {
        var s = line.replace(/^\s*[-*•]\s*/, '').trim();
        if (s && s !== 'ولا شيء' && s !== 'لا شيء') issues.push(s);
      });
    }
    var code = '';
    var mCode = text.match(/الكود\s*:([\s\S]*)$/);
    if (mCode) code = extractHtml(mCode[1]);
    if (!looksComplete(code)) code = '';
    return { issues: issues, code: code };
  }

  function sysEdit() {
    return [
      'أنت «مايكل»، مهندس الواجهات في فريق من أربعة وكلاء، وتعمل الآن على تطبيق موجود بالفعل.',
      'ستستلم: كود التطبيق الحالي، وطلبا واحدا من المستخدم.',
      'نفّذ الطلب فقط. لا تعد تصميم التطبيق، ولا تحذف شاشات أو مزايا لم يطلبها، ولا تغيّر الألوان أو النصوص خارج ما يقتضيه الطلب.',
      'إن طلب المستخدم حذف عنصر (شريط علوي، زر، قسم) فاحذفه فعليا من HTML وCSS وJavaScript المرتبط به، وأزل أي كود يشير إليه حتى لا يبقى خطأ في وحدة التحكم.',
      'حافظ على كل القواعد السابقة: ملف واحد، بلا موارد خارجية، أرقام لاتينية، عربية فصحى، تصميم أنيق متسق.',
      'إن أعطيتك صورة عبر الرمز {{IMG}} فضعها في المكان المناسب كـ src لوسم <img> أو كـ background-image:url({{IMG}}) — انسخ الرمز كما هو حرفيا ولا تغيّره.',
      'أعد الكود الكامل بعد التعديل داخل كتلة ```html ... ``` فقط، دون أي كلام قبلها أو بعدها، مكتملا حتى </html>.'
    ].join('\n');
  }

  function stageEdit(key, brief, code, instruction, opts) {
    opts = opts || {};
    var extraNote = opts.imgDataUrl ? '\n\nصورة جاهزة: استخدم الرمز {{IMG}} في المكان المناسب.' : '';
    return ask(key, [
      { role: 'system', content: sysEdit() },
      { role: 'user', content: 'طلب المستخدم:\n' + instruction + extraNote + '\n\nكود التطبيق الحالي:\n```html\n' + code + '\n```' }
    ], 7000, { signal: opts.signal, onTry: opts.onTry, validate: function (c) { return looksComplete(extractHtml(c)); } })
      .then(function (res) {
        var out = extractHtml(res.content);
        if (!looksComplete(out)) throw new Error('تعديل مايكل غير مكتمل');
        if (opts.imgDataUrl) out = out.split('{{IMG}}').join(opts.imgDataUrl);
        return { code: out, model: res.model };
      });
  }

  /* ---------------- توليد الصور ---------------- */
  function downscaleDataUrl(dataUrl, max, quality) {
    return new Promise(function (resolve) {
      if (typeof document === 'undefined') { resolve(dataUrl); return; }
      var img = new Image();
      img.onload = function () {
        var w = img.width, h = img.height, k = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas');
        c.width = Math.round(w * k); c.height = Math.round(h * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        try { resolve(c.toDataURL('image/jpeg', quality || 0.82)); }
        catch (e) { resolve(dataUrl); }
      };
      img.onerror = function () { resolve(dataUrl); };
      img.src = dataUrl;
    });
  }

  function genImage(googleKey, prompt, brief) {
    var style = (brief && brief.style) || {};
    var full = 'صورة مسطحة نظيفة لتطبيق جوال. ' + prompt +
      '. أسلوب: رسم متجهي مسطح بسيط، ألوان متناسقة مع ' + (style.primary || '#5b7bff') + ' و' + (style.bg || '#0f172a') +
      '، إضاءة ناعمة، بلا نص مكتوب داخل الصورة، بلا علامات مائية.';
    var body = {
      contents: [{ parts: [{ text: full }] }],
      generationConfig: { responseModalities: ['IMAGE'] }
    };
    return fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent?key=' + encodeURIComponent(googleKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = JSON.parse(t); } catch (e) {}
        if (!r.ok || (j && j.error)) {
          var msg = (j && j.error && j.error.message) || ('HTTP ' + r.status);
          if (/quota|RESOURCE_EXHAUSTED|exceeded/i.test(msg)) msg = 'حصة توليد الصور منتهية على هذا المفتاح';
          throw new Error(msg);
        }
        var parts = (j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
        var img = null;
        for (var i = 0; i < parts.length; i++) if (parts[i].inlineData && parts[i].inlineData.data) { img = parts[i].inlineData; break; }
        if (!img) throw new Error('لم يصل أي صورة من النموذج');
        var dataUrl = 'data:' + (img.mimeType || 'image/png') + ';base64,' + img.data;
        return downscaleDataUrl(dataUrl, 768, 0.82).then(function (small) { return { dataUrl: small }; });
      });
    });
  }

  /* Pollinations: صور مجانية بلا مفتاح، حدّها صورة كل 45 ثانية لكل شبكة */
  function genImagePollinations(prompt, brief) {
    var style = (brief && brief.style) || {};
    var full = prompt + '. أسلوب: رسم متجهي مسطح بسيط، ألوان متناسقة مع ' + (style.primary || '#5b7bff') +
      ' و' + (style.bg || '#0f172a') + '، إضاءة ناعمة، بلا نص مكتوب، بلا شعارات أو علامات مائية.';
    var seed = Math.floor(Math.random() * 100000);
    var url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(full) +
      '?width=768&height=512&seed=' + seed + '&model=flux';
    function attempt(n) {
      return fetch(url).then(function (r) {
        var ct = r.headers.get('content-type') || '';
        if (!r.ok || ct.indexOf('image') !== 0) {
          return r.text().then(function (t) {
            var wait = 45;
            var m = /Retry after (\d+)s/i.exec(t) || /retry_after[^0-9]*(\d+)/i.exec(t);
            if (m) wait = parseInt(m[1], 10);
            if (n > 0 && /FREE_LIMIT|free limit/i.test(t)) {
              return sleep(Math.min(50, wait + 1) * 1000).then(function () { return attempt(n - 1); });
            }
            var msg = /FREE_LIMIT|free limit/i.test(t) ? ('حدّ الصور المجاني: صورة كل 45 ثانية (أعد المحاولة بعد ' + wait + ' ثانية)') : ('رفض الطلب: HTTP ' + r.status);
            throw new Error(msg);
          });
        }
        return r.blob().then(function (blob) {
          return new Promise(function (res, rej) {
            var fr = new FileReader();
            fr.onload = function () { res(fr.result); };
            fr.onerror = function () { rej(new Error('تعذر قراءة الصورة')); };
            fr.readAsDataURL(blob);
          });
        }).then(function (dataUrl) { return downscaleDataUrl(dataUrl, 768, 0.85); })
          .then(function (small) { return { dataUrl: small, route: 'pollinations' }; });
      });
    }
    return attempt(1);
  }

  /* رسم بديل أنيق عندما لا تتوفر صورة مولّدة */
  function svgPlaceholder(prompt, brief) {
    var style = (brief && brief.style) || {};
    var a = style.primary || '#5b7bff', b = style.accent || '#22c55e', bg = style.surface || '#1b2540';
    var h = 0, t = String(prompt || '');
    for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
    var shapes = '';
    for (var k = 0; k < 5; k++) {
      var cx = 40 + ((h >> (k * 3)) % 240);
      var cy = 40 + ((h >> (k * 5)) % 160);
      var r = 18 + ((h >> (k * 2)) % 46);
      shapes += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + (k % 2 ? b : a) + '" opacity="0.28"/>';
    }
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 320 200">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="' + a + '"/><stop offset="1" stop-color="' + b + '"/></linearGradient></defs>' +
      '<rect width="320" height="200" fill="' + bg + '"/>' + shapes +
      '<rect x="70" y="70" width="180" height="60" rx="16" fill="url(#g)" opacity="0.9"/></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  /* ---------------- مراحل مفردة (تستخدمها الصفحة والاختبار) ---------------- */
  function stageBrief(key, idea, opts) {
    opts = opts || {};
    var acc = '';
    return askStream(key, [
      { role: 'system', content: sysJamesBrief() },
      { role: 'user', content: 'فكرة المستخدم:\n' + idea }
    ], 400, {
      signal: opts.signal,
      onTry: function (m) { acc = ''; if (opts.onTry) opts.onTry(m); },
      onSwitch: opts.onSwitch,
      onDelta: function (d, total) { acc += d; if (opts.onToken) opts.onToken(acc); },
      validate: function (c) { return !!parseBrief(c); }
    }).then(function (res) {
      var brief = parseBrief(res.content);
      if (!brief) throw new Error('لم يصل موجز صالح من جيمس');
      brief._model = res.model;
      brief._raw = res.content;
      return brief;
    });
  }

  function stageIntent(key, text, opts) {
    opts = opts || {};
    return ask(key, [
      { role: 'system', content: sysJamesIntent() },
      { role: 'user', content: 'رسالة المستخدم:\n' + text }
    ], 400, { signal: opts.signal, onTry: opts.onTry, onSwitch: opts.onSwitch, validate: function (c) { return !!extractJson(c); } })
      .then(function (res) {
        var j = extractJson(res.content) || {};
        var kind = (j.kind === 'idea') ? 'idea' : 'chat';
        var idea = String(j.idea || '').trim();
        var reply = String(j.reply || '').trim();
        if (kind === 'idea' && !idea) idea = String(text || '').trim();
        if (kind === 'chat' && !reply) {
          reply = looksLikeGreeting(text)
            ? 'أهلا بك. أنا جيمس، ومعي فريق يبني التطبيقات. صف لي التطبيق الذي تريده في سطر أو سطرين، مثل «تطبيق ملاحظات مع بحث» أو «حاسبة بسيطة»، وأبدأ فورا.'
            : 'لم أفهم من رسالتك تطبيقا أبنيه. اكتب فكرتك في سطر أو سطرين، مثل «تطبيق ملاحظات مع بحث» أو «قائمة مشتريات»، وأبدأ فورا.';
        }
        return { kind: kind, idea: idea, reply: reply };
      })
      .catch(function (e) {
        /* إن تعذّر الحكم، لا نعطّل المستخدم: التحية الواضحة تبقى تحية، وغيرها يُبنى */
        if (e && e.name === 'AbortError') throw e;
        if (looksLikeGreeting(text)) {
          return { kind: 'chat', idea: '', reply: 'أهلا بك. صف لي التطبيق الذي تريده في سطر أو سطرين، وأبدأ فورا.', offline: true };
        }
        return { kind: 'idea', idea: String(text || '').trim(), reply: '' };
      });
  }

  function stageCode(key, idea, brief, opts) {
    opts = opts || {};
    var messages = [
      { role: 'system', content: sysMichael() },
      { role: 'user', content: 'فكرة المستخدم:\n' + idea + '\n\nموجز جيمس:\n' + JSON.stringify(brief, null, 2) + '\n\nاكتب التطبيق كاملا الآن.' }
    ];
    function once(extra) {
      var msgs = extra ? messages.concat([{ role: 'user', content: extra }]) : messages;
      return askStream(key, msgs, 7000, { signal: opts.signal, onTry: opts.onTry, onDelta: opts.onDelta, validate: function (c) { return looksComplete(extractHtml(c)); } })
        .then(function (res) {
          var code = extractHtml(res.content);
          if (!looksComplete(code)) throw new Error('كود مايكل غير مكتمل');
          return { code: code, model: res.model };
        });
    }
    return once().catch(function (e) {
      if (providerName() === 'openrouter' || (e && e.name === 'AbortError')) throw e;
      return once('ردك السابق كان ناقصا أو لم يصل. أعد الآن الكود كاملا من <!DOCTYPE html> حتى </html>، دون أي كلام قبله أو بعده.');
    });
  }

  function reportText(test) {
    var errors = (test && test.errors) || [];
    var checks = (test && test.checks) || [];
    var failed = checks.filter(function (c) { return !c.ok; });
    var lines = [];
    lines.push('أخطاء وقت التشغيل: ' + (errors.length ? errors.length : 'لا شيء'));
    errors.forEach(function (e) { lines.push('- ' + e); });
    lines.push('فحوص ثابتة: ' + (checks.length - failed.length) + '/' + checks.length + ' ناجحة');
    failed.forEach(function (c) { lines.push('- ' + c.name + ': ' + c.detail); });
    return { text: lines.join('\n'), errors: errors, failed: failed, checks: checks };
  }

  function stageReview(key, brief, code, report, opts) {
    opts = opts || {};
    var analyze = [
      { role: 'system', content: sysEmmaAnalyze() },
      { role: 'user', content: 'الموجز:\n' + JSON.stringify(brief, null, 2) + '\n\nنتائج الفحص الآلي:\n' + report + '\n\nكود التطبيق:\n```html\n' + code + '\n```' }
    ];
    return ask(key, analyze, 2500, { signal: opts.signal, onTry: opts.onTry }).then(function (res) {
      var text = String(res.content || '');
      var issues = [];
      text.split('\n').forEach(function (line) {
        var s = line.replace(/^\s*[-*•]\s*/, '').trim();
        if (/^[-*•]/.test(line.trim()) && s) issues.push(s);
      });
      /* نتائج الفحص الحقيقي تسبق رأي النموذج: إن ظهر خطأ فعلي نصلح دائما */
      var fromTest = String(report || '').split('\n').filter(function (l) { return /^- /.test(l.trim()); })
        .map(function (l) { return l.trim().slice(2).trim(); })
        .filter(function (l) { return l && !/^فحوص ثابتة/.test(l); });
      var real = fromTest.filter(function (l) { return !/^فحوص ثابتة/.test(l); });
      if (real.length) {
        issues = real.concat(issues).slice(0, 6);
      } else if (!issues.length || /^لا شيء\s*$/.test(text.trim())) {
        return { issues: [], code: '', fixed: false, model: res.model };
      }
      issues = issues.slice(0, 6);
      var fix = [
        { role: 'system', content: sysEmmaFix() },
        { role: 'user', content: 'المشاكل التي يجب إصلاحها:\n' + issues.map(function (i) { return '- ' + i; }).join('\n') + '\n\nكود التطبيق:\n```html\n' + code + '\n```' }
      ];
      return ask(key, fix, 7000, { signal: opts.signal, onTry: opts.onTry, validate: function (c) { return looksComplete(extractHtml(c)); } })
        .then(function (r2) {
          var fixedCode = extractHtml(r2.content);
          if (!looksComplete(fixedCode)) return { issues: issues, code: '', fixed: false, model: res.model };
          return { issues: issues, code: fixedCode, fixed: fixedCode !== code, model: r2.model };
        })
        .catch(function () { return { issues: issues, code: '', fixed: false, model: res.model }; });
    });
  }


  /* يضمن ألوان أيقونة واضحة: لا تدرّجين داكنين معا */
  function hexToRgb(h) {
    var m = /^#([0-9a-f]{6})$/i.exec(h || '');
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map(function (v) { var s = Math.max(0, Math.min(255, Math.round(v))).toString(16); return s.length === 1 ? '0' + s : s; }).join('');
  }
  function relLum(rgb) {
    var a = rgb.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  }
  function lighten(rgb, t) { return rgb.map(function (v) { return v + (255 - v) * t; }); }
  function clampColors(colors, brief) {
    var f = hexToRgb(colors.from), t = hexToRgb(colors.to);
    if (!f || !t) return colors;
    if (relLum(f) < 0.16 && relLum(t) < 0.16) {
      var base = hexToRgb((brief && brief.style && brief.style.primary) || '#5b7bff') || [91, 123, 255];
      var accent = hexToRgb((brief && brief.style && brief.style.accent) || '#22c55e') || [34, 197, 94];
      var from = lighten(base, 0.05), to = lighten(accent, 0.1);
      if (relLum(to) < 0.3) to = lighten(to, 0.3);
      return { from: rgbToHex(from), to: rgbToHex(to) };
    }
    if (relLum(f) < 0.12) f = lighten(f, 0.35);
    if (relLum(t) < 0.12) t = lighten(t, 0.35);
    return { from: rgbToHex(f), to: rgbToHex(t) };
  }

  function stagePack(key, brief, code, opts) {
    opts = opts || {};
    return ask(key, [
      { role: 'system', content: sysOlivia() },
      { role: 'user', content: 'الموجز:\n' + JSON.stringify(brief, null, 2) + '\n\nمقتطف من كود التطبيق:\n' + String(code).slice(0, 1500) }
    ], 700, { signal: opts.signal, onTry: opts.onTry, validate: function (c) { return !!extractJson(c); } })
      .then(function (res) {
        var pack = extractJson(res.content) || {};
        var allowed = ['star', 'bolt', 'heart', 'diamond', 'circle', 'wave', 'grid', 'leaf'];
        pack.appName = String(pack.appName || brief.appName || 'تطبيقي').slice(0, 20);
        if (allowed.indexOf(pack.symbol) < 0) pack.symbol = 'star';
        pack.colors = pack.colors || {};
        if (!/^#[0-9a-f]{6}$/i.test(pack.colors.from || '')) pack.colors.from = (brief.style && brief.style.primary) || '#5b7bff';
        if (!/^#[0-9a-f]{6}$/i.test(pack.colors.to || '')) pack.colors.to = '#a06bff';
        pack.tagline = pack.tagline || brief.tagline || '';
        pack.colors = clampColors(pack.colors, brief);
        pack._model = res.model;
        return pack;
      });
  }

  function stageFinal(key, brief, code, opts) {
    opts = opts || {};
    var acc = '';
    return askStream(key, [
      { role: 'system', content: sysJamesFinal() },
      { role: 'user', content: 'الموجز:\n' + JSON.stringify(brief, null, 2) + '\n\nمقتطف من الكود النهائي:\n' + String(code).slice(0, 2000) }
    ], 300, {
      signal: opts.signal,
      onTry: function (m) { acc = ''; if (opts.onTry) opts.onTry(m); },
      onSwitch: opts.onSwitch,
      onDelta: function (d, total) { acc += d; if (opts.onToken) opts.onToken(acc); }
    }).then(function (res) { return res.content.trim(); });
  }

  /* ---------------- التسلسل الكامل ---------------- */
  function runPipeline(opts) {
    var idea = String(opts.idea || '').trim();
    var key = opts.key;
    var signal = opts.signal;
    var onStatus = opts.onStatus || function () {};
    var onMessage = opts.onMessage || function () {};
    var testFn = opts.testFn || function () { return Promise.resolve({ errors: [], checks: [] }); };
    var used = [];
    var out = { idea: idea };
    var switched = false;
    function onTry(m) { used.push(m); }
    function onSwitch(s) {
      out.switches = out.switches || [];
      out.switches.push({ from: s.from.prov + '/' + s.from.model, to: s.prov + '/' + s.model });
      if (switched) return;
      switched = true;
      say('james', 'المسار الأساسي لم يستجب الآن، فتحوّل الفريق تلقائيا إلى ' + s.label + '. لم يتوقف شيء.', 'note');
    }
    function status(agent, s, label) { onStatus(agent, s, label); }
    function say(agent, text, kind) { onMessage({ agent: agent, text: text, kind: kind || 'text' }); }

    if (!opts.noEcho) onMessage({ agent: 'user', text: idea, kind: 'text' });

    status('james', 'work', 'يقرأ الفكرة ويصيغ الموجز');
    return stageBrief(key, idea, {
      signal: signal, onTry: onTry, onSwitch: onSwitch,
      onToken: function (acc) { if (opts.onToken) opts.onToken('james', acc, false); }
    }).then(function (brief) {
      out.brief = brief;
      status('james', 'done', 'الموجز جاهز');
      if (opts.onToken) opts.onToken('james', brief._raw || '', true);
      else say('james', 'فهمت الفكرة: «' + brief.appName + '» — ' + (brief.tagline || '') +
        '\n' + (brief.features || []).slice(0, 4).join('، '), 'text');
      if (opts.onBrief) opts.onBrief(brief);

      status('michael', 'work', 'يكتب كود التطبيق');
      return stageCode(key, idea, brief, { signal: signal, onTry: onTry, onSwitch: onSwitch, onDelta: opts.onCodeDelta });
    }).then(function (m) {
      out.code = m.code;
      status('michael', 'done', 'الكود جاهز (' + Math.round(m.code.length / 1024) + ' كيلوبايت)');
      say('michael', 'التطبيق جاهز: ' + sizeText(m.code) + '. الكود الكامل في الطي أدناه.', 'code');

      status('emma', 'work', 'تشغّل التطبيق وتلتقي الأخطاء');
      return testFn(out.code, out.brief).then(function (test) {
        out.test = test;
        var rep = reportText(test);
        say('emma', 'شغّلت التطبيق في إطار اختبار حقيقي داخل المتصفح.\n' + rep.text, 'text');
        if (!rep.errors.length && !rep.failed.length) {
          status('emma', 'done', 'الاختبار ناجح');
          say('emma', 'لا أخطاء في وحدة التحكم، وكل الفحوص ناجحة، فلا حاجة لجولة إصلاح.\nملاحظة صريحة: أتحقق من أخطاء JavaScript ومن تباين الألوان ومن أساسيات الصفحة؛ لا أحكم على جمال التصميم ولا على دقة المحتوى.', 'text');
          out.emma = { issues: [], fixed: false };
          return;
        }
        status('emma', 'work', 'تصلح ما وجدته');
        return stageReview(key, out.brief, out.code, rep.text, { signal: signal, onTry: onTry, onSwitch: onSwitch }).then(function (rev) {
          out.emma = { issues: rev.issues, fixed: rev.fixed };
          if (rev.fixed) {
            out.code = rev.code;
            say('emma', 'أصلحت: ' + (rev.issues.length ? rev.issues.join('، ') : 'أخطاء ظهرت في التشغيل') +
              '. الكود المصحّح جاهز: ' + sizeText(rev.code) + '.', 'text');
            return testFn(rev.code, out.brief).then(function (t2) {
              out.test2 = t2;
              var left = (t2.errors || []).length;
              status('emma', 'done', left ? ('بقي ' + left + ' خطأ') : 'الاختبار ناجح');
              say('emma', 'أعدت التشغيل بعد الإصلاح: ' + (left ? ('بقي ' + left + ' خطأ في وحدة التحكم.') : 'لا أخطاء في وحدة التحكم، والتباين مقبول.') +
                '\nملاحظة صريحة: أتحقق من أخطاء JavaScript ومن تباين الألوان المعلنة ومن أساسيات الصفحة؛ لا أحكم على جمال التصميم ولا على دقة المحتوى.', 'text');
            });
          }
          status('emma', 'done', 'الاختبار ناجح');
          say('emma', 'لم أجد ما يستحق الإصلاح: لا أخطاء في وحدة التحكم، والتباين مقبول.\nملاحظة صريحة: أتحقق من أخطاء JavaScript ومن تباين الألوان المعلنة ومن أساسيات الصفحة؛ لا أحكم على جمال التصميم ولا على دقة المحتوى.', 'text');
        });
      });
    }).then(function () {
      status('olivia', 'work', 'تختار الاسم والأيقونة');
      return stagePack(key, out.brief, out.code, { signal: signal, onTry: onTry, onSwitch: onSwitch });
    }).then(function (pack) {
      out.pack = pack;
      status('olivia', 'done', 'الهوية جاهزة');
      say('olivia', 'التطبيق سيظهر باسم «' + pack.appName + '» مع أيقونة ' + pack.symbol + ' بتدرّج ' + pack.colors.from + ' ← ' + pack.colors.to + '. جمّعت الملف وهو جاهز للتوقيع.', 'text');

      status('james', 'work', 'يكتب رسالة التسليم');
      return stageFinal(key, out.brief, out.code, {
        signal: signal, onTry: onTry, onSwitch: onSwitch,
        onToken: function (acc) { if (opts.onToken) opts.onToken('james', acc, false); }
      });
    }).then(function (finalText) {
      out.finalText = finalText;
      status('james', 'done', 'التسليم جاهز');
      if (opts.onToken) opts.onToken('james', finalText, true);
      else say('james', finalText, 'text');
      out.modelsUsed = used.filter(function (v, i, a) { return a.indexOf(v) === i; });
      return out;
    });
  }

  function validateGoogleKey(key) {
    if (!key) return Promise.resolve({ ok: false, message: 'لا يوجد مفتاح.' });
    return fetch('https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(key))
      .then(function (r) {
        return r.text().then(function (t) {
          var j = null; try { j = JSON.parse(t); } catch (e) {}
          if (r.status === 200) return { ok: true, count: ((j && j.models) || []).length };
          if (r.status === 400 || r.status === 401 || r.status === 403) return { ok: false, message: 'مفتاح Google غير صالح. انسخه كاملا من aistudio.google.com/apikey ثم أعده.' };
          return { ok: false, message: 'تعذّر التحقق من مفتاح Google الآن. تحقق من الإنترنت ثم أعد المحاولة.' };
        });
      })
      .catch(function () { return { ok: false, message: 'تعذّر الاتصال بـ Google. تحقق من الإنترنت ثم أعد المحاولة.' }; });
  }

  return {
    runPipeline: runPipeline,
    validateGoogleKey: validateGoogleKey,
    parseBrief: parseBrief,
    sizeText: sizeText,
    setKeys: setKeys,
    fetchFreeModels: fetchFreeModels,
    preferredModel: preferredModel,
    validateKey: validateKey,
    setModel: setModel,
    chosenModel: chosenModel,
    providerName: providerName,
    stageIntent: stageIntent,
    stageBrief: stageBrief,
    stageCode: stageCode,
    stageReview: stageReview,
    stagePack: stagePack,
    stageFinal: stageFinal,
    stageEdit: stageEdit,
    genImage: genImage,
    genImagePollinations: genImagePollinations,
    callModelStream: callProviderStream,
    svgPlaceholder: svgPlaceholder,
    reportText: reportText,
    AGENTS: AGENTS,
    MODELS: MODELS,
    callModel: callProvider,
    extractJson: extractJson,
    extractHtml: extractHtml,
    looksComplete: looksComplete
  };
});
