// Diagnostic variant for the Torque StringSlowFlatten length mismatch.
// Run only in isolated d8 built with v8_enable_memory_corruption_api=true.
// Flags: --sandbox-testing --allow-natives-syntax

if (typeof Sandbox !== 'object' ||
    typeof Sandbox.corruptObjectField !== 'function') {
  throw new Error('requires sandbox memory-corruption API');
}

const left = '\u0800'.repeat(16);   // sequential two-byte string, small allocation
const right = '\u0800'.repeat(16);
const root = left + right;          // non-flat two-byte ConsString
print('before', left.length, right.length, root.length,
      Sandbox.getSizeOf(left), Sandbox.getSizeOf(root));

// Make the left child's cached length much larger than its allocation, but
// keep the root's allocation tiny. StringSlowFlatten should then traverse the
// left child while using a mismatched parent/child cached length.
Sandbox.corruptObjectField(left, 'length', 0x7fffffff);
Sandbox.corruptObjectField(root, 'length', 1);
print('corrupted metadata; invoke isWellFormed');

const result = String.prototype.isWellFormed.call(root);
print('unexpected normal return', result, root.length);
throw new Error('candidate returned normally');