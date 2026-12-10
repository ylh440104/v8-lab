// CONTROL for the WasmArray GC-scan face.
// Identical to wasm-array-gc-scan-probe.js EXCEPT that the WasmTypeInfo element
// kind is NOT flipped to a reference type. Everything else (same allocations,
// same payload seeding, same %CollectGarbage(null) call) is unchanged, so any
// difference in outcome is attributable solely to the type-info flip.

if (typeof Sandbox !== 'object' ||
    typeof Sandbox.corruptObjectField !== 'function' ||
    typeof Sandbox.readObjectField !== 'function' ||
    typeof Sandbox.getObjectAt !== 'function') {
  throw new Error('sandbox testing APIs unavailable');
}

d8.file.execute('pocs/lib/wasm-module-builder.js');

const builder = new WasmModuleBuilder();
const $i8 = builder.addArray(kWasmI8, {mutability: true});
const $ref = builder.addArray(kWasmExternRef, {mutability: true});
const refT = wasmRefType($i8);

builder.addFunction('alloc_u8', makeSig([kWasmI32], [refT]))
    .addBody([kExprLocalGet, 0, kGCPrefix, kExprArrayNewDefault, $i8])
    .exportFunc();
builder.addFunction('alloc_ref', makeSig([kWasmI32], [wasmRefType($ref)]))
    .addBody([kExprLocalGet, 0, kGCPrefix, kExprArrayNewDefault, $ref])
    .exportFunc();
builder.addFunction('set_u8', makeSig([refT, kWasmI32, kWasmI32], []))
    .addBody([kExprLocalGet, 0, kExprLocalGet, 1, kExprLocalGet, 2,
              kGCPrefix, kExprArraySet, $i8])
    .exportFunc();
builder.addFunction('get_u8', makeSig([refT, kWasmI32], [kWasmI32]))
    .addBody([kExprLocalGet, 0, kExprLocalGet, 1, kGCPrefix, kExprArrayGetU, $i8])
    .exportFunc();
builder.addFunction('len_u8', makeSig([refT], [kWasmI32]))
    .addBody([kExprLocalGet, 0, kGCPrefix, kExprArrayLen])
    .exportFunc();

const x = builder.instantiate().exports;

const victim = x.alloc_u8(64);
const refProbe = x.alloc_ref(1);

print('CONTROL start');
for (let i = 0; i < 64; i++) x.set_u8(victim, i, (i * 37 + 0x21) & 0xff);
if (x.len_u8(victim) !== 64) throw new Error('victim length wrong');
if ((x.get_u8(victim, 0) & 0xff) !== 0x21) throw new Error('payload write failed');
print('CONTROL_OK payload seeded; first byte matches');

const victimMap = Sandbox.getObjectAt(Sandbox.readObjectField(victim, 0));
const victimTiTagged = Sandbox.readObjectField(victimMap, 0x14);
const victimTi = Sandbox.getObjectAt(victimTiTagged);
const oldKind = Sandbox.readObjectField(victimTi, 0x8);
const stride = Sandbox.readObjectField(victimMap, 9, 8);

const refMap = Sandbox.getObjectAt(Sandbox.readObjectField(refProbe, 0));
const refTi = Sandbox.getObjectAt(Sandbox.readObjectField(refMap, 0x14));
const refKind = Sandbox.readObjectField(refTi, 0x8);
print('META stride=' + stride + ' oldKind=' + oldKind + ' refKind=' + refKind +
      ' (NO FLIP in this control)');

// Deliberately do NOT flip the element kind here.
print('NOT_FLIPPED; invoking GC identically to the probe');
let gcThrew = '';
try {
  %CollectGarbage(null);
  print('GC_RETURNED');
} catch (e) {
  gcThrew = String(e).slice(0, 200);
  print('GC_THREW ' + gcThrew);
}

print('RESTORED_SKIPPED kind=' + Sandbox.readObjectField(victimTi, 0x8) +
      ' expected=' + oldKind);

let intact = true;
for (let i = 0; i < 64; i++) {
  if ((x.get_u8(victim, i) & 0xff) !== ((i * 37 + 0x21) & 0xff)) { intact = false; break; }
}
print('RESULT gc_threw=' + (gcThrew === '' ? 'no' : 'yes') + ' payload_intact=' + intact);
print('DONE');