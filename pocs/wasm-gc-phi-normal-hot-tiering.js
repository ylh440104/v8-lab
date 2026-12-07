// Ordinary JS/Wasm hot-tiering probe for upstream V8 regression 578750528.
// No native syntax, Sandbox.*, MemoryView, or corruption API is used. Calls are
// constructed to return normally so regular tiering has a chance to reach the
// WasmGCTypeAnalyzer path; this is a diagnostic, not a sandbox escape.

d8.file.execute('pocs/lib/wasm-module-builder.js');

const builder = new WasmModuleBuilder();
const s0 = builder.addStruct([makeField(kWasmI32, true)]);
const s1 = builder.addStruct({
  fields: [makeField(kWasmI32, true), makeField(kWasmI32, true)],
  supertype: s0,
});
const s2 = builder.addStruct({
  fields: [
    makeField(kWasmI32, true),
    makeField(kWasmI32, true),
    makeField(kWasmI32, true),
  ],
  supertype: s1,
  final: true,
});
const noop = builder.addImport('m', 'f', kSig_v_i);

builder.addFunction('make_s1', makeSig([], [wasmRefType(s1)]))
    .addBody([
      kExprI32Const, 10,
      kExprI32Const, 20,
      kGCPrefix, kExprStructNew, s1,
    ])
    .exportFunc();

const sig = makeSig(
    [kWasmI32, wasmRefNullType(s0), wasmRefNullType(s0)], [kWasmI32]);
builder.addFunction('test', sig)
    .addLocals(wasmRefType(s1), 1)
    .addBody([
      kExprI32Const, 10,
      kExprI32Const, 20,
      kGCPrefix, kExprStructNew, s1,
      kExprLocalSet, 3,
      kExprLoop, kWasmVoid,
        kExprLocalGet, 3,
        kGCPrefix, kExprRefTest, s2,
        kExprCallFunction, noop,
        kExprBlock, kWasmRef, s1,
          kExprLocalGet, 1,
          kGCPrefix, kExprBrOnCast, 0b01, 0, s0, s1,
          kExprUnreachable,
        kExprEnd,
        kExprLocalSet, 3,
        kExprLocalGet, 2,
        kExprLocalSet, 1,
        kExprLocalGet, 0,
        kExprI32Const, 1,
        kExprI32Sub,
        kExprLocalTee, 0,
        kExprBrIf, 0,
      kExprEnd,
      kExprI32Const, 42,
    ])
    .exportFunc();

const instance = builder.instantiate({m: {f: x => x}});
const value = instance.exports.make_s1();
const test = instance.exports.test;
print('HOT_TIERING: module instantiated');
for (let i = 0; i < 30000; ++i) {
  const result = test(3, value, value);
  if (result !== 42) throw new Error('unexpected result ' + result);
  if ((i & 1023) === 1023) print('HOT_TIERING: calls=' + (i + 1));
}
print('HOT_TIERING: completed normally');