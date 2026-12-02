/**
 * HandoverView 组件 SSR 冒烟：不依赖浏览器/DOM 测试框架。
 * 用 @vue/compiler-sfc 把 SFC 编译成 JS，esbuild 打包后交给 @vue/server-renderer，
 * SSR 会完整执行 setup 与 computed，覆盖服务接线、渲染分支与关键文案。
 * 运行：node scripts/ssr-handover-smoke.mjs
 */
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc'
import { readFile, rm, writeFile, symlink, mkdir } from 'node:fs/promises'
import os from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const workdir = join(os.tmpdir(), `handover-ssr-${process.pid}`)
const sfcPath = resolve(root, 'src/views/HandoverView.vue')
const virtualEntry = join(workdir, 'entry.ts')
const outFile = join(workdir, 'bundle.mjs')

// SSR 环境没有 localStorage，给最小内存桩，BrowserEventStorage 走空数据分支。
class LocalStorageStub {
  constructor() {
    this.map = new Map()
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null
  }
  setItem(key, value) {
    this.map.set(key, String(value))
  }
  removeItem(key) {
    this.map.delete(key)
  }
}
globalThis.localStorage = new LocalStorageStub()
// BrowserEventStorage 读取 window.localStorage；SSR 环境补一个 window 桩。
globalThis.window = { localStorage: globalThis.localStorage }

async function compileSfc() {
  const source = await readFile(sfcPath, 'utf8')
  const { descriptor } = parse(source, { filename: sfcPath })
  const id = 'handover-smoke'
  const script = compileScript(descriptor, { id })
  const template = compileTemplate({
    source: descriptor.template.content,
    filename: sfcPath,
    id,
    ssr: true,
    // 提供绑定元数据后，SSR 模板会自动注入 setup-ssr 绑定，能取到 <script setup> 的返回值。
    compilerOptions: { bindingMetadata: script.bindings },
  })
  if (template.errors.length) {
    throw new Error(`模板编译失败：${template.errors.map(String).join('; ')}`)
  }
  // 把 export default defineComponent({ ... }) 拆成普通选项对象，再原样重建组件并挂接 SSR 渲染函数。
  // 原产物结尾是 "})\n"（defineComponent 的闭合），选项对象只需要 "}"。
  const scriptBody = script.content
    .replace(/export\s+default\s*\/\*@__PURE__\*\/\s*_defineComponent\(\{/, 'const __sfcOptions = {')
    .replace(/\}\)\s*$/, '}')
  const tplBody = template.code.replace(/export\s+function\s+ssrRender/, 'function ssrRender')
  return [
    scriptBody,
    tplBody,
    'const __sfc = _defineComponent(__sfcOptions)',
    '__sfc.ssrRender = ssrRender',
    'export default __sfc',
  ].join('\n')
}

