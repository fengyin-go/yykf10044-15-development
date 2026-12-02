# 苗木标记本

育苗技术员在田间离线标记苗木生长、虫害观测和土壤样本，回到网络后核对本机留存记录。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 样地登记 | `plot` | 样地 | 样地编号、地理位置、面积亩数 |
| 苗木标记 | `seedling` | 苗木 | 苗木编号、树种名称、种植日期 |
| 生长记录 | `growth` | 生长记录 | 记录日期、株高变化、胸径变化 |
| 虫害观测 | `pest` | 虫害观测 | 观测日期、虫害种类、危害等级 |
| 土壤样本 | `soil` | 土壤样本 | 采样日期、采样深度、酸碱度pH |
| 现场拍照 | `photo` | 现场拍照 | 拍摄日期、拍摄对象、照片描述 |
| 浇水日志 | `water` | 浇水日志 | 浇水日期、浇水量升、浇水方式 |
| 施肥记录 | `fertilizer` | 施肥记录 | 施肥日期、肥料种类、施用量克 |
| 移栽记录 | `transplant` | 移栽记录 | 移栽日期、移出样地、移入样地 |
| 死亡报告 | `death` | 死亡报告 | 死亡日期、死亡原因、处置方式 |
| 树种目录 | `species` | 树种 | 树种名称、科属分类、适宜土壤 |
| 供苗记录 | `supplier` | 供苗记录 | 供应商名称、供苗批次、供苗数量 |
| 苗圃分区 | `zone` | 苗圃分区 | 分区编号、分区面积、灌溉方式 |
| 气候记录 | `climate` | 气候记录 | 记录日期、最高温度、最低温度 |
| 修剪记录 | `pruning` | 修剪记录 | 修剪日期、修剪类型、修剪强度 |
| 支撑桩 | `stake` | 支撑桩 | 桩体编号、安装日期、桩体材质 |
| 覆根记录 | `mulch` | 覆根记录 | 覆根日期、覆盖材料、覆盖厚度 |
| 根系检查 | `root` | 根系检查 | 检查日期、根系深度、须根密度 |
| 冠幅测量 | `canopy` | 冠幅测量 | 测量日期、东西冠幅、南北冠幅 |
| 采种记录 | `seed` | 采种记录 | 采集日期、母树编号、种子数量 |

## 修剪交班（成排修剪 · 冠幅补量排程）

独立的事件溯源领域，位于 `frontend/src/domain/handover/`，控制台页面是侧边栏的
「修剪交班」（路由 `/handover`，视图 `src/views/HandoverView.vue`）。它解决普通修剪记录
缺少**成排修剪交班**的问题：

- **现场多选 + 逐株回执**：一次成排批次多选多株（如 P1–P5，P3 未修不勾选），手机批量确认后
  每株各出具一张逐株回执；同批次号重复提交幂等，只追加提交痕迹，不产生重复事实。
- **轮次与历史证据**：午后复剪自动开新一轮，旧轮次回执与读数（如 P2 上午的旧东西读数）原样
  保留为历史证据，不再作为本轮有效读数；同一轮同一方向重复上报会被拒绝，不覆盖现场事实。
- **修剪结果同步冠幅待办**：已确认修剪、当前轮次读数未齐的植株自动进入冠幅测量待办；未修剪
  的 P3 天然不在其中。通用「冠幅测量」工作台顶部会展示这份同步待办。
- **补量申请与量具排程**：交班人只提交本班可执行的补量申请（预算分钟、量具数、许可进入名单），
  不替测量员指定植株。应用按用途（验收优先于移出）、轮次、时长在同一把量具的预算内贪心排程，
  并明确给出两个结论：`protectsEarliestAcceptance`（能否保住最早验收）与
  `finishesNearbyShortJob`（能否先办结靠近出口的近处短活），同时列出全做超预算等备选方案。
- **未安排不冒充完成**：顺延续作的植株分株回执保持 `open`，不能在本申请里办结；下一班凭原回执
  续作。实测结束时回写所用轮次与班次，两向齐备才能办结测量，再按现场用途验收或移出留苗区。
- **可重放**：所有事实是不可变事件，存于独立 localStorage 键
  `nursery-marker:handover-events`，应用重开后全量重放，回执、有效读数、历史证据与排程完整重建。

验证（不引入新依赖，esbuild 即时打包 TS 后由 Node 执行）：

```bash
cd frontend
npm test              # 端到端场景断言 + HandoverView 的 SSR 冒烟
npm run test:handover # 仅 11 组端到端场景
npm run test:ssr      # 仅组件 SSR 渲染冒烟（空态 + 播种演示态）
```

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `nursery-marker:entries` 这一项，或调用 `resetModule(模块)`。
