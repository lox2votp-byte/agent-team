/* APKForge core: repackage a WebView shell APK with user files and v2-sign it in pure JS. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('fflate'));
  else root.APKForge = factory(root.fflate);
})(typeof self !== 'undefined' ? self : this, function (fflate) {
  'use strict';

  var TE = new TextEncoder();
  var TD = new TextDecoder();

  function concat(list) {
    var len = 0, i;
    for (i = 0; i < list.length; i++) len += list[i].length;
    var out = new Uint8Array(len), p = 0;
    for (i = 0; i < list.length; i++) { out.set(list[i], p); p += list[i].length; }
    return out;
  }

  function b64decode(b64) {
    if (typeof atob === 'function') {
      var bin = atob(b64);
      var out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }

  function sha256(bytes) {
    return crypto.subtle.digest('SHA-256', bytes).then(function (b) { return new Uint8Array(b); });
  }

  // ---------------- CRC32 ----------------
  var CRC_TABLE = (function () {
    var t = new Int32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c;
    }
    return t;
  })();

  function crc32(buf) {
    var c = -1;
    for (var i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  }

  // ---------------- ZIP writer ----------------
  function writeZip(entries) {
    var now = new Date();
    var dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    var dosDate = (((now.getFullYear() - 1980) & 0x7f) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    var parts = [];
    var central = [];
    var offset = 0;

    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      var nameBytes = TE.encode(e.name);
      var data = e.data;
      var method = e.method === undefined ? 8 : e.method;
      var comp = data;
      if (method === 8 && data.length > 0) {
        var d = fflate.deflateSync(data, { level: 6 });
        if (d.length < data.length) comp = d; else { method = 0; comp = data; }
      } else if (method === 8) {
        method = 0;
      }
      var crc = crc32(data);
      if (method === 0 && (!e.align || e.align < 4)) e.align = 4;

      // alignment padding via the local extra field (zipalign-compatible)
      var align = e.align || 1;
      var extra = new Uint8Array(0);
      if (align > 1) {
        var pad = (align - ((offset + 30 + nameBytes.length) % align)) % align;
        if (pad > 0 && pad < 4) pad += align;
        if (pad > 0) {
          extra = new Uint8Array(pad);
          var edv = new DataView(extra.buffer);
          edv.setUint16(0, 0xd935, true);
          edv.setUint16(2, pad - 4, true);
          if (pad >= 6) edv.setUint16(4, align, true);
        }
      }

      var lh = new Uint8Array(30 + nameBytes.length + extra.length);
      var dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, method, true);
      dv.setUint16(10, dosTime, true);
      dv.setUint16(12, dosDate, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, comp.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, nameBytes.length, true);
      dv.setUint16(28, extra.length, true);
      lh.set(nameBytes, 30);
      lh.set(extra, 30 + nameBytes.length);

      parts.push(lh, comp);

      var cd = new Uint8Array(46 + nameBytes.length + extra.length);
      var cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, method, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, comp.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, extra.length, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      cd.set(extra, 46 + nameBytes.length);
      central.push(cd);

      offset += lh.length + comp.length;
    }

    var cdStart = offset;
    var cdBytes = concat(central);
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdBytes.length, true);
    ev.setUint32(16, cdStart, true);
    return { body: concat(parts), central: cdBytes, eocd: eocd, cdStart: cdStart };
  }

  // ---------------- AXML string pool patch ----------------
  function readLen8(buf, p) {
    var b = buf[p];
    if (b & 0x80) return { value: ((b & 0x7f) << 8) | buf[p + 1], next: p + 2 };
    return { value: b, next: p + 1 };
  }
  function readLen16(buf, p) {
    var b = buf[p];
    if (b & 0x80) return { value: ((b & 0x7f) << 8) | buf[p + 1], next: p + 2 };
    return { value: b, next: p + 1 };
  }
  function writeLen8(out, p, v) {
    if (v > 0x7f) { out[p] = ((v >> 8) & 0x7f) | 0x80; out[p + 1] = v & 0xff; return p + 2; }
    out[p] = v; return p + 1;
  }
  function writeLen16(out, p, v) {
    if (v > 0x7f) { out[p] = ((v >> 8) & 0x7f) | 0x80; out[p + 1] = v & 0xff; return p + 2; }
    out[p] = v; return p + 1;
  }

  function decodeUtf8(buf, p) {
    var l = readLen8(buf, p); p = l.next;
    var bl = readLen8(buf, p); p = bl.next;
    var bytes = buf.subarray(p, p + bl.value);
    return TD.decode(bytes);
  }
  function decodeUtf16(buf, p) {
    // UTF-16 pools use a uint16 length prefix (0x8000 extends to 32 bits)
    var units = buf[p] | (buf[p + 1] << 8);
    p += 2;
    if (units & 0x8000) {
      units = ((units & 0x7fff) << 16) | (buf[p] | (buf[p + 1] << 8));
      p += 2;
    }
    var out = '';
    for (var i = 0; i < units; i++) out += String.fromCharCode(buf[p + i * 2] | (buf[p + i * 2 + 1] << 8));
    return out;
  }
  function encodeUtf8String(s) {
    var bytes = TE.encode(s);
    var units = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff) { units++; i++; } else units++;
    }
    var out = new Uint8Array(2 + bytes.length + 2 + 1);
    var p = writeLen8(out, 0, units);
    p = writeLen8(out, p, bytes.length);
    out.set(bytes, p);
    return out.subarray(0, p + bytes.length + 1);
  }
  function encodeUtf16String(s) {
    var out = new Uint8Array(2 + s.length * 2 + 2 + 1);
    var p = 0;
    out[p++] = s.length & 0xff;
    out[p++] = (s.length >> 8) & 0xff;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      out[p + i * 2] = c & 0xff;
      out[p + i * 2 + 1] = (c >> 8) & 0xff;
    }
    return out.subarray(0, p + s.length * 2 + 2);
  }

  function patchAxmlStrings(axml, replacements) {
    var dv = new DataView(axml.buffer, axml.byteOffset, axml.byteLength);
    var off = 8;
    if (dv.getUint16(off, true) !== 0x0001) throw new Error('AXML: first chunk is not a string pool');
    var headerSize = dv.getUint16(off + 2, true);
    var chunkSize = dv.getUint32(off + 4, true);
    var stringCount = dv.getUint32(off + 8, true);
    var styleCount = dv.getUint32(off + 12, true);
    var flags = dv.getUint32(off + 16, true);
    var stringsStart = dv.getUint32(off + 20, true);
    var utf8 = (flags & 0x100) !== 0;
    if (styleCount !== 0) throw new Error('AXML: styled string pools are not supported');

    var offsets = [];
    for (var i = 0; i < stringCount; i++) offsets.push(dv.getUint32(off + headerSize + i * 4, true));
    var base = off + stringsStart;
    var strings = offsets.map(function (o) { return utf8 ? decodeUtf8(axml, base + o) : decodeUtf16(axml, base + o); });

    var changed = 0;
    for (var s = 0; s < strings.length; s++) {
      if (Object.prototype.hasOwnProperty.call(replacements, strings[s])) {
        strings[s] = replacements[strings[s]];
        changed++;
      }
    }
    if (!changed) return axml;

    var enc = strings.map(function (x) { return utf8 ? encodeUtf8String(x) : encodeUtf16String(x); });
    var dataParts = [], newOffsets = [], pos = 0;
    for (var j = 0; j < enc.length; j++) {
      newOffsets.push(pos);
      var padded = new Uint8Array(Math.ceil(enc[j].length / 4) * 4);
      padded.set(enc[j], 0);
      dataParts.push(padded);
      pos += padded.length;
    }
    var data = concat(dataParts);
    var newHeaderSize = 28;
    var newStringsStart = newHeaderSize + 4 * stringCount;
    var newChunkSize = newStringsStart + data.length;
    var pool = new Uint8Array(newChunkSize);
    var pv = new DataView(pool.buffer);
    pv.setUint16(0, 0x0001, true);
    pv.setUint16(2, newHeaderSize, true);
    pv.setUint32(4, newChunkSize, true);
    pv.setUint32(8, stringCount, true);
    pv.setUint32(12, 0, true);
    pv.setUint32(16, flags & ~1, true);
    pv.setUint32(20, newStringsStart, true);
    pv.setUint32(24, 0, true);
    for (var k = 0; k < stringCount; k++) pv.setUint32(newHeaderSize + k * 4, newOffsets[k], true);
    pool.set(data, newStringsStart);

    var rest = axml.subarray(off + chunkSize);
    var fileHeader = new Uint8Array(8);
    var fv = new DataView(fileHeader.buffer);
    fv.setUint16(0, 0x0003, true);
    fv.setUint16(2, 8, true);
    var out = concat([fileHeader, pool, rest]);
    new DataView(out.buffer).setUint32(4, out.length, true);
    return out;
  }

  // ---------------- APK Signature Scheme v2 ----------------
  function lp(bytes) {
    var out = new Uint8Array(4 + bytes.length);
    new DataView(out.buffer).setUint32(0, bytes.length, true);
    out.set(bytes, 4);
    return out;
  }

  function buildBlock(digest, signature, pubKeyDer, certDer) {
    var algo = new Uint8Array([0x03, 0x01, 0x00, 0x00]); // 0x0103 RSASSA-PKCS1-v1_5 SHA2-256
    var digestItem = concat([algo, lp(digest)]);
    var digests = lp(concat([lp(digestItem)]));
    var certs = lp(concat([lp(certDer)]));
    var attrs = lp(new Uint8Array(0));
    var signedData = concat([digests, certs, attrs]);
    var sigItem = concat([algo, lp(signature)]);
    var sigs = lp(concat([lp(sigItem)]));
    var signer = concat([lp(signedData), sigs, lp(pubKeyDer)]);
    var value = lp(concat([lp(signer)]));

    var pairLen = 4 + value.length;              // uint32 id + value
    var total = 8 + (8 + pairLen) + 8 + 16;      // size + pair + size + magic
    var block = new Uint8Array(total);
    var dv = new DataView(block.buffer);
    dv.setUint32(0, total - 8, true);            // leading size (uint64 low word)
    dv.setUint32(8, pairLen, true);              // pair length (uint64 low word)
    dv.setUint32(16, 0x7109871a, true);          // APK Signature Scheme v2 block id
    block.set(value, 20);
    dv.setUint32(20 + value.length, total - 8, true); // trailing size
    block.set(TE.encode('APK Sig Block 42'), total - 16);
    return { block: block, signedData: signedData };
  }

  function chunkedDigest(sections) {
    /* وفق مواصفة APK Signature Scheme v2: الملف كله يُقسَّم إلى مقاطع 1MB متصلة،
       ثم تُدمج بصمات المقاطع. (النسخة القديمة كانت تقسم كل قسم على حدة فتنتج بصمة
       لا يقبلها أندرويد.) */
    var CHUNK = 1048576;
    var all = concat(sections);
    var jobs = [];
    for (var p = 0; p < all.length; p += CHUNK) {
      var c = all.subarray(p, Math.min(p + CHUNK, all.length));
      var buf = new Uint8Array(5 + c.length);
      buf[0] = 0xa5;
      new DataView(buf.buffer).setUint32(1, c.length, true);
      buf.set(c, 5);
      jobs.push(sha256(buf));
    }
    return Promise.all(jobs).then(function (digests) {
      var head = new Uint8Array(5);
      head[0] = 0x5a;
      new DataView(head.buffer).setUint32(1, digests.length, true);
      return sha256(concat([head].concat(digests)));
    });
  }

  function signApk(zip, key, pubKeyDer, certDer) {
    var probe = buildBlock(new Uint8Array(32), new Uint8Array(256), pubKeyDer, certDer);
    var blockLen = probe.block.length;

    // EOCD as written to the file: central directory really starts after the block
    var eocdFile = zip.eocd.slice();
    new DataView(eocdFile.buffer).setUint32(16, zip.cdStart + blockLen, true);

    // EOCD as digested: the scheme specifies the central-directory offset field
    // is replaced with the APK Signing Block offset
    var eocdDigest = zip.eocd.slice();
    new DataView(eocdDigest.buffer).setUint32(16, zip.cdStart, true);

    return chunkedDigest([zip.body, zip.central, eocdDigest]).then(function (digest) {
      var signedData = buildBlock(digest, new Uint8Array(256), pubKeyDer, certDer).signedData;
      return crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, key, signedData).then(function (sig) {
        var finalBlock = buildBlock(digest, new Uint8Array(sig), pubKeyDer, certDer).block;
        if (finalBlock.length !== blockLen) throw new Error('signing block size mismatch');
        return concat([zip.body, finalBlock, zip.central, eocdFile]);
      });
    });
  }

  // ---------------- build ----------------
  function sanitizePkg(name) {
    var s = String(name || '').toLowerCase().replace(/[^a-z0-9_.]/g, '');
    s = s.replace(/^[^a-z]+/, '');
    s = s.replace(/\.{2,}/g, '.').replace(/^\.|\.$/g, '');
    if (!s) s = 'app' + Math.floor(Math.random() * 900000 + 100000);
    var parts = s.split('.').filter(Boolean);
    if (parts.length < 2) parts = ['com', 'apkforge'].concat(parts);
    if (!/^com\./.test(parts.join('.'))) parts = ['com'].concat(parts);
    return parts.join('.');
  }

  function build(opts) {
    // opts: { template: Uint8Array, files: {name: Uint8Array}, appName: string, pkg: string,
    //         privateKeyB64, certB64, labelToReplace: string, packageToReplace: string, icon?: Uint8Array }
    var files = fflate.unzipSync(opts.template);
    var names = Object.keys(files);
    var out = [];
    var priv = b64decode(opts.privateKeyB64);
    var cert = b64decode(opts.certB64);

    var pubDer = b64decode(opts.publicKeyB64);
    return crypto.subtle.importKey('pkcs8', priv, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
      .then(function (key) {
        return { key: key, spki: pubDer };
      })
      .then(function (km) {
        var entries = [];
        // manifest
        var manifest = patchAxmlStrings(files['AndroidManifest.xml'], (function () {
          var r = {};
          r[opts.packageToReplace] = opts.pkg;
          r[opts.labelToReplace] = opts.appName;
          return r;
        })());
        entries.push({ name: 'AndroidManifest.xml', data: manifest, method: 8 });

        // resources + icons (kept in template order)
        for (var i = 0; i < names.length; i++) {
          var n = names[i];
          if (n === 'AndroidManifest.xml') continue;
          if (n.indexOf('assets/www/') === 0) continue;
          if (n === 'classes.dex') continue;
          var d = files[n];
          var mm = /^res\/mipmap-([^/]+)\/ic_launcher\.png$/.exec(n);
          if (mm && opts.icons) {
            var dens = mm[1].replace(/-v4$/, '');
            if (opts.icons[dens]) d = opts.icons[dens];
          }
          var isArsc = n === 'resources.arsc';
          entries.push({ name: n, data: d, method: isArsc ? 0 : 8, align: isArsc ? 4 : 1 });
        }
        // dex
        entries.push({ name: 'classes.dex', data: files['classes.dex'], method: 8 });
        // user files
        var keys = Object.keys(opts.files).sort();
        for (var j = 0; j < keys.length; j++) {
          entries.push({ name: 'assets/www/' + keys[j], data: opts.files[keys[j]], method: 8 });
        }
        if (opts.config) {
          entries.push({ name: 'assets/app-config.json', data: TE.encode(JSON.stringify(opts.config)), method: 8 });
        }
        if (opts.splash) {
          entries.push({ name: 'assets/splash.img', data: opts.splash, method: 8 });
        }

        var zip = writeZip(entries);
        return signApk(zip, km.key, km.spki, cert);
      });
  }

  return {
    build: build,
    sanitizePkg: sanitizePkg,
    _internal: { writeZip: writeZip, patchAxmlStrings: patchAxmlStrings, crc32: crc32, chunkedDigest: chunkedDigest }
  };
});
