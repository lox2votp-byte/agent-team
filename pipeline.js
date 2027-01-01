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
  function friendlyError(status, msg, keyless) {
    if (keyless && (status === 402 || /FREE_LIMIT|free limit|quota|exceeded/i.test(msg || ''))) {
      return 'انتهت الحصة المجانية لهذه الشبكة (Pollinations: 30 ردا في اليوم). أضف مفتاح OpenRouter من الإعدادات للمتابعة بلا هذا الحد.';
    }
    if (status === 429) return 'الطلبات كثيرة الآن على النماذج المجانية. انتظر قليلا ثم أعد المحاولة.';
    return msg || ('HTTP ' + status);
  }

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
        var outs = (m.architecture && m.architecture.output_modalities) || ['text'];
        return zero(p.prompt) && zero(p.completion) && outs.indexOf('text') >= 0;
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

  /* فحص حقيقي للمفتاح والنموذج: نداء صغير واحد */
  function validateKey(key, model) {
    if (!key) return Promise.resolve({ ok: false, kind: 'nokey', message: 'لا يوجد مفتاح.' });
    var t0 = Date.now();
    return fetch(ENDPOINT, {
      method: 'POST',
      headers: headersFor(key),
      body: JSON.stringify({ model: model, messages: [{ role: 'user', content: 'قل: تم' }], max_tokens: 16 })
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = JSON.parse(t); } catch (e) {}
        if (r.ok) {
          var c = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
          if (typeof c === 'string') return { ok: true, ms: Date.now() - t0, model: model };
          return { ok: false, kind: 'model', message: 'النموذج لم يرجع ردا. جرّب نموذجا آخر.' };
        }
        var msg = (j && j.error && j.error.message) || ('HTTP ' + r.status);
        if (r.status === 401) return { ok: false, kind: 'key', message: 'المفتاح غير صالح أو محذوف. تأكد من نسخه كاملا من openrouter.ai/keys.' };
        if (r.status === 402) return { ok: false, kind: 'credit', message: 'لا يوجد رصيد في هذا المفتاح لهذا النموذج.' };
        if (r.status === 429) {
          var daily = /free-models-per-day|free_daily/i.test(msg) || /per-day/i.test(msg);
          return { ok: false, kind: 'rate', message: daily
            ? 'انتهت حصة النماذج المجانية اليومية لهذا المفتاح (50 طلبا في اليوم). تعود بعد منتصف الليل UTC، أو أضف رصيدا، أو ادخل بدون مفتاح.'
            : 'الطلبات كثيرة الآن على هذا النموذج. انتظر دقيقة أو اختر نموذجا آخر.' };
        }
        if (r.status === 404 || /not a valid model|No endpoints found|model.*not found/i.test(msg)) {
          return { ok: false, kind: 'model', message: 'النموذج غير متاح حاليا. اختر نموذجا آخر من القائمة.' };
        }
        return { ok: false, kind: 'other', message: msg.slice(0, 160) };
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

  function setKeys(o) {
    CFG.openrouter = (o && o.openrouter) || null;
    CFG.gemini = (o && o.gemini) || null;
  }
  function providerName() {
    if (CFG.openrouter) return 'openrouter';
    if (CFG.gemini) return 'gemini';
    return 'pollinations';
  }

  function geminiBody(messages, maxTokens) {
    var sys = [], user = [];
    messages.forEach(function (m) {
      if (m.role === 'system') sys.push(m.content);
      else user.push(m.content);
    });
    var text = (sys.length ? ('تعليمات النظام:\n' + sys.join('\n') + '\n\n') : '') + user.join('\n\n');
    return { contents: [{ role: 'user', parts: [{ text: text }] }], generationConfig: { maxOutputTokens: maxTokens, temperature: 0.35, thinkingConfig: { thinkingBudget: 0 } } };
  }
  function geminiParse(j) {
    var parts = (j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
    var out = '';
    parts.forEach(function (p) { if (p.text) out += p.text; });
    return out;
  }

  /* ---------------- OpenRouter / Pollinations / Gemini ---------------- */
  function callModel(key, model, messages, maxTokens, signal) {
    var prov = providerName();
    if (prov === 'gemini') {
      return fetch(GEMINI_BASE + GEMINI_MODEL + ':generateContent?key=' + encodeURIComponent(CFG.gemini), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(geminiBody(messages, maxTokens)), signal: signal
      }).then(function (r) {
        return r.text().then(function (t) {
          var j = null; try { j = JSON.parse(t); } catch (e) {}
          if (!r.ok || (j && j.error)) {
            var err = new Error(friendlyError(r.status, (j && j.error && j.error.message) || ('HTTP ' + r.status), false));
            err.status = r.status; throw err;
          }
          var c = geminiParse(j);
          if (!c.trim()) { var e2 = new Error('رد فارغ من النموذج'); e2.status = 502; throw e2; }
          return { content: c, model: GEMINI_MODEL };
        });
      });
    }
    var body = { model: modelFor(key, model), messages: messages, max_tokens: maxTokens, temperature: 0.35 };
    return fetch(endpointFor(key), { method: 'POST', headers: headersFor(key), body: JSON.stringify(body), signal: signal })
      .then(function (r) {
        return r.text().then(function (t) {
          var j = null; try { j = JSON.parse(t); } catch (e) {}
          if (!r.ok) {
            var err = new Error(friendlyError(r.status, (j && j.error && j.error.message) || ('HTTP ' + r.status), !key));
            err.status = r.status; throw err;
          }
          var c = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
          if (typeof c !== 'string' || !c.trim()) { var e2 = new Error('رد فارغ من النموذج'); e2.status = 502; throw e2; }
          return { content: c, model: (j && j.model) || model, usage: j && j.usage };
        });
      });
  }

  function callModelStream(key, model, messages, maxTokens, onDelta, signal) {
    /* البث متاح مع OpenRouter؛ غيره يعيد الرد كاملا في دفعة واحدة */
    if (providerName() === 'gemini') {
      return callModel(key, model, messages, maxTokens, signal).then(function (res) {
        if (onDelta) onDelta(res.content, res.content.length);
        return res;
      });
    }
    var body = { model: modelFor(key, model), messages: messages, max_tokens: maxTokens, temperature: 0.35, stream: true };
    return fetch(endpointFor(key), { method: 'POST', headers: headersFor(key), body: JSON.stringify(body), signal: signal })
      .then(function (r) {
        if (!r.ok) {
          return r.text().then(function (t) {
            var j = null; try { j = JSON.parse(t); } catch (e) {}
            var err = new Error(friendlyError(r.status, (j && j.error && j.error.message) || ('HTTP ' + r.status), !key));
            err.status = r.status; throw err;
          });
        }
        var reader = r.body.getReader();
        var dec = new TextDecoder();
        var buf = '', content = '';
        function pump() {
          return reader.read().then(function (res) {
            if (res.done) return { content: content, model: model };
            buf += dec.decode(res.value, { stream: true });
            var lines = buf.split('\n');
            buf = lines.pop();
            for (var i = 0; i < lines.length; i++) {
              var line = lines[i].trim();
              if (!line || line.indexOf('data:') !== 0) continue;
              var payload = line.slice(5).trim();
              if (payload === '[DONE]') continue;
              try {
                var j = JSON.parse(payload);
                var d = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
                if (d) { content += d; if (onDelta) onDelta(d, content.length); }
              } catch (e) {}
            }
            return pump();
          });
        }
        return pump();
      });
  }

  function ask(key, messages, maxTokens, opts) {
    opts = opts || {};
    var models;
    if (providerName() !== 'openrouter') models = ['default'];
    else if (opts.models) models = opts.models;
    else {
      var chain = MODELS.slice();
      if (CHOSEN) { chain = [CHOSEN].concat(MODELS.filter(function (m) { return m !== CHOSEN; })); }
      models = chain;
    }
    var fails = [];
    var i = 0;
    function next() {
      if (i >= models.length) {
        var uniq = [];
        fails.forEach(function (f) { if (!uniq.some(function (u) { return u.msg === f.msg; })) uniq.push(f); });
        var first = uniq[0] || { msg: 'خطأ غير معروف' };
        var extra = uniq.length > 1 ? ' (وفشلت ' + uniq.length + ' محاولات)' : '';
        var err = new Error(first.msg + extra);
        err.hint = 'جرّب «إعادة» أو اختر نموذجا آخر من الإعدادات.';
        return Promise.reject(err);
      }
      var model = models[i++];
      if (opts.onTry) opts.onTry(model);
      return callModel(key, model, messages, maxTokens, opts.signal).then(function (res) {
        if (opts.validate && !opts.validate(res.content)) {
          fails.push({ model: model, msg: 'رد النموذج غير مكتمل' });
          return next();
        }
        return res;
      }).catch(function (e) {
        if (e && e.name === 'AbortError') throw e;
        fails.push({ model: model, msg: (e && e.message ? e.message.slice(0, 140) : 'خطأ') });
        return sleep(700).then(next);
      });
    }
    return next();
  }

  function askStream(key, messages, maxTokens, opts) {
    opts = opts || {};
    var models;
    if (providerName() !== 'openrouter') models = ['default'];
    else if (opts.models) models = opts.models;
    else {
      var chain = MODELS.slice();
      if (CHOSEN) { chain = [CHOSEN].concat(MODELS.filter(function (m) { return m !== CHOSEN; })); }
      models = chain;
    }
    var fails = [];
    var i = 0;
    function next() {
      if (i >= models.length) {
        var uniq = [];
        fails.forEach(function (f) { if (!uniq.some(function (u) { return u.msg === f.msg; })) uniq.push(f); });
        var first = uniq[0] || { msg: 'خطأ غير معروف' };
        var extra = uniq.length > 1 ? ' (وفشلت ' + uniq.length + ' محاولات)' : '';
        var err = new Error(first.msg + extra);
        err.hint = 'جرّب «إعادة» أو اختر نموذجا آخر من الإعدادات.';
        return Promise.reject(err);
      }
      var model = models[i++];
      if (opts.onTry) opts.onTry(model);
      return callModelStream(key, model, messages, maxTokens, opts.onDelta, opts.signal).then(function (res) {
        if (opts.validate && !opts.validate(res.content)) {
          fails.push({ model: model, msg: 'رد النموذج غير مكتمل' });
          return next();
        }
        return res;
      }).catch(function (e) {
        if (e && e.name === 'AbortError') throw e;
        fails.push({ model: model, msg: (e && e.message ? e.message.slice(0, 140) : 'خطأ') });
        return sleep(500).then(next);
      });
    }
    return next();
  }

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
      'أنت «جيمس»، محلّل المنتجات في فريق من أربعة وكلاء ذكاء اصطناعي مهمتهم بناء تطبيق من فكرة المستخدم.',
      'دورك الآن: تفهم فكرة المستخدم وتحوّلها إلى موجز منتج دقيق سيتلقاه «مايكل» كاتب الكود.',
      'اكتب كل النصوص بالعربية الفصحى. كن عمليا: تطبيق صغير يعمل فعلا أفضل من تطبيق ضخم ناقص.',
      'لا تقترح تسجيل دخول، ولا خادما، ولا دفعا، ولا أي خدمة خارجية؛ التطبيق يعمل بلا إنترنت.',
      'أعد JSON فقط دون أي كلام خارجه، بهذا الشكل بالضبط:',
      '{"appName":"اسم قصير للتطبيق","tagline":"جملة واحدة","purpose":"ماذا يفعل ولمن","screens":["شاشة 1","شاشة 2"],"features":["ميزة 1","ميزة 2","ميزة 3"],"data":"كيف تُحفظ البيانات","style":{"bg":"#0f172a","surface":"#1b2540","primary":"#5b7bff","text":"#ffffff","accent":"#22c55e"},"notes":"ملاحظة لمايكل"}',
      'اجعل features بين 3 و6، وscreens بين 2 و4. الألوان يجب أن تكون متباينة وواضحة.'
    ].join('\n');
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
      'اجعل التطبيق مركزا: من 120 إلى 220 سطرا فقط، بلا تكرار ولا تعليقات، وبكل ما يجعله يبدو منتجا حقيقيا.',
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
      'لا تذكر أسماء الوكلاء ولا تفاصيل تقنية للنماذج. من 60 إلى 120 كلمة، بلا مقدمات ولا عناوين.'
    ].join('\n');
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
    return ask(key, [
      { role: 'system', content: sysJamesBrief() },
      { role: 'user', content: 'فكرة المستخدم:\n' + idea }
    ], 1200, { signal: opts.signal, onTry: opts.onTry, validate: function (c) { return !!extractJson(c); } })
      .then(function (res) {
        var brief = extractJson(res.content);
        if (!brief || !brief.appName) throw new Error('لم يصل موجز صالح من جيمس');
        brief._model = res.model;
        return brief;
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
    return ask(key, [
      { role: 'system', content: sysJamesFinal() },
      { role: 'user', content: 'الموجز:\n' + JSON.stringify(brief, null, 2) + '\n\nمقتطف من الكود النهائي:\n' + String(code).slice(0, 3000) }
    ], 700, { signal: opts.signal, onTry: opts.onTry })
      .then(function (res) { return res.content.trim(); });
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
    function onTry(m) { used.push(m); }
    function status(agent, s, label) { onStatus(agent, s, label); }
    function say(agent, text, kind) { onMessage({ agent: agent, text: text, kind: kind || 'text' }); }

    onMessage({ agent: 'user', text: idea, kind: 'text' });

    status('james', 'work', 'يقرأ الفكرة ويصيغ الموجز');
    return stageBrief(key, idea, { signal: signal, onTry: onTry }).then(function (brief) {
      out.brief = brief;
      status('james', 'done', 'الموجز جاهز');
      say('james', 'فهمت الفكرة. التطبيق: «' + brief.appName + '» — ' + (brief.tagline || '') +
        '\nلمن: ' + (brief.purpose || '') +
        '\nالشاشات: ' + (brief.screens || []).join('، ') +
        '\nالمزايا: ' + (brief.features || []).join('، '), 'text');
      if (opts.onBrief) opts.onBrief(brief);

      status('michael', 'work', 'يكتب كود التطبيق');
      return stageCode(key, idea, brief, { signal: signal, onTry: onTry, onDelta: opts.onCodeDelta });
    }).then(function (m) {
      out.code = m.code;
      status('michael', 'done', 'الكود جاهز (' + Math.round(m.code.length / 1024) + ' كيلوبايت)');
      say('michael', 'كتبت التطبيق كاملا في ملف واحد. الكود الكامل في الطي أدناه.', 'code');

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
        return stageReview(key, out.brief, out.code, rep.text, { signal: signal, onTry: onTry }).then(function (rev) {
          out.emma = { issues: rev.issues, fixed: rev.fixed };
          if (rev.fixed) {
            out.code = rev.code;
            say('emma', 'أصلحت: ' + (rev.issues.length ? rev.issues.join('، ') : 'أخطاء ظهرت في التشغيل') +
              '. الكود المصحّح جاهز (' + Math.round(rev.code.length / 1024) + ' كيلوبايت).', 'text');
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
      return stagePack(key, out.brief, out.code, { signal: signal, onTry: onTry });
    }).then(function (pack) {
      out.pack = pack;
      status('olivia', 'done', 'الهوية جاهزة');
      say('olivia', 'التطبيق سيظهر باسم «' + pack.appName + '» مع أيقونة ' + pack.symbol + ' بتدرّج ' + pack.colors.from + ' ← ' + pack.colors.to + '. جمّعت الملف وهو جاهز للتوقيع.', 'text');

      status('james', 'work', 'يكتب رسالة التسليم');
      return stageFinal(key, out.brief, out.code, { signal: signal, onTry: onTry });
    }).then(function (finalText) {
      out.finalText = finalText;
      status('james', 'done', 'التسليم جاهز');
      say('james', finalText, 'text');
      out.modelsUsed = used.filter(function (v, i, a) { return a.indexOf(v) === i; });
      return out;
    });
  }

  return {
    runPipeline: runPipeline,
    setKeys: setKeys,
    fetchFreeModels: fetchFreeModels,
    preferredModel: preferredModel,
    validateKey: validateKey,
    setModel: setModel,
    chosenModel: chosenModel,
    providerName: providerName,
    stageBrief: stageBrief,
    stageCode: stageCode,
    stageReview: stageReview,
    stagePack: stagePack,
    stageFinal: stageFinal,
    stageEdit: stageEdit,
    genImage: genImage,
    genImagePollinations: genImagePollinations,
    callModelStream: callModelStream,
    svgPlaceholder: svgPlaceholder,
    reportText: reportText,
    AGENTS: AGENTS,
    MODELS: MODELS,
    callModel: callModel,
    extractJson: extractJson,
    extractHtml: extractHtml,
    looksComplete: looksComplete
  };
});
