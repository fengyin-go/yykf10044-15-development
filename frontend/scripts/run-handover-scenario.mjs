// 用项目已有的 esbuild 把 TypeScript 场景脚本打包成临时 ESM，再交给 Node 运行。
// 不引入 vitest 等新依赖；断言来自 node:assert。
import { build } from 'esbuild'
import { rm } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import os from 'node:os'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const entry = resolve(root, 'scripts/run-handover-scenario.ts')
const outFile = resolve(os.tmpdir(), `handover-scenario-${process.pid}.mjs`)

try {
  await build({
    entryPoints: [entry],
    outfile: outFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    absWorkingDir: root,
    logLevel: 'warning',
  })
  await import(pathToFileURL(outFile).href)
} finally {
  await rm(outFile, { force: true })
}
