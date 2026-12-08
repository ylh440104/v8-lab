// Isolated, test-API-only diagnostic for the StringSlowFlatten leaf copy.
// Requires --use-external-strings so that d8's read() returns an
// ExternalOneByteString whose characters live outside the main sandbox.
// Flags: --sandbox-testing --allow-natives-syntax --use-external-strings

if (typeof Sandbox !== 'object' ||
    typeof Sandbox.corruptObjectField !== 'function') {
  throw new Error('requires sandbox memory-corruption API');
}

const POC_PATH = 'pocs/string-slow-flatten-external-leaf.js';
const ext = read(POC_PATH);
print('ext.length= ' + ext.length + ' ext.size= ' + Sandbox.getSizeOf(ext));
print('ext.addr= ' + Sandbox.getAddressOf(ext));
%DebugPrint(ext);

// A two-byte left operand keeps the ConsString on the two-byte map, so
// String.prototype.isWellFormed cannot take its one-byte fast path.
const root = '\u0800' + ext;
print('root.length= ' + root.length);

// Corrupt only the in-cage ConsString length. The external resource stays
// intact, so StringSlowFlatten allocates for the corrupted length and then
// asks the external leaf for that many characters.
const FAKE = 0x8000;
Sandbox.corruptObjectField(root, 'length', FAKE + 1);
print('ROOT_LENGTH_CORRUPTED to ' + (FAKE + 1));

try {
  const r = String.prototype.isWellFormed.call(root);
  print('RETURNED_NORMALLY result= ' + r + ' root.length= ' + root.length);
  let codes = [];
  for (let i = ext.length - 4; i < ext.length + 24; i++) {
    codes.push(root.charCodeAt(i));
  }
  print('TAIL_CODES= ' + codes.join(','));
} catch (e) {
  print('EXCEPTION= ' + e);
}
