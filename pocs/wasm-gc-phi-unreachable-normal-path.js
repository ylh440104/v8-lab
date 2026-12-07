// Normal-path variant of the upstream unreachable-predecessor phi regression.
// It preserves the nested unreachable casts and loop-carried Phi state, but
// separates the condition controlling the intentionally unreachable branch
// from the condition that selects valid loop edges. Calls return normally.
// No Sandbox API, native syntax, or metadata corruption is used.

d8.file.execute('pocs/lib/wasm-module-builder.js');

function makeUnreachableCastDiamond(reachableStruct, varIdx, castStruct, structA) {
  const alloc = reachableStruct === structA
      ? [kExprI32Const, 1, kGCPrefix, kExprStructNew, structA]
      : [kExprI64Const, 2, kGCPrefix, kExprStructNew, reachableStruct];
  return [
    kExprLocalGet, 0,
    kExprIf, kStructRefCode,
      ...alloc,
    kExprElse,
      kExprRefNull, structA,
      kExprRefAsNonNull,
      kExprDrop,
      kExprLocalGet, 1,
      kExprIf, kWasmVoid,
        kExprLocalGet, varIdx,
        kGCPrefix, kExprRefCast, castStruct,
        kExprDrop,
      kExprEnd,
      kExprLocalGet, varIdx,
    kExprEnd,
  ];
}

const builder = new WasmModuleBuilder();
const structA = builder.addStruct([makeField(kWasmI32, true)]);
const structB = builder.addStruct([makeField(kWasmI64, true)]);
const sig = makeSig([kWasmI32, kWasmI32], [kWasmI32]);
builder.addFunction('normalPathOsc', sig)
    .addLocals(kWasmStructRef, 4)
    .addLocals(kWasmI32, 1) // local 6: finite outer-loop counter
    .addBody([
      kExprI32Const, 1, kGCPrefix, kExprStructNew, structA, kExprLocalSet, 2,
      kExprI64Const, 2, kGCPrefix, kExprStructNew, structB, kExprLocalSet, 3,
      kExprI32Const, 20, kExprLocalSet, 6,
      kExprLoop, kWasmVoid,
        // Runtime input 1 is zero, so this branch with an unconditional null
        // trap is skipped. The analyzer still sees the reachable CFG edges.
        kExprLocalGet, 1,
        kExprIf, kWasmVoid,
          kExprRefNull, structA, kExprRefAsNonNull, kExprDrop,
          kExprLoop, kWasmVoid,
            kExprLocalGet, 1, kExprBrIf, 0,
          kExprEnd,
        kExprEnd,
        ...makeUnreachableCastDiamond(structA, 3, structB, structA),
        kExprLocalSet, 4,
        ...makeUnreachableCastDiamond(structB, 2, structA, structA),
        kExprLocalSet, 5,
        kExprLocalGet, 4, kExprLocalSet, 2,
        kExprLocalGet, 5, kExprLocalSet, 3,
        kExprLocalGet, 6, kExprI32Const, 1, kExprI32Sub,
        kExprLocalTee, 6, kExprBrIf, 0,
      kExprEnd,
      kExprI32Const, 42,
    ]).exportFunc();

const {normalPathOsc} = builder.instantiate().exports;
print('NORMAL_PATH_OSC: instantiated');
for (let i = 0; i < 50000; ++i) {
  const result = normalPathOsc(1, 0);
  if (result !== 42) throw new Error('unexpected result=' + result);
  if ((i & 2047) === 2047) print('NORMAL_PATH_OSC: calls=' + (i + 1));
}
print('NORMAL_PATH_OSC: completed 50000 returning calls');