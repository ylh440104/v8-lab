# triage notes — 2026-12-07

## 0. 规则约束（决定搜索策略）

v8CTF 自 M156 起要求：**提交中使用的每一个 bug 都必须是本人首报**。
因此"拿分支上已修的 n-day 去打"= 无效提交。可行策略只有两类：

1. 找 **main 上仍未修复** 的 bug（天然满足首报）。
2. 找"修复不完整"留下的**兄弟路径**——同一危险模式，修复只堵了一条路。

第 2 类需要先知道 V8 最近修了什么，再从修复反推未堵的路径。下面的审计日志就是按这个思路走的。

## 1. 目标信息

| 项 | 值 |
|---|---|
| 靶 | `chrome-158` / `chrome-158.v8ctf.ctfcompetition.com:1337` |
| Chrome | `158.0.8127.36`（chrome-for-testing linux64） |
| V8 | `branch-heads/15.8`（分支尖端 15.8.62.94） |
| 启动 | `chrome --headless=new --no-sandbox ... <user supplied URL>` |
| OS sandbox | 已禁用（`--no-sandbox`），但 V8 sandbox 仍开启（CI `--sandbox-testing` 实测） |
| Flag | `/flag/flag`，格式 `v8CTF{$unix_timestamp:$signature}` |
| 规则 | M156 起提交中使用的每个 bug 都必须由提交者首报 |


### L9 · Wasm table-index/runtime slow paths

* Runtime builtins such as `Runtime_WasmFunctionTableGet/Set`, `Runtime_WasmTableGrow`,
  and `Runtime_WasmTableInit` read `table_index` / `segment_index` values that are
  commonly guarded by `DCHECK_LT` in C++.
* Caller audit: these runtime entry points are reached from V8-generated Wasm
  builtins, not directly from JS. Liftoff/Turboshaft lower module table
  immediates to constants; validators decode table/segment indexes and the
  builtins perform table-entry bounds checks. Slow function-table get/set are
  reached only after the builtin has already checked `index < current_length`.
* `memory_base/size(memory_index)` have `SBXCHECK` against the trusted
  `memory_bases_and_sizes` array length.
* Conclusion: no demonstrated way for JS or corrupted in-sandbox data to supply
  an arbitrary table index through these compiler-generated call sites in this
  pass. Keep as defense-in-depth audit item; not a finding.

### L10 · Wasm string linear-memory encoders

* `Runtime_WasmStringNewWtf8/Wtf16` checks `IsInBounds` before creating a view;
  UTF-16 explicitly checks `size_in_codeunits <= kMaxUInt32/2` before multiply.
* `Runtime_WasmStringEncodeWtf16` checks memory bounds and 2-byte alignment
  before `String::WriteToFlat`.
* `EncodeWtf8` checks both maximum encoded size and measured encoded size with
  `base::IsInBounds<size_t>` before the encoder writes.
* Conclusion: no offset/length bypass identified.

### L11 · Torque `StringSlowFlatten` (candidate still unresolved)

* Release Torque `dcheck` is not a security check; the parallel C++ factory path
  contains a runtime `String::kMaxLength` validation, but the Torque builtin
  allocates directly.
* `cons.length` is a signed `int32` field. `Unsigned(cons.length)` feeds the
  tail-array layout/allocation, while the same field is passed as `int32` to an
  external C++ writer which receives `uint32_t` after the ABI conversion.
* The candidate now has a diagnostic PoC at
  `pocs/string-slow-flatten-negative-length.js`. It must only be executed in
  `d8 --sandbox-testing` compiled with
  `v8_enable_memory_corruption_api=true`.
* Still unconfirmed: proof that a JS-reachable invalid length survives all
  layout/allocation guards, original x64 instructions, actual OOB write size,
  and any out-of-cage effect. Do not call this a confirmed bug until those are
  established.


## 2. 流水线状态

