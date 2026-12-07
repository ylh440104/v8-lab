// Normal-Wasm control-flow variant of the upstream WasmGCTypeAnalyzer phi
// regression. It keeps the unreachable null/cast paths in the module but uses
// condition=1 to take the non-trapping paths and a finite counter to return.
// No Sandbox APIs, native memory access, or corruption are used.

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
builder.addFunction('normalLoop', makeSig([kWasmI32, kWasmI32], [kWasmI32]))
    .addLocals(kWasmStructRef, 4)  // locals 2..5
    .addBody([
      kExprI32Const, 1, kGCPrefix, kExprStructNew, structA, kExprLocalSet, 2,
      kExprI64Const, 2, kGCPrefix, kExprStructNew, structB, kExprLocalSet, 3,
      kExprLoop, kWasmVoid,
        // Keep an unreachable trap and nested loop in the CFG without taking
        // it when called with condition=1.
        kExprLocalGet, 0, kExprI32Const, 2, kExprI32Eq,
        kExprIf, kWasmVoid,
          kExprRefNull, structA, kExprRefAsNonNull, kExprDrop,
          kExprLoop, kWasmVoid,
            kExprLocalGet, 0, kExprBrIf, 0,
          kExprEnd,
        kExprEnd,
        ...makeUnreachableCastDiamond(structA, 3, structB, structA),
        kExprLocalSet, 4,
        ...makeUnreachableCastDiamond(structB, 2, structA, structA),
        kExprLocalSet, 5,
        kExprLocalGet, 4, kExprLocalSet, 2,
        kExprLocalGet, 5, kExprLocalSet, 3,
        kExprLocalGet, 1,
        kExprI32Const, 1,
        kExprI32Sub,
        kExprLocalTee, 1,
        kExprBrIf, 0,
      kExprEnd,
      kExprI32Const, 42,
    ]).exportFunc();

const {normalLoop} = builder.instantiate().exports;
print('NORMAL_LOOP: instantiated');
for (let i = 0; i < 2000; ++i) {
  const result = normalLoop(1, 20);
  if (result !== 42) throw new Error('unexpected result=' + result);
  if ((i & 127) === 127) print('NORMAL_LOOP: calls=' + (i + 1));
}
print('NORMAL_LOOP: completed normally');