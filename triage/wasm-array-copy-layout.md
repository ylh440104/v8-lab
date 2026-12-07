# Wasm JIT `array.copy` TypeInfo / physical-stride mismatch — candidate

**Status:** high-priority static candidate; **not confirmed**, not a v8CTF exploit.
**Target branch:** `branch-heads/15.8`; **target build:** Chrome `158.0.8127.36`.

## Security-relevant code paths

### JIT path

`src/wasm/turboshaft-graph-interface.cc::ArrayCopy`:

1. Calls `BoundsCheckArrayWithLength` for destination and source.
2. Gets the operation's element type from the validated Wasm module immediate
   (`src_imm.array_type->element_type()`).
3. For lengths above its inline-copy threshold (i8 threshold is 20), calls
   `ExternalReference::wasm_array_copy()` → `wasm::array_copy_wrapper` in
   `src/wasm/wasm-external-refs.cc`.

The bounds check is on logical array lengths and does not itself verify that a
runtime object still has its canonical physical layout after sandbox memory
corruption.

### C helper

The current 15.8 and main versions of `array_copy_wrapper`:

* gets `element_type` from `src_array->map()->wasm_type_info()->element_type()`;
* if it reports ref elements, computes `ObjectSlot`s and uses `Heap::CopyRange` /
  `MoveRange` (tagged-slot width);
* otherwise uses `WasmArray::ElementAddress` and the Map-encoded stride.

`WasmArray::ElementAddress()` uses `Map::WasmByte1` via
`DecodeElementSizeFromMap(map)`. `WasmArray::ElementSlot()` advances by
`kTaggedSize` and checks `WasmTypeInfo::element_type().is_ref()` only with a
`DCHECK`, which is absent in release builds. The helper does not currently
compare the map stride, TypeInfo element type, and trusted canonical type with
an `SBXCHECK`.

## Candidate mismatch

If a sandbox corruption primitive changes the `WasmTypeInfo` for an i8 array to
an externref type while leaving its Map stride as one byte, then a large
`array.copy` can select the ref path and copy `length * kTaggedSize` bytes from
an allocation sized for `length * 1` bytes. This is a plausible **in-cage OOB
read/write** candidate. It does not, by itself, establish an out-of-cage access
or solve v8CTF.

The default JIT path is distinct from the interpreter path: the JIT uses the C
helper for sufficiently large copies, while the Turboshaft inline path uses the
module's static element type. The helper therefore deserves a separate audit.

## Public related test / novelty caveat

Mainline commit `c0909d7b9585` added
`test/mjsunit/sandbox/drumbrake/array-copy-ref-bypass-element-size-confusion.js`
with `--wasm-jitless`. The test corrupts TypeInfo and expects the DrumBrake
interpreter's new `CheckArrayObjectLayout` to reject it. That is clear evidence
the **general type/layout confusion class is already public**. It is not, by
itself, proof that the JIT C-helper path was fixed: the test is JITless-only and
the current JIT helper still reads TypeInfo for the copy width. But novelty and
first-reporter eligibility are uncertain; do not represent this as a fresh
independent bug without checking the full history and disclosure status.

## Current assessment after static trace

The decoder validates both array type immediates and reference subtyping. The
Turboshaft JIT path checks logical source/destination bounds, uses the module's
static type for small inline copies, and calls the C helper only for sufficiently
large copies. The C helper still selects ref-slot versus raw-byte copy from
sandbox-resident TypeInfo, while physical stride is encoded separately in the
Map.

A public mainline JITless DrumBrake regression (`c0909d7b9585`) demonstrates the
general TypeInfo/physical-layout confusion class and adds `CheckArrayObjectLayout`
for that interpreter path. It does not exercise the default JIT C helper, but it
creates a serious novelty/first-reporter caveat. No target x64 machine-code
validation or useful OOB primitive has been demonstrated, and no out-of-cage
effect has been shown.

### L17 · JIT Wasm GC `array.copy` helper (candidate; linked to public JITless regression)

* Decoder validates array immediates and source-element subtype. Turboshaft
  checks `index + length` overflow and both array bounds before dispatch.
* For large arrays (i8 threshold > 20), Turboshaft calls the C helper
  `wasm::array_copy_wrapper`; small copies inline element operations using the
  module's static type.
* The C helper still selects `CopyRange` (tagged slots) vs `MemCopy/MemMove`
  from sandbox-resident `WasmTypeInfo::element_type()`, while actual physical
  byte stride comes from `Map::WasmByte1`. `WasmArray::ElementSlot`'s matching
  `is_ref()` check is only `DCHECK`. If type metadata is corrupted from i8 to
  ref, large copy may use 4-byte tagged slots for 1-byte elements.
* `CopyRange` on a young destination performs raw `MemCopy(len * kTaggedSize)`;
  therefore the apparent mismatch is not automatically stopped by a write
  barrier. It is still an **in-cage** memory-corruption primitive and needs a
  separate TypeInfo-corruption primitive; no standalone JS trigger or escape
  has been shown.
* Public mainline commit `c0909d7b9585` adds a JITless DrumBrake regression for
  the same TypeInfo/layout confusion class. DrumBrake validates against trusted
  array types, but that test does not cover the default JIT C helper. Novelty
  and duplicate status are unresolved.

**Disposition:** retain only as a possible JIT sibling of the public JITless
issue. Not a confirmed new finding or v8CTF exploit. Do not publish a corruption
PoC until target behavior and novelty are established.