* `build-v8.yml`：x64 / arm64 双矩阵，variant = release | asan | debug
* `test.yml`：d8 执行 + **真实 Chrome 158.0.8127.36** 靶场复现
* 已验证：chrome job 成功拉起靶场页面（`GET /poc.js 200`），`/flag/flag` 已模拟
* 两个环境坑，已解决：
  * SD 卡 FUSE 不允许 git 建 `.git/objects/*` → 改用 Contents API 推送（`tools/push.py`）
  * 设备侧 DNS 解析不了 `*.blob.core.windows.net`（Actions 日志跳转目标）→ 用签名 URL + `download_file` 取日志
  * `DEPOT_TOOLS_UPDATE=0` 会让 depot_tools 跳过 bootstrap，`gn` 起不来 → 已移除并显式 `ensure_bootstrap`

## 3. 审计日志

### L1 · enum cache 右截断（GC 与 for..in 的竞态）
* 机制：`mark-compact.cc:4086 TrimEnumCache()` 在 GC 中把共享 enum cache 的
  keys/indices `RightTrimArray` 到 map 当前枚举数。谁只持有 keys 数组而不保 map 存活，
  旧长度就会越界。
* 已修：`9e9c536bd [*lev] Retain enumerator map across VisitForInNext enum cache load`
  —— Maglev/Turbolev 插入 `Retain(cache_type)`，回归测试 `regress-590253989`。
* 复查：`keys.cc GetFastEnumPropertyKeys()` 持有 `DirectHandle<Map> map`，map 存活 → 不会触发。
* 结论：四个执行层（Ignition/Maglev/Turbolev/TurboFan）当前均未见漏洞，**暂结案**。

### L2 · for..in 快速路径穿透 `JSToObject`
* 修复 `76c101993 [compiler] Guard JSToObject unwrap in fast for..in optimizations`：
  对原始值，`JSToObject` 会新建 wrapper，穿透它是错的；修法是对 `kForInOrWith` 模式
  加 `CheckReceiver`。
* 待办：检查 Maglev / Turboshaft 的同构 reducer 是否也需要 `CheckReceiver`。

### L3 · 内联 sort 缺 checkpoint
* 修复 `40b884f84`：`JSCallReducer` 内联 `Array.prototype.sort` 时，循环头与 comparefn
  调用之间没有 Checkpoint，内联 wasm comparefn 的参数转换会产生 eager deopt，
  而 deopt 点落在"之前的比较函数已产生副作用"之后 → 状态不一致。
* 待办：审计 JSCallReducer 里其它"内联调用 + 输入端可能产生 eager deopt"的位置。

### L4 · 编译器对沙箱内活对象的读取（硬化类）
* 修复 `1db26676c`：`MapRef::instance_type()` 改为用 broker 快照而不是读活 Map；
  `ElementAccessInfo::elements_kind_` 对 prototype-proxy 改为 `NO_ELEMENTS` 并加
  `CHECK(!is_proxy_on_prototype())`；`escape-analysis.cc OffsetOfElementAt` 的
  int 位移溢出改用 `CheckedNumeric`。
* 待办（成本最低）：`escape-analysis.cc` 里其它未做溢出检查的偏移/索引算术。

### L5 · 上下文槽 load 丢 control（生成器/可恢复函数）
* 修复 `0b690e4bf`：`JSLoadContextNoCell` lowering 用 `graph()->start()` 当 control，
  纯 `LoadField` 因此可被调度到 resumable loop 的 `SwitchOnGeneratorState` 之前，
  读到未初始化/过期槽位。修法是把 control 变成操作符的真实输入
  （arity `0,1,0,1` → `0,1,1,1`），并让 lowering 取 `GetControlInput(node)`。
* 复查 main：`ReduceJSLoadContextNoCell` / `ReduceJSStoreContextNoCell` /
  `ReduceJSHasContextExtension` / `ReduceJSLoadContext` 全部已改用节点自身 control，
  且 `ForContextSlot` 的用法都带 control。**未发现残留点**。

