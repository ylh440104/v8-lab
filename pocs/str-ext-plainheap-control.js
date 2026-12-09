// Marker-only external-string probe designed for a release/control d8 build with
// ExternalStringsCage disabled. It keeps reads bounded to the two synthetic
// 4096-byte test payloads and prints a marker checksum. Never use real data.
if (typeof Sandbox !== 'object' || typeof Sandbox.corruptObjectField !== 'function') {
  throw new Error('requires isolated --sandbox-testing memory-corruption API');
}
const A = read('pocs/ext-pad-a.txt');
const B = read('pocs/ext-pad-b.txt');
const root = '\u0800' + A;
const N = 4096;
const OVER = 64;
print('A.length=' + A.length + ' B.length=' + B.length +
      ' A.tagged=' + Sandbox.getAddressOf(A) +
      ' B.tagged=' + Sandbox.getAddressOf(B));
Sandbox.corruptObjectField(root, 'length', 1 + N + OVER);
const flattened = String.prototype.isWellFormed.call(root);
print('flattened=' + flattened + ' corrupted_length=' + root.length);
let bytes = [];
for (let i = N; i < N + OVER; ++i) bytes.push(root.charCodeAt(i) & 0xff);
const text = String.fromCharCode(...bytes);
print('OOB_TEST_MARKER=' + JSON.stringify(text.slice(0, 16)));
print('MARKER_MATCH=' + text.startsWith('MARKER_B_'));
// Show only a bounded portion of the synthetic adjacent payload, not arbitrary
// process memory.
print('OOB_TEST_BYTES=' + bytes.slice(0, 32).join(','));