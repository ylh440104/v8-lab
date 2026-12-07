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

## What is not yet proven

* That Chrome 158.0.8127.36's generated code reaches the C helper at the chosen
  copy size and does not route through a different protected path.
* The exact helper argument/layout and copy width in the target binary.
* Whether `CopyRange` / write barriers produce a useful controlled corruption,
  versus a contained crash.
* Any out-of-cage effect. In-cage OOB alone is not enough for this v8CTF target.
* That the issue is novel and first-reported. The public JITless regression is
  related and must be disclosed during any coordinated report.

## Next static steps

1. Confirm generated target x64 code selects `wasm_array_copy` for length > 20.
2. Trace `WasmTypeInfo`/Map sharing and confirm the candidate uses a canonical
   type object whose corruption changes helper dispatch while Map stride stays
   unchanged.
3. Inspect `CopyRange` write-barrier / concurrent-marking branches for exact
   length and slot access semantics.
4. Only after these checks, run the original target-version machine code in an
   isolated artifact. No equivalent-code simulation.
5. Do not publish a corruption PoC or exploit until the novelty and target
   applicability are established.