### L6 · for..in 内联回调的 Checkpoint 完整性
* 复查 main `js-call-reducer.cc`：forEach / reduce / map / filter / find / every-some /
  sort 的内联回调点前均有 Checkpoint；sort 额外在回调之后补
  `SortContinueFromSnapshotAfterCallbackEagerFrameState`（因为它要按 temp_array 快照
  继续，是唯一"回调后仍需重入"的结构）。**无缺失**。

### L7 · JSDispatchTable 动态参数个数（审计完成）
* 修复 `32f5392c3`：内置函数序言改为 `DynamicJSParameterCount()`，移除
  `SetSupportsDynamicParameterCount`。
* 不变量（`code-stub-assembler.cc:20850` / `:2277`）：dispatch handle 不在栈上保活，
  参数计数必须在**任何可能触发 GC 的操作之前**读取；`DCHECK(IsAtStart())` 在编译期
  强制这一点，`EmitBuiltinProlog` 也确实先取计数再做 stack check。
* 更关键：`TailCallJSCode`（`csa.cc:2296` / `:2312`）在 `V8_ENABLE_SANDBOX` 下用
  `CSA_SBXCHECK` 重新校验「期望参数计数 == 表项参数计数 == code 参数计数」，不一致
  直接崩溃。所以在开启 V8 sandbox 的 Chrome 上，这条路径**已被硬化**，不再是可以
  打成内存破坏的洞。

### L8 · 目标是否启用 V8 sandbox（实测，结论改变了整体策略）
用 `--js-flags=--sandbox-testing` 探测（该 flag 仅在 `#ifdef V8_ENABLE_SANDBOX`
时存在）。目标 `158.0.8127.36` 的输出：

```
Sandbox testing mode is enabled. Only sandbox violations will be reported...
Sandbox bounds: [0x3fff00000000,0x40ff00000000)
```

**V8 sandbox 是开启的。** 因此：

* 笼内任意读写 **不足以** RCE；要读 `/flag/flag` 必须拿到**笼外原语**，或者
  「笼内 AAR/AAW + 一次 sandbox escape」。
* 这解释了为什么奖金是 $20k，以及规则里为什么专门点名 "V8 sandbox" 漏洞。
* 由此，搜索目标应从「任意 V8 内存破坏」收敛到**沙箱硬化面**：
  external pointer table / code pointer table / trusted space / JSDispatchTable /
  WasmCodePointerTable / sandboxed pointer 解引用。

## 4. 下一步优先级（按 sandbox escape 重排）

1. **所有 `[sandbox]` 前缀修复的兄弟路径**（这是唯一直接相关的高价值区）：
   `[sandbox] Bound length in String::ToStdString/ToCString`、
   `[sandbox][wasm] Decompress tagged parameters`、
   `[sandbox][wasm] Do not allocate last segment in WasmCodePointerTable`、
   `[sandbox] Fix parameter count race in JSDispatchEntry initialization`、
   `[cfi] Enforce JitAllocationType in StartOfAllocationAt`、
   `[wasm][sandbox] Prevent clearing non-nullable WasmDispatchTables`
2. **OSR + deopt mark**（`5ce7f7f1e`）：OSR 进入点与 `SwitchOnGeneratorState` 交互
3. `TryReuseDispatch` / DeadValue 帧状态族
4. 产物落地后上差分/重入 fuzzing；若要本地验证 sandbox 原语，另开
   `v8_enable_memory_corruption_api` 的 d8 变体

### 已排除
* `DataView` 取/存路径：`ToIndex` 之后重新取 `byte_offset`/`viewSize`，RAB/GSAB 防护完整。
* Maglev typed-array 快速路径：`maglev-graph-builder.cc:8841` 明确对 resizable view bailout。
* `ReduceJSToObject`（main）：有副作用分支用 `TypeGuard(node_type)` 收敛类型，
  receiver 判定保守，未见可穿透点。

## 4. 下一步优先级（更新）

