// Pure-JavaScript string stress probe. It never calls Sandbox APIs and never
// mutates object metadata; it only exercises ordinary string entry points and
// checks basic length invariants. Used as negative evidence for the
// StringSlowFlatten normal-JS reachability question.
//
// Run (isolated d8):
//   d8 --allow-natives-syntax pocs/string-normal-js-stress.js

(function () {
  let checks = 0;
  function check(name, cond) {
    checks++;
    if (!cond) throw new Error('INVARIANT_FAIL: ' + name);
  }
  function eq(name, a, b) { check(name + '(' + a + '!=' + b + ')', a === b); }

  // 1. Two-byte ConsString DAG, flattened via common public APIs.
  let cons = '\u0800'.repeat(16);
  for (let i = 0; i < 20; i++) cons = cons + cons;
  eq('cons.length', cons.length, 16 * (1 << 20));
  check('cons.isWellFormed', cons.isWellFormed() === true);
  check('cons.toWellFormed', cons.toWellFormed() === cons);
  eq('cons.charCodeAt0', cons.charCodeAt(0), 0x800);
  eq('cons.charCodeAtLast', cons.charCodeAt(cons.length - 1), 0x800);
  eq('cons.slice.length', cons.slice(1, 11).length, 10);
  eq('cons.substring.length', cons.substring(3, 9).length, 6);
  eq('cons.substr.length', cons.substr(5, 4).length, 4);

  // 2. Empty-first-part shapes that TurboFan can also create.
  const a = '\u0800'.repeat(8);
  const b = 'x'.repeat(8);
  eq('emptyFirst.length', ('' + a).length, a.length);
  eq('emptyLast.length', (a + '').length, a.length);
  const mixed = '' + (a + b);
  eq('mixed.length', mixed.length, a.length + b.length);
  check('mixed.flat', mixed.isWellFormed() === true);

  // 3. Case conversion, including length-changing mappings.
  eq('upper.ss', '\u00df'.toUpperCase(), 'SS');
  eq('upper.ss.length', '\u00df'.toUpperCase().length, 2);
  eq('lower.sigma', '\u03a3'.toLowerCase(), '\u03c3');
  eq('upper.ligature.length', '\ufb03'.toUpperCase().length, 3);
  check('upper.turkish', '\u0130'.toUpperCase().length >= 1);
  eq('longUpper.length', ('a\u00df' + 'b'.repeat(64)).toUpperCase().length, 67);
  eq('longLower.length', ('A\u03a3' + 'B'.repeat(64)).toLowerCase().length, 66);

  // 4. Normalization.
  eq('nfd.length', '\u00e9'.normalize('NFD').length, 2);
  eq('nfc.length', 'e\u0301'.normalize('NFC').length, 1);
  check('normalize.idempotent', 'a\u0308'.normalize('NFC') === '\u00e4');

  // 5. Slice/substring edge offsets on a SlicedString parent.
  const longAscii = 'abcdefghijklmnopqrstuvwxyz'.repeat(4);
  const sliced = longAscii.substring(10, longAscii.length - 10);
  eq('sliced.length', sliced.length, longAscii.length - 20);
  eq('sliced2.length', sliced.substring(5, sliced.length - 5).length, sliced.length - 10);
  eq('slice-negative', longAscii.slice(-5).length, 5);
  eq('slice-oob', longAscii.slice(0, 10000).length, longAscii.length);

  // 6. Split / replace / match with cons input.
  eq('split.parts', (a + b + a).split('x').length, 2);
  eq('replace.length', (a + b + a).replace(/x+/g, 'Y').length, a.length + 1 + a.length);
  eq('replaceAll.length', (a + b + a).replaceAll('x', '').length, a.length * 2);
  eq('match.capture', (a + b + a).match(/(x+)/)[1].length, 8);

  // 7. Repeat / pad.
  eq('repeat.length', 'ab'.repeat(1000).length, 2000);
  eq('padStart.length', 'ab'.padStart(1024, '-').length, 1024);
  eq('padEnd.length', 'ab'.padEnd(1024, 'xy').length, 1024);
  eq('padStart.noop', 'abcdef'.padStart(3).length, 6);

  // 8. Array join / String.raw / JSON round-trip.
  eq('join.length', [a, b, a].join('').length, a.length * 2 + b.length);
  eq('join.sep.length', ['a', 'b', 'c'].join('--').length, 7);
  eq('raw.length', String.raw`a\nb`.length, 4);
  eq('json.parse.length', JSON.parse(JSON.stringify({ k: a + b })).k.length, a.length + b.length);

  // 9. String iterator / codePointAt boundaries.
  let iterated = 0;
  for (const ch of a + b) { iterated++; void ch; }
  eq('iterator.count', iterated, a.length + b.length);
  eq('codePointAt.bmp', a.codePointAt(0), 0x800);
  eq('codePointAt.oob', 'a'.codePointAt(5), undefined);

  // 10. Deep concat chains.
  let chain = '';
  for (let i = 0; i < 200; i++) chain = chain + 'ab';
  eq('chain.length', chain.length, 400);
  check('chain.flat', chain.isWellFormed() === true);

  // 11. Wasm JS String Builtins surface, if exposed in this build.
  if (typeof WebAssembly === 'object' && WebAssembly.String) {
    const S = WebAssembly.String;
    if (typeof S.substring === 'function') {
      eq('wasm.substring.length', S.substring('abcdef', 1, 5).length, 4);
    }
    if (typeof S.concat === 'function') {
      eq('wasm.concat.length', S.concat('ab', 'cde').length, 5);
    }
  }

  print('NORMAL_JS_STRESS_OK checks=' + checks);
})();