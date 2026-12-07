// Ordinary Wasm GC control-flow diagnostic based on the upstream regression
// for unreachable Phi predecessors. It intentionally does not use Sandbox.*,
// MemoryView, native heap access, or corruption APIs. It tests whether the JIT
// reaches the expected traps / terminates rather than constructing an exploit.

d8.file.execute('pocs/lib/wasm-module-builder.js');

function runCase(name, fn, arg) {
  try {
    const value = fn(arg);
    print(name + ': RETURNED ' + value);
  } catch (e) {
    print(name + ': THREW ' + e.name + ' ' + String(e.message).slice(0, 140));
  }
}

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
const importedNoop = builder.addImport('m', 'f', kSig_v_i);
const mainSig = makeSig([kWasmI32], []);
builder.addFunction('main', mainSig)
    .addLocals(kWasmStructRef, 3)
    .addBody([
      kExprI32Const, 1, kGCPrefix, kExprStructNew, structA, kExprLocalSet, 1,
      kExprI32Const, 1, kGCPrefix, kExprStructNew, structA, kExprLocalSet, 2,
      kExprLoop, kWasmVoid,
        ...makeUnreachableCastDiamond(structB, 1, structA, structA),
      kExprLocalSet, 3,
      kExprLocalGet, 3,
      kGCPrefix, kExprRefTest, structB,
      kExprCallFunction, importedNoop,
      kExprLoop, kWasmVoid,
          kExprLocalGet, 3, kGCPrefix, kExprRefCast, structA, kExprDrop,
          kExprLocalGet, 0,
          kExprIf, kWasmVoid,
            kExprLoop, kWasmVoid,
              kExprLocalGet, 0, kExprBrIf, 0,
            kExprEnd,
            ...makeUnreachableCastDiamond(structB, 2, structA, structA),
            kExprLocalSet, 3,
            kExprBr, 1,
          kExprEnd,
        kExprEnd,
        kExprI64Const, 3, kGCPrefix, kExprStructNew, structB, kExprLocalSet, 1,
        kExprI64Const, 3, kGCPrefix, kExprStructNew, structB, kExprLocalSet, 2,
        kExprLocalGet, 0, kExprBrIf, 0,
      kExprEnd,
    ]).exportFunc();

const oscSig = makeSig([kWasmI32], []);
builder.addFunction('osc', oscSig)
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

const instance = builder.instantiate({m: {f: () => 0}});
const {main, osc} = instance.exports;
print('BEFORE_TIER_UP');
%WasmTierUpFunction(main);
%WasmTierUpFunction(osc);
print('AFTER_TIER_UP');
runCase('main_zero', main, 0);
runCase('main_one', main, 1);
runCase('osc_zero', osc, 0);
print('DONE: completed ordinary Wasm GC regression inputs');