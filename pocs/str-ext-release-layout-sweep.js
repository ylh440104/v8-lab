// Bounded release-mode layout sweep using only generated marker strings.
// External strings are obtained via read() and therefore each owns a distinct
// resource. No process memory or unknown file content is inspected.
if (typeof Sandbox !== 'object' || typeof Sandbox.corruptObjectField !== 'function') {
  throw new Error('requires isolated sandbox-testing d8');
}
const EXACT = 4096;
const OVER = 128;
const a = read('pocs/ext-pad-a.txt');
const b = read('pocs/ext-pad-b.txt');
const holder = '\u0800' + a;
print('A.length=' + a.length + ' B.length=' + b.length +
      ' A.tagged=' + Sandbox.getAddressOf(a) +
      ' B.tagged=' + Sandbox.getAddressOf(b));
%DebugPrint(a);
Sandbox.corruptObjectField(holder, 'length', 1 + EXACT + OVER);
String.prototype.isWellFormed.call(holder);
let got = '';
for (let k = EXACT; k < EXACT + 12; ++k) {
  got += String.fromCharCode(holder.charCodeAt(k) & 0xff);
}
print('LEAK_HEAD=' + JSON.stringify(got));
print('MARKER_MATCH=' + (got.indexOf('MARKER_B_') === 0));