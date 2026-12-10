// Dynamic check for the WasmArray GC-scan face.
// Question: if a WasmArray whose Map stride is 1 (i8) has a WasmTypeInfo that
// reports a *reference* element type, does a GC traversal treat the raw i8
// payload as tagged pointer slots?
//
// Method: seed the i8 payload with a recognisable non-pointer byte pattern, flip
// ONLY the type info's element kind to a ref type, force GC, and observe.
// Uses only the documented sandbox-testing helpers (no MemoryView), because the
// MemoryView path was what aborted in earlier runs.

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

// 64 i8 elements => 64 payload bytes = 16 tagged slots worth of scanning area.
const victim = x.alloc_u8(64);
const refProbe = x.alloc_ref(1);   // used only to read a real ref element kind

print('CONTROL start');
for (let i = 0; i < 64; i++) x.set_u8(victim, i, (i * 37 + 0x21) & 0xff);
if (x.len_u8(victim) !== 64) throw new Error('victim length wrong');
if ((x.get_u8(victim, 0) & 0xff) !== 0x21) throw new Error('payload write failed');
print('CONTROL_OK payload seeded; first byte matches');

const victimMap = Sandbox.getObjectAt(Sandbox.readObjectField(victim, 0));
const victimTiTagged = Sandbox.readObjectField(victimMap, 0x14);
const victimTi = Sandbox.getObjectAt(victimTiTagged);
const oldKind = Sandbox.readObjectField(victimTi, 0x8);
const stride = Sandbox.readObjectField(victimMap, 9, 8);  // Map::WasmByte1

const refMap = Sandbox.getObjectAt(Sandbox.readObjectField(refProbe, 0));
const refTi = Sandbox.getObjectAt(Sandbox.readObjectField(refMap, 0x14));
const refKind = Sandbox.readObjectField(refTi, 0x8);
print('META stride=' + stride + ' oldKind=' + oldKind + ' refKind=' + refKind);
if (stride !== 1 || oldKind === refKind) {
  throw new Error('unexpected metadata; refusing to flip');
}

// Flip ONLY the element-kind field of this array's type info: it now claims a
// reference element type while the Map still says "1 byte per element".
Sandbox.corruptObjectField(victimTi, 0x8, refKind, 32);
print('FLIPPED typeinfo to ref; invoking GC');

let gcThrew = '';
try {
  %CollectGarbage(null);
  print('GC_RETURNED');
} catch (e) {
  gcThrew = String(e).slice(0, 200);
  print('GC_THREW ' + gcThrew);
}

// Restore metadata immediately: any heap visitor after this point must see the
// real i8 layout again.
Sandbox.corruptObjectField(victimTi, 0x8, oldKind, 32);
print('RESTORED kind=' + Sandbox.readObjectField(victimTi, 0x8) +
      ' expected=' + oldKind);

// The payload must still be intact: nothing wrote to it.
let intact = true;
for (let i = 0; i < 64; i++) {
  if ((x.get_u8(victim, i) & 0xff) !== ((i * 37 + 0x21) & 0xff)) { intact = false; break; }
}
print('RESULT gc_threw=' + (gcThrew === '' ? 'no' : 'yes') + ' payload_intact=' + intact);
print('DONE');