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
| 启动 | `chrome --headless=new --no-sandbox ... <url>` |
| 关键结论 | 渲染进程**不在沙箱内**，单个 V8 内存破坏 bug 即可直接 RCE 读 `/flag/flag` |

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
4. arm64 d8 产物落地后，上**差分/重入 fuzzing**（JIT vs `--jitless` 对比 + RAB 重入）
