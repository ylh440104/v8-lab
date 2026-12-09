// Bounded release-mode layout sweep using only generated marker strings.
// External strings are obtained via read() and therefore each owns a distinct
// resource. No process memory or unknown file content is inspected.
if (typeof Sandbox !== 'object' || typeof Sandbox.corruptObjectField !== 'function') {
  throw new Error('requires isolated sandbox-testing d8');
}
const EXACT = 4096;
const OVER = 128;
const PAIRS = 24;
const paths = [];
for (let i = 0; i < PAIRS; ++i) {
  const id = String(i).padStart(3, '0');
  const aPath = 'pocs/ext-layout-a-' + id + '.txt';
  const bPath = 'pocs/ext-layout-b-' + id + '.txt';
  const a = read(aPath);
  const b = read(bPath);
  const holder = '\u0800' + a;
  paths.push({id, a, b, holder});
}
print('PAIRS=' + paths.length + ' length=' + EXACT + ' over=' + OVER);
let matches = 0;
for (const p of paths) {
  Sandbox.corruptObjectField(p.holder, 'length', 1 + EXACT + OVER);
  String.prototype.isWellFormed.call(p.holder);
  let got = '';
  for (let k = EXACT; k < EXACT + 12; ++k) {
    got += String.fromCharCode(p.holder.charCodeAt(k) & 0xff);
  }
  const marker = 'MARKER_' + p.id + '_';
  if (got === marker.slice(0, 12)) {
    ++matches;
    print('MATCH id=' + p.id + ' marker=' + JSON.stringify(got));
  }
  // Avoid retaining the corrupted ConsString after this sample.
}
print('SUMMARY pairs=' + PAIRS + ' matches=' + matches +
      ' bytes_read_per_pair=12 payloads=generated_markers_only');