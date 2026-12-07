// Minimal normal-Wasm reproduction of the upstream WasmGCTypeAnalyzer
// unreachable-cast Phi oscillation regression (Fixed: 590791365).
// No Sandbox.*, MemoryView, native heap access, or corruption API is used.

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
print('OSC_ONLY: module instantiated');
%WasmTierUpFunction(osc);
print('OSC_ONLY: tier-up returned');
try {
  osc(0);
  print('OSC_ONLY: call returned normally');
} catch (e) {
  print('OSC_ONLY: call trapped:', e.name, String(e.message).slice(0, 120));
}
print('OSC_ONLY: DONE');