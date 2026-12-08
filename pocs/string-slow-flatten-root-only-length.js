// Isolated diagnostic for the Torque StringSlowFlatten length hypothesis.
// This intentionally corrupts one in-cage String field with a test-only API.
// Run only in disposable d8 built with v8_enable_memory_corruption_api=true.
// This is not a normal-web exploit or challenge payload.

if (typeof Sandbox !== 'object' ||
    typeof Sandbox.corruptObjectField !== 'function') {
  throw new Error('requires isolated d8 with the sandbox corruption API');
}

// Build a modest, valid two-byte ConsString DAG using ordinary string addition.
// Leave child cached lengths intact to isolate a corrupted root-length effect.
const seed = '\u0800'.repeat(13);
let root = seed;
for (let i = 0; i < 5; ++i) root = root + root;  // 416 logical code units
print('VALID_DAG_READY length=', root.length);

// Artificial signed int32 -1 bit pattern. This is only a post-corruption sink
// probe; it does not demonstrate that ordinary web content can create this.
Sandbox.corruptObjectField(root, 'length', 0xffffffff);
print('ROOT_LENGTH_CORRUPTED; invoking Torque StringPrototypeIsWellFormed');

// Target `.94`'s two-byte builtin path calls Torque Flatten/StringSlowFlatten.
// A crash needs ASan evidence or a write observer to distinguish source-read,
// destination-write, and other in-cage failures.
const result = String.prototype.isWellFormed.call(root);
print('UNEXPECTED_RETURN', result);