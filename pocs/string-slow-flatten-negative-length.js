// Candidate regression probe for Torque StringSlowFlatten validation gap.
// Run only against an isolated local/CI V8 build with --sandbox-testing.
// This is a diagnostic memory-corruption-API test, not a standalone exploit.
// Flags: --sandbox-testing --allow-natives-syntax

if (typeof Sandbox === 'undefined') {
  throw new Error('requires V8 sandbox testing API');
}

// Make a two-byte ConsString DAG with small, internally consistent-looking
// cached lengths. The final corruption makes the signed int32 length negative.
let s = '\u0800'.repeat(16);
for (let i = 0; i < 27; ++i) {
  s = s + s;
  Sandbox.corruptObjectField(s, 'length', 32);
}
Sandbox.corruptObjectField(s, 'length', 0xffffffff);

// isWellFormed's slow path flattens two-byte strings. On the candidate path,
// Torque StringSlowFlatten allocates from Unsigned(cons.length) then calls
// StringWriteToFlatTwoByte with the signed field. Observe crash / sandbox
// diagnostics. This must not be run on a production target.
String.prototype.isWellFormed.call(s);
throw new Error('candidate did not trap');