1. **L7** JSDispatchTable / 动态 argc 与新 prolog 的字节级审计（新机制，越界即栈破坏）
2. **OSR + deopt mark**（`5ce7f7f1e`）：OSR 进入点与 `SwitchOnGeneratorState` 的交互
3. `TryReuseDispatch` / DeadValue 帧状态族：继续找 reducer 里对 FrameState 中 DeadValue 的漏判

## Static audit continuation — 2026-12-07

### L12 · Wasm table slow-path runtime indexes

* Runtime helpers (`Runtime_WasmFunctionTableGet/Set`, `Runtime_WasmTableInit`,
  `Runtime_WasmTableCopy`, `Runtime_WasmTableGrow/Fill`) have some adjacent
  `DCHECK` index checks, so I traced their callers rather than treating the
  `DCHECK` alone as a finding.
* Wasm table indexes at the call sites are module immediates produced by the
  validated decoder / compiler. `WasmTableGet/Set` check element index against
  `current_length` before loading/storing; slow function-table helpers are only
  called after that check. `TableInit`/`TableCopy` use overflow-safe
  `base::IsInBounds`; `TableFill` checks `start <= size` before subtracting.
* `WasmTrustedInstanceData::memory_base/size` checks a memory index against the
  trusted bases-and-sizes array with `SBXCHECK` before indexing. Dispatch-table
  writes use `SBXCHECK_BOUNDS` and validate the function signature against the
  table type.
* No JS-controlled path into arbitrary table indices found in this pass; no
  finding.

### L13 · Torque `StringSlowFlatten` candidate (revised details)

* The suspect path is Torque `StringSlowFlatten`, not C++ `SlowFlatten`: C++
  factory allocation checks `String::kMaxLength`; Torque's string allocation
  macro has only a release-disabled `dcheck`.
* `String.length_` is stored as signed `int32`, while C++ `String::length()`
  returns `uint32_t`. Torque applies `Unsigned(cons.length)` to the allocation
  length, then passes the signed field through an external helper into
  `WriteToFlat(uint32_t length)`. A malformed negative cached length is a
  specific signed/unsigned mismatch to investigate.
* Torque tail-array sizing uses `TryInt32Mul` and `TryIntPtrAdd`, which detect
  arithmetic overflow. The generic Torque allocation's size predicate is only
  a `dcheck`; CSA allocation still checks that the byte size is a positive Smi.
* Dynamic testing used artifact from run `47780155470`, but inspection of its
  `version.txt` showed `V8 16.1.0 (candidate)`, not target 15.8.62.94. Thus those
  results are **not target-version evidence**:
  * negative-root probe: crash filter reported “harmless memory access
    violation (inside sandbox)”;
  * large-child probe: `isWellFormed()` returned normally.
* Root cause of version mismatch: after checking out requested branch, the
  workflow ran plain `gclient sync`, which reset V8 to the default branch.
  Workflow now uses `gclient sync --revision v8@...` and prints version macros.
* **Status: unresolved candidate.** Do not report as confirmed. Need a new run
  whose artifact proves V8 15.8.62.94, then inspect generated x64 code and the
  exact fault/write extent. No out-of-sandbox effect has been shown.

### L14 · Wasm i32/i64 address-conversion sandbox checks

* Turboshaft `MemOrTableAddressToUintPtrOrOOBTrap` uses `ChangeUint32ToUintPtr`
  for i32 addresses. The source explicitly says this prevents a corrupted high
  32-bit word from becoming an out-of-sandbox address.
* Liftoff `PopIndexToVarState` zero-extends memory32 on 64-bit hosts. For
  memory64/table64 on 32-bit hosts it checks high words and traps if nonzero.
* No backend in this pass was found to sign-extend an untrusted i32 address to
  pointer width. No bypass found.

### CI and public-target status

* Run `47780155470` completed and persisted `d8-sandbox-release`.
* Its artifact reported V8 16.1.0, while the selected commit reports
  15.8.62.94. Cause: an unpinned second `gclient sync` reset the V8 checkout.
  That artifact and the two probes run against it are **not** evidence for
  chrome-158.
