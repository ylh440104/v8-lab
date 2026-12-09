// Deterministic normal-JavaScript string operation fuzzer for isolated d8.
// No Sandbox APIs, raw memory access, or metadata mutation are used.
// The aim is to exercise ordinary construction/flattening and check JS-visible
// length invariants, not to build an exploit.

(function () {
  const SEED = 0x15a94;
  let state = SEED >>> 0;
  let checks = 0;
  function rnd(n) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return n ? state % n : 0;
  }
  function check(ok, label) {
    checks++;
    if (!ok) throw new Error('FAIL seed=' + SEED + ' check=' + label + ' state=' + state);
  }
  function addBounded(a, b) {
    const x = a + b;
    return x.length <= 32768 ? x : x.slice(0, 32768);
  }

  const pool = [
    '', 'a', 'plain ASCII '.repeat(8),
    '\u0800', '\u0800'.repeat(16),
    '\u00df', '\u0130', '\u03a3', '\ufb03',
    '\u00e9', 'e\u0301', '\uD83D\uDE00', '\uD800', '\uDC00',
    'x'.repeat(64), 'y'.repeat(127),
  ];

  function hotConcat(a, b, flip) {
    // Includes both empty-side shortcuts and proper ConsString construction.
    if (flip & 1) return a + b;
    return b + a;
  }
  function hotFlatten(s, mode) {
    // `prefix` forces a two-byte outer rope so isWellFormed cannot take the
    // one-byte fast return. All input remains ordinary valid JS strings.
    const rope = '\u0800' + s;
    if (mode & 1) rope.isWellFormed();
    else rope.toWellFormed();
    return rope.length;
  }

  // Warm common JS paths so the runtime can tier the functions naturally.
  let warm = 'w';
  for (let i = 0; i < 6000; i++) {
    warm = hotConcat(warm, i & 1 ? 'ab' : '\u0100', i);
    if (warm.length > 2048) warm = warm.slice(-512);
    hotFlatten(warm, i);
  }
  check(warm.length > 0, 'warmup-nonempty');

  for (let i = 0; i < 1200; i++) {
    const a = pool[rnd(pool.length)];
    const b = pool[rnd(pool.length)];
    const op = rnd(12);
    let out;
    switch (op) {
      case 0: {
        out = addBounded(a, b);
        check(out.length === Math.min(a.length + b.length, 32768), 'concat-length');
        break;
      }
      case 1: {
        const n = rnd(9);
        out = a.repeat(n);
        check(out.length === a.length * n, 'repeat-length');
        break;
      }
      case 2: {
        const n = rnd(512);
        out = a.padStart(n, b || '-');
        check(out.length === Math.max(a.length, n), 'pad-start-length');
        break;
      }
      case 3: {
        const n = rnd(512);
        out = a.padEnd(n, b || '-');
        check(out.length === Math.max(a.length, n), 'pad-end-length');
        break;
      }
      case 4: {
        const lo = rnd(a.length + 4) - 2;
        const hi = rnd(a.length + 4) - 2;
        out = a.slice(lo, hi);
        check(typeof out === 'string' && out.length <= a.length, 'slice-range');
        break;
      }
      case 5: {
        out = (a + b).toUpperCase();
        check(typeof out === 'string' && Number.isInteger(out.length), 'upper-result');
        break;
      }
      case 6: {
        out = (a + b).toLowerCase();
        check(typeof out === 'string' && Number.isInteger(out.length), 'lower-result');
        break;
      }
      case 7: {
        out = (a + b).normalize(rnd(2) ? 'NFC' : 'NFD');
        check(typeof out === 'string' && Number.isInteger(out.length), 'normalize-result');
        break;
      }
      case 8: {
        const s = addBounded(a, b);
        const count = s.split('a').length - 1;
        out = s.replaceAll('a', 'XYZ');
        check(out.length === s.length + count * 2, 'replace-all-length');
        break;
      }
      case 9: {
        const s = addBounded(a, b);
        out = s.replace(/([a-z])+/g, '$1$1');
        check(typeof out === 'string', 'regex-replace-type');
        break;
      }
      case 10: {
        out = [a, b, a].join('|');
        check(out.length === a.length * 2 + b.length + 2, 'join-length');
        break;
      }
      default: {
        out = addBounded(hotConcat(a, b, i), 'Z');
        check(hotFlatten(out, i) === out.length + 1, 'forced-flatten-length');
        check(typeof out.toWellFormed() === 'string', 'forced-wellformed-string');
        break;
      }
    }
    check(typeof out === 'string', 'result-is-string');
    if ((i & 15) === 0) {
      const rope = '\u0800' + out;
      check(rope.length === out.length + 1, 'rope-length');
      check(typeof rope.isWellFormed() === 'boolean', 'rope-wellformed-type');
      pool[rnd(pool.length)] = rope;
    } else if ((i & 7) === 0) {
      pool[rnd(pool.length)] = out;
    }
  }

  print('NORMAL_JS_FUZZ_OK seed=' + SEED + ' checks=' + checks + ' final_pool=' + pool.length);
})();