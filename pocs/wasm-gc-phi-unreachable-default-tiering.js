// Normal-JS reachability test for the upstream WasmGCTypeAnalyzer
// unreachable-predecessor regression (Fixed: 590791365). It exercises the
// upstream oscillation-shaped function through ordinary calls, with no forced
// tier-up, no custom tiering budget, and no Sandbox/corruption API.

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
      kExprLocalGet, 0,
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
builder.addFunction('osc', makeSig([kWasmI32], []))
    .addLocals(kWasmStructRef, 4)
    .addBody([
      kExprI32Const, 1, kGCPrefix, kExprStructNew, structA, kExprLocalSet, 1,
      kExprI64Const, 2, kGCPrefix, kExprStructNew, structB, kExprLocalSet, 2,
      kExprLoop, kWasmVoid,
        kExprLocalGet, 0,
        kExprIf, kWasmVoid,
          kExprRefNull, structA, kExprRefAsNonNull, kExprDrop,
          kExprLoop, kWasmVoid,
            kExprLocalGet, 0, kExprBrIf, 0,
          kExprEnd,
        kExprEnd,
        ...makeUnreachableCastDiamond(structA, 2, structB, structA),
        kExprLocalSet, 3,
        ...makeUnreachableCastDiamond(structB, 1, structA, structA),
        kExprLocalSet, 4,
        kExprLocalGet, 3, kExprLocalSet, 1,
        kExprLocalGet, 4, kExprLocalSet, 2,
        kExprLocalGet, 0, kExprBrIf, 0,
      kExprEnd,
    ]).exportFunc();

const {osc} = builder.instantiate().exports;
print('UNREACHABLE_DEFAULT: instantiated; default tier budget; regular calls only');
for (let i = 0; i < 1000000; ++i) {
  try { osc(0); } catch (_) { /* expected null-deref Wasm trap */ }
  if ((i & 65535) === 65535) print('UNREACHABLE_DEFAULT: calls=' + (i + 1));
}
print('UNREACHABLE_DEFAULT: completed 1000000 calls');