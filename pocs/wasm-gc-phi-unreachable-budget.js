// Ordinary-JavaScript reachability probe for the upstream
// WasmGCTypeAnalyzer unreachable-Phi OOM regression (Fixed: 590791365).
// Uses only valid Wasm GC bytecode and JS calls; no Sandbox API, native
// intrinsics, heap corruption, or forced tier-up. Default tiering budget is
// intentionally left to the runner (13,000,000 in this build).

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
print('BUDGET_PROBE: instantiated; no forced tier-up; default budget left unchanged');
for (let i = 0; i < 300000; ++i) {
  try { osc(0); } catch (_) { /* expected Wasm trap from unreachable branch */ }
  if ((i & 16383) === 16383) print('BUDGET_PROBE: calls=' + (i + 1));
}
print('BUDGET_PROBE: completed 300000 trapped calls');