try {
  await mkdir(workdir, { recursive: true })
  // 外置的 vue 沿目录向上找 node_modules，软链回项目即可解析到同一份实例。
  await symlink(resolve(root, 'node_modules'), join(workdir, 'node_modules'), 'dir')
  const compiled = await compileSfc()
  await writeFile(virtualEntry, compiled, 'utf8')

  await build({
    entryPoints: [virtualEntry],
    outfile: outFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    absWorkingDir: root,
    logLevel: 'warning',
    // 只外置 vue 本体：渲染器与组件必须共用同一份 Vue 实例，否则 createApp/ssr 上下文不兼容。
    external: ['vue', 'vue/server-renderer', '@vue/server-renderer'],
    nodePaths: [resolve(root, 'node_modules')],
    alias: {
      '@': resolve(root, 'src'),
    },
  })

  const { createSSRApp, h } = await import('vue')
  const { renderToString } = await import('@vue/server-renderer')
  const mod = await import(pathToFileURL(outFile).href)

  // 模板用了 RouterLink，SSR 环境没有 vue-router，注册一个等价的 <a> 桩。
  const RouterLinkStub = {
    name: 'RouterLink',
    props: { to: { type: [String, Object], required: true } },
    setup(props, { slots }) {
      return () => h('a', { href: typeof props.to === 'string' ? props.to : props.to.path }, slots.default?.())
    },
  }
  const app = createSSRApp(mod.default)
  app.component('RouterLink', RouterLinkStub)
  const html = await renderToString(app)

  assert.ok(html.includes('data-testid="handover-page"'), '页面根节点渲染')
  assert.ok(html.includes('成排修剪与冠幅补量'), '标题渲染')
  assert.ok(html.includes('data-testid="batch-panel"'), '批次面板渲染')
  assert.ok(html.includes('data-testid="makeup-panel"'), '补量面板渲染')
  assert.ok(html.includes('data-testid="receipt-panel"'), '回执面板渲染')
  assert.ok(html.includes('data-testid="catalog-P3"'), '苗木目录含 P3 静态事实')
  assert.ok(html.includes('P3 本轮未修剪'), '空态展示 P3 隔离说明')
  assert.ok(html.includes('尚无修剪回执'), '空态分支渲染')
  assert.ok(html.includes('data-testid="seed-demo"'), '演示播种按钮存在')
  assert.ok(html.includes('验收日程最早'), 'P2 验收日程事实渲染')
  assert.ok(html.includes('靠近苗圃出口'), 'P4 位置事实渲染')
  assert.ok(!html.includes('undefined'), '渲染结果无 undefined 泄漏')

  console.log('  ✓ 空态 SSR 渲染通过，关键面板与静态事实齐全')

  // 第二个实例：预置演示现场事件（等价浏览器 localStorage 里已有数据后重开应用）。
  // 领域源码是 TS，先让 esbuild 产出一份可执行的 handover 领域包。
  await build({
    entryPoints: [resolve(root, 'src/domain/handover/index.ts')],
    outfile: join(workdir, 'domain.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    logLevel: 'warning',
    alias: { '@': resolve(root, 'src') },
  })
  const handover = await import(pathToFileURL(join(workdir, 'domain.mjs')).href)
  const memory = new handover.MemoryStorage()
  const seeder = new handover.HandoverService(memory)
  const BATCH = 'PRUN-ROW-20261202'
  const must = (result) => assert.ok(result.ok, result.message)
  must(seeder.submitPruningBatch({ batchId: BATCH, shift: '上午班', plantIds: ['P1', 'P2', 'P5'] }))
  must(seeder.confirmBatch(BATCH, '上午班'))
  must(seeder.recordReading({ batchId: BATCH, shift: '上午班', plantId: 'P2', axis: 'EW', value: 120 }))
  must(seeder.reprune({ batchId: BATCH, shift: '午后班', plantId: 'P2', pruneType: '复剪' }))
  must(seeder.submitPruningBatch({ batchId: BATCH, shift: '午后班', plantIds: ['P4'] }))
  must(seeder.confirmBatch(BATCH, '午后班'))
  must(seeder.recordReading({ batchId: BATCH, shift: '午后班', plantId: 'P4', axis: 'EW', value: 95 }))
  must(
    seeder.submitMakeupRequest({
      requestId: 'MAKEUP-20261202-PM',
      batchId: BATCH,
      shift: '午后班',
      budgetMinutes: 12,
      toolCount: 1,
      eligiblePlantIds: ['P2', 'P4'],
    }),
  )
  globalThis.localStorage.setItem('nursery-marker:handover-events', JSON.stringify(seeder.getEvents()))

  const seededApp = createSSRApp(mod.default)
  seededApp.component('RouterLink', RouterLinkStub)
  const seededHtml = await renderToString(seededApp)

  assert.ok(seededHtml.includes('data-testid="request-box-MAKEUP-20261202-PM"'), '补量申请卡片渲染')
  assert.ok(seededHtml.includes('data-testid="scheduled-MAKEUP-20261202-PM-P2"'), 'P2 出现在实际安排行')
  assert.ok(seededHtml.includes('data-testid="deferred-MAKEUP-20261202-PM-P4"'), 'P4 出现在顺延续作行')
  assert.ok(seededHtml.includes('最早验收：可保住'), '渲染出保住最早验收结论')
  assert.ok(seededHtml.includes('近处短活：本班先不办结'), '渲染出近处短活不办结结论')
  assert.ok(seededHtml.includes('data-testid="receipt-P2-r1"'), 'P2 第 1 轮历史回执渲染')
  assert.ok(seededHtml.includes('data-testid="receipt-P2-r2"'), 'P2 第 2 轮当前回执渲染')
  assert.ok(seededHtml.includes('已被新一轮替代'), 'P2 旧回执状态为已替代')
  assert.ok(!seededHtml.includes('data-testid="receipt-P3-r1"'), 'P3 未修剪，没有任何修剪回执')

  console.log('  ✓ 播种演示现场后 SSR 渲染通过：P2 实排、P4 顺延、验收结论与历史回执均正确呈现')
  console.log(`  ✓ 播种态输出 HTML 长度 ${seededHtml.length} 字符，无运行时异常`)
  console.log('组件 SSR 冒烟通过 ✅')
} finally {
  await rm(workdir, { recursive: true, force: true })
}
