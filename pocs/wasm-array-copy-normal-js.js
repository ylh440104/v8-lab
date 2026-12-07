// Normal-JS reachability check for the Wasm GC array.copy JIT candidate.
// This script deliberately does NOT use Sandbox.*, native syntax, or any
// heap-corruption API. It asks whether ordinary JS can pass an externref array
// to a Wasm function whose validated array.copy immediate expects i8 arrays.

d8.file.execute('pocs/lib/wasm-module-builder.js');

const builder = new WasmModuleBuilder();
const $u8arr = builder.addArray(kWasmI8, {mutability: true});
const $refarr = builder.addArray(kWasmExternRef, {mutability: true});
builder.addFunction('alloc_u8', makeSig([kWasmI32], [wasmRefType($u8arr)]))
    .addBody([kExprLocalGet, 0, kGCPrefix, kExprArrayNewDefault, $u8arr])
    .exportFunc();
builder.addFunction('alloc_ref', makeSig([kWasmI32], [wasmRefType($refarr)]))
    .addBody([kExprLocalGet, 0, kGCPrefix, kExprArrayNewDefault, $refarr])
    .exportFunc();
builder.addFunction(
    'copy_u8',
    makeSig([wasmRefType($u8arr), kWasmI32, wasmRefType($u8arr), kWasmI32,
             kWasmI32], []))
    .addBody([kExprLocalGet, 0, kExprLocalGet, 1, kExprLocalGet, 2,
              kExprLocalGet, 3, kExprLocalGet, 4, kGCPrefix, kExprArrayCopy,
              $u8arr, $u8arr])
    .exportFunc();

const {alloc_u8, alloc_ref, copy_u8} = builder.instantiate().exports;
const dst = alloc_u8(64);
const src = alloc_u8(64);
const refs = alloc_ref(64);
copy_u8(dst, 0, src, 0, 64);
print('CONTROL_OK: ordinary JS called valid i8 array.copy length 64');
let rejected = false;
try {
  copy_u8(dst, 0, refs, 0, 64);
} catch (e) {
  rejected = true;
  print('WRONG_TYPE_REJECTED:', e.name, String(e.message).slice(0, 160));
}
if (!rejected) {
  throw new Error('Unexpected: JS passed externref array to i8 array.copy');
}
print('RESULT: ordinary JS cannot supply cross-layout array through this signature');