* The workflow now pins the solution revision with `gclient sync --revision
  v8@...` and prints version macros; that corrected workflow has not yet been
  run, so there is no target-matched artifact yet.
* Google DoH resolved the target to `34.141.228.96`; TCP/1337 is reachable and
  returns a kCTF proof-of-work challenge. No PoC has been submitted to the
  public target.

## Current conclusion

No new vulnerability is confirmed. `StringSlowFlatten` remains a candidate
requiring original-machine-code validation on V8 15.8.62.94. The prior dynamic
runs used V8 16.1.0 and do not establish target-version behavior.

## Exact comparison with internal bug 585869521

* `585869521` is an internal Chromium/V8 bug ID, not a CVE identifier.
* It maps to commit `5796f2ed1d48`, titled
  `[intl] Use ToStdString for Intl.Locale tag to bound UTF-8 length`.
* Its affected code is `src/objects/js-locale.cc::ApplyOptionsToTag`: the old
  path used `v8::String::Utf8Value`, narrowed its `size_t` length to `int32_t`,
  and passed it to ICU. The fix uses `String::ToStdString()` and passes the
  `std::string` directly.
* The prerequisite string-length guard is the separate commit
  `133ba8e4a90f` / bug `579314138`, which adds `SBXCHECK_LE` to
  `String::ToCString` and `String::ToStdString`. That fix is present in the
  15.8 branch.
* The official regression for `585869521` corrupts a flat string length to
  `2^31` / a UTF-8 byte count of `0xffffffff`, then reaches `Intl.Locale` and
  ICU. It is not a `StringSlowFlatten` test.

Therefore `585869521` and the current `StringSlowFlatten` candidate are **not
the same code path**. They share the same test-only precondition (an
in-sandbox-corrupted String length) and the same broad class (missing length
validation), but the fixed bug is the `Intl.Locale`/ICU narrowing path, while
our candidate is the Torque flatten allocation/copy path. The candidate remains

## L15 · Wasm GC `array.copy` type-info / physical-stride confusion (candidate)

* `WasmArray` stores its physical element stride in `Map::WasmByte1`, set when
  the map is created from the validated canonical array type. `WasmTypeInfo` has
  a separate `canonical_element_type` field in sandboxed heap memory.
* For JIT code, Turboshaft `ArrayCopy` first performs two
  `BoundsCheckArrayWithLength` checks. Small copies are inlined using the
  module's validated `src_imm.array_type`; larger copies call the external C
  helper `wasm::array_copy_wrapper`.
* That C helper currently reads `src_array->map()->wasm_type_info()->element_type()`
  to decide between tagged-slot copying and raw-byte copying. Physical
  `ElementAddress()` uses the map's encoded stride; `ElementSlot()` uses tagged
  slot width and only has a `DCHECK` that TypeInfo says the array is reference
  typed. I have not found a runtime `SBXCHECK` comparing the map stride and
  TypeInfo against the module's trusted canonical type at the helper.
* Therefore, if an attacker already has an in-sandbox memory-corruption
  primitive and changes a canonical i8-array TypeInfo to a ref type, a large
  `array.copy` could make the helper use tagged-slot width for a byte array.
  This is a plausible **in-cage OOB** candidate, not yet a sandbox escape.
* Mainline commit `c0909d7b9585` added
  `array-copy-ref-bypass-element-size-confusion.js` under `--wasm-jitless`;
  DrumBrake now calls `CheckArrayObjectLayout` against trusted array types.
  That test exercises a separate interpreter path, not the default JIT C helper.
  But because the related test is public, the first-reporter/novelty status is
  uncertain and must be checked before reporting.
* The target's JIT C helper is selected only for arrays above the inline-copy
  threshold (for i8, >20 elements). Its downstream `WriteBarrier::ForRange`
  and actual memory effects have not been validated with original machine code.

**Status: high-priority static candidate; not a confirmed v8CTF exploit.** It
requires a separate corruption primitive, and every bug in that chain would
need to be first-reported by the submitter. No out-of-cage effect has been shown.


