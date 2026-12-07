// Ordinary-JS tiering reachability check for the WasmGCTypeAnalyzer
// unreachable-predecessor regression. No % intrinsics, Sandbox APIs, native
// memory access, or metadata corruption are used. The loop invokes a Wasm export
// repeatedly so V8's regular tiering policy can choose optimization.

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
print('NORMAL_TIERING: module instantiated; invoking without tier-up intrinsic');
for (let i = 0; i < 20000; ++i) {
  try { osc(i & 1); } catch (_) { /* the regression body traps on either path */ }
  if ((i & 255) === 255) print('NORMAL_TIERING: calls=' + (i + 1));
}
print('NORMAL_TIERING: completed 20000 calls without forced tier-up');