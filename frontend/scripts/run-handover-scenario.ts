/* eslint-disable no-console */
/**
 * 修剪交班端到端场景验证（事件溯源，内存事件存储）。
 * 运行：node scripts/run-handover-scenario.mjs
 * （由 esbuild 从本 TypeScript 源即时打包，不引入新依赖。）
 */
import assert from 'node:assert/strict'
import { HandoverService, MemoryStorage } from '../src/domain/handover/index.ts'
import { canopyTodos, historicalReadings, validReadings } from '../src/domain/handover/index.ts'

const storage = new MemoryStorage()
const svc = new HandoverService(storage)

function check(label, result) {
  assert.equal(result.ok, true, `期望成功：${label}，实际：${result.message}`)
  console.log(`  ✓ ${label} —— ${result.message}`)
}

function checkFail(label, result, fragment) {
  assert.equal(result.ok, false, `期望失败：${label}`)
  if (fragment) assert.ok(result.message.includes(fragment), `错误信息应包含「${fragment}」，实际：${result.message}`)
  console.log(`  ✓ ${label}（按规则拒绝）—— ${result.message}`)
}

const BATCH = 'PRUN-ROW-20261202'
const REQUEST = 'MAKEUP-20261202-PM'

console.log('\n== 1. 上午：成排多选提交修剪批次（P3 未修，不在多选内） ==')
check(
  '提交 P1/P2/P5 上午批次',
  svc.submitPruningBatch({
    batchId: BATCH,
    shift: '上午班',
    plantIds: ['P1', 'P2', 'P5'],
    pruneTypes: { P1: '常规修剪', P2: '常规修剪', P5: '常规修剪' },
    note: 'P1–P5 成排处理，P3 未修',
  }),
)
check('手机批量确认，逐株出具回执', svc.confirmBatch(BATCH, '上午班'))
{
  const state = svc.getState()
  assert.deepEqual(Object.keys(state.plants).sort(), ['P1', 'P2', 'P5'])
  assert.equal(state.plants.P3, undefined, 'P3 未修剪，不应进入台账')
  for (const plantId of ['P1', 'P2', 'P5']) {
    assert.equal(state.plants[plantId].receipts.length, 1)
    assert.equal(state.plants[plantId].receipts[0].status, 'open')
  }
  console.log('  ✓ 每株各有一张 open 逐株回执，P3 不在台账')
}

console.log('\n== 2. 上午 P2 只量了东西一向，南北没量 ==')
check(
  '记录 P2 上午东西读数（第 1 轮）',
  svc.recordReading({ batchId: BATCH, shift: '上午班', plantId: 'P2', axis: 'EW', value: 120, note: '上午东西实测' }),
)
checkFail(
  '同一轮重复上报 P2 东西读数被拒绝（不覆盖现场事实）',
  svc.recordReading({ batchId: BATCH, shift: '上午班', plantId: 'P2', axis: 'EW', value: 999 }),
  '已存在',
)
{
  const state = svc.getState()
  assert.deepEqual(validReadings(state, 'P2').map((r) => r.axis), ['EW'])
  assert.equal(validReadings(state, 'P2')[0].value, 120)
  console.log('  ✓ P2 第 1 轮仅有东西读数 120，南北缺口保留')
}

console.log('\n== 3. 午后 P2 复剪：旧东西读数只留作上午证据 ==')
check(
  '安排并记录 P2 午后复剪（开第 2 轮）',
  svc.reprune({ batchId: BATCH, shift: '午后班', plantId: 'P2', pruneType: '复剪', note: '午后复剪' }),
)
{
  const state = svc.getState()
  assert.equal(state.plants.P2.currentRound, 2)
  const oldReceipt = state.plants.P2.receipts.find((r) => r.round === 1)
  assert.equal(oldReceipt.status, 'superseded')
  assert.equal(historicalReadings(state, 'P2').length, 1)
  assert.equal(historicalReadings(state, 'P2')[0].value, 120)
  assert.equal(historicalReadings(state, 'P2')[0].superseded, true)
  assert.deepEqual(validReadings(state, 'P2'), [], '复剪后当前轮次无有效读数，需重新量')
  console.log('  ✓ 旧东西读数 120 原样保留为上午证据，当前有效读数清零')
}

console.log('\n== 4. 午后 P4 只修一次并独立确认，已有本轮有效东西读数 ==')
check(
  '提交 P4 午后修剪（同批次补登，现场多选）',
  svc.submitPruningBatch({
    batchId: BATCH,
    shift: '午后班',
    plantIds: ['P4'],
    pruneTypes: { P4: '常规修剪' },
    note: 'P4 午后只修一次',
  }),
)
// 同批次补登是幂等提交：批次已存在，不新增批次事实，但 P4 需要在批次植株里才能确认。
{
  const state = svc.getState()
  assert.equal(Object.keys(state.batches).length, 1, '仍是同一个成排批次')
  assert.deepEqual(state.batches[BATCH].plantIds.sort(), ['P1', 'P2', 'P4', 'P5'])
  assert.ok(state.batches[BATCH].submissions.length >= 2, '两次提交痕迹都留存')
  console.log('  ✓ 同批次二次提交幂等，提交痕迹追加，P4 进入批次植株名单')
}
check('P4 独立确认（再次确认批次只补齐 P4 回执）', svc.confirmBatch(BATCH, '午后班'))
check(
  '记录 P4 本轮东西读数',
  svc.recordReading({ batchId: BATCH, shift: '午后班', plantId: 'P4', axis: 'EW', value: 95, note: 'P4 午后东西' }),
)
{
  const state = svc.getState()
  assert.equal(state.plants.P4.currentRound, 1)
  assert.equal(state.plants.P4.receipts.length, 1)
  assert.deepEqual(validReadings(state, 'P4').map((r) => r.axis), ['EW'])
  console.log('  ✓ P4 仅一轮、一张回执，东西读数有效，只缺南北')
}

console.log('\n== 5. 冠幅测量待办同步：缺口植株都在，P3 不混入 ==')
{
  const todos = canopyTodos(svc.getState()).map((t) => `${t.plantId}:${t.missingAxes.join('+')}:${t.durationMinutes}分钟`)
  assert.ok(todos.includes('P2:EW+NS:12分钟'))
  assert.ok(todos.includes('P4:NS:5分钟'))
  assert.ok(todos.some((t) => t.startsWith('P1:')), 'P1 已修剪未测量，两向全缺，属于冠幅待办')
  assert.ok(todos.some((t) => t.startsWith('P5:')), 'P5 已修剪未测量，两向全缺，属于冠幅待办')
  assert.ok(!todos.some((t) => t.startsWith('P3')), 'P3 未修剪，不能出现在冠幅待办')
  console.log(`  ✓ 冠幅待办：${todos.join('；')}`)
}

console.log('\n== 6. 交班人提交补量申请（不指定植株），应用按轮次/时长/用途排程 ==')
// 本班冲突只发生在 P2 与 P4 之间：现场口径两株都许可进入；
// 交班人不替测量员指定植株，只开放这两个许可名额，P3 未修剪由规则强制排除。
const requestResult = svc.submitMakeupRequest({
  requestId: REQUEST,
  batchId: BATCH,
  shift: '午后班',
  budgetMinutes: 12,
  toolCount: 1,
  eligiblePlantIds: ['P2', 'P4'],
})
check('提交补量申请', requestResult)
{
  const plan = requestResult.plan
  assert.deepEqual(plan.candidates.map((c) => c.plantId), ['P2', 'P4'], '允许进入的只有 P2、P4')
  assert.ok(!plan.candidates.some((c) => c.plantId === 'P3'), 'P3 不允许进入')
  assert.deepEqual(plan.scheduled.map((c) => c.plantId), ['P2'], '实际安排 P2')
  assert.deepEqual(plan.deferred.map((c) => c.plantId), ['P4'], 'P4 顺延')
  assert.equal(plan.usedMinutes, 12)
  assert.equal(plan.remainingMinutes, 0)
  assert.equal(plan.withinBudget, true)
  assert.equal(plan.protectsEarliestAcceptance, true, '保住最早验收')
  assert.equal(plan.finishesNearbyShortJob, false, '近处短活本班不办结')
  const allAlternative = plan.alternatives.find((a) => a.name === '两株同量具全做')
  assert.equal(allAlternative.feasible, false)
  assert.equal(allAlternative.totalMinutes, 17)
  const shortAlternative = plan.alternatives.find((a) => a.name === '近处短活优先')
  assert.equal(shortAlternative.protectsEarliestAcceptance, false)
  console.log('  ✓ 12 分钟预算内安排 P2（12 分钟），P4（5 分钟）顺延；全做需 17 分钟超预算')
  console.log('  ✓ 结论：最早验收可保住，近处短活本班先不办结')
}

console.log('\n== 7. 打开实领的测量工作，核对预算与 P3 隔离 ==')
check('测量员领取测量工作', svc.openMeasurementWork(REQUEST, '午后班'))
{
  const request = svc.getState().requests[REQUEST]
  assert.equal(request.status, 'opened')
  assert.deepEqual(request.allowedPlantIds, ['P2', 'P4'])
  assert.ok(!request.allowedPlantIds.includes('P3'))
  assert.equal(request.plan.usedMinutes, 12)
  assert.ok(request.plan.usedMinutes <= request.budgetMinutes)
  console.log('  ✓ 实领名单仅 P2，安排不超 12 分钟预算，P3 未混入')
}
check('重复领取保持幂等', svc.openMeasurementWork(REQUEST, '午后班'))

console.log('\n== 8. 补完第一株 P2：两向补齐后才能办结并验收 ==')
checkFail(
  'P2 只补南北、东西仍缺时不能办结测量',
  svc.completeMeasurement(REQUEST, '午后班', 'P2'),
  '仍缺',
)
check(
  '补 P2 新一轮东西读数（复剪后重新量）',
  svc.recordReading({ batchId: BATCH, shift: '午后班', plantId: 'P2', axis: 'EW', value: 128, note: '复剪后东西' }),
)
check(
  '补 P2 南北读数',
  svc.recordReading({ batchId: BATCH, shift: '午后班', plantId: 'P2', axis: 'NS', value: 110, note: '复剪后南北' }),
)
check('P2 实测结束，回写轮次与班次', svc.completeMeasurement(REQUEST, '午后班', 'P2'))
{
  const state = svc.getState()
  const receipt = state.plants.P2.receipts.find((r) => r.round === 2)
  assert.equal(receipt.status, 'measured')
  assert.equal(receipt.completedShift, '午后班')
  assert.equal(state.requests[REQUEST].status, 'completed', '实领植株全部完成，申请关闭')
  assert.equal(historicalReadings(state, 'P2').length, 1, '上午旧读数仍在历史证据中')
  console.log('  ✓ P2 第 2 轮回执 measured，回写「午后班」，申请完成；旧证据未丢')
}
checkFail('P2 未办结前不能验收的前置状态已越过，直接验证用途守卫', svc.releasePlant({ shift: '午后班', plantId: 'P2', purpose: 'moveOut' }), '用途')
check('P2 通过验收（最早验收株实际放行）', svc.releasePlant({ shift: '午后班', plantId: 'P2', purpose: 'acceptance' }))
{
  const receipt = svc.getState().plants.P2.receipts.find((r) => r.round === 2)
  assert.equal(receipt.status, 'released')
  assert.equal(receipt.releasePurpose, 'acceptance')
  console.log('  ✓ P2 已实际进行验收并办结')
}

console.log('\n== 9. P4 未安排：不能冒充完成，凭分株回执下一轮续作 ==')
checkFail('P4 不能在本申请里办结测量', svc.completeMeasurement(REQUEST, '午后班', 'P4'), '不在本班实领安排')
checkFail('P4 读数未齐不能移出', svc.releasePlant({ shift: '午后班', plantId: 'P4', purpose: 'moveOut' }), '读数未齐')
{
  const receipt = svc.getState().plants.P4.receipts[0]
  assert.equal(receipt.status, 'open', 'P4 回执保持开口，续作凭证还在')
  const todos = canopyTodos(svc.getState()).map((t) => t.plantId)
  assert.ok(todos.includes('P4'), 'P4 仍在冠幅待办，等待下一轮续作')
  assert.ok(!todos.includes('P2'), 'P2 已办结，不再有待办')
  console.log('  ✓ P4 仍为 open 回执与冠幅待办，未被标记完成；P2 已移出待办')
}

console.log('\n== 10. 下一班：P4 凭原回执续作，补南北后移出 ==')
const NEXT_REQUEST = 'MAKEUP-20261203-AM'
const nextRequest = svc.submitMakeupRequest({
  requestId: NEXT_REQUEST,
  batchId: BATCH,
  shift: '次日上午班',
  budgetMinutes: 12,
  toolCount: 1,
  eligiblePlantIds: ['P4'],
})
check('次日补量申请仍能识别 P4', nextRequest)
assert.deepEqual(nextRequest.plan.scheduled.map((c) => c.plantId), ['P4'])
check('领取次日测量工作', svc.openMeasurementWork(NEXT_REQUEST, '次日上午班'))
check(
  '补 P4 南北读数（东西读数沿用本轮有效值，不重测）',
  svc.recordReading({ batchId: BATCH, shift: '次日上午班', plantId: 'P4', axis: 'NS', value: 88, note: '只补南北' }),
)
check('P4 实测结束并回写轮次班次', svc.completeMeasurement(NEXT_REQUEST, '次日上午班', 'P4'))
check('P4 从现场留苗区移走', svc.releasePlant({ shift: '次日上午班', plantId: 'P4', purpose: 'moveOut' }))
{
  const state = svc.getState()
  const receipt = state.plants.P4.receipts[0]
  assert.equal(receipt.round, 1, 'P4 全程只有一轮')
  assert.equal(receipt.status, 'released')
  assert.equal(receipt.completedShift, '次日上午班')
  assert.deepEqual(
    validReadings(state, 'P4').map((r) => `${r.axis}=${r.value}@R${r.round}`),
    ['EW=95@R1', 'NS=88@R1'],
  )
  assert.ok(
    !canopyTodos(state).some((todo) => todo.plantId === 'P4'),
    'P4 待办关闭，留苗区可移走',
  )
  console.log('  ✓ P4 东西 95 + 南北 88 齐备，移出留苗区，其冠幅待办关闭')
}

console.log('\n== 11. 重复提交原修剪批次后重开：事实幂等，历史全部留存 ==')
const beforeEventCount = svc.getEvents().length
check(
  '重复提交原批次（模拟手机端重发）',
  svc.submitPruningBatch({
    batchId: BATCH,
    shift: '午后班',
    plantIds: ['P1', 'P2', 'P5'],
    note: '重复提交原修剪批次',
  }),
)
// 用同一存储重建服务，等价于关掉应用后重新打开。
const reopened = new HandoverService(storage)
{
  const state = reopened.getState()
  assert.equal(reopened.getEvents().length, beforeEventCount + 1, '只多一条提交痕迹事件')
  assert.equal(Object.keys(state.batches).length, 1)
  assert.equal(state.plants.P2.receipts.length, 2, 'P2 两轮回执都在')
  assert.equal(state.plants.P4.receipts.length, 1, 'P4 一轮回执都在')
  const p2Round1 = state.plants.P2.receipts.find((r) => r.round === 1)
  const p2Round2 = state.plants.P2.receipts.find((r) => r.round === 2)
  assert.equal(p2Round1.status, 'superseded')
  assert.equal(p2Round1.readings[0].value, 120, '上午旧东西读数留存')
  assert.equal(p2Round1.readings[0].superseded, true)
  assert.equal(p2Round2.status, 'released')
  assert.deepEqual(p2Round2.readings.map((r) => r.axis).sort(), ['EW', 'NS'])
  assert.equal(state.plants.P3, undefined, '重开后 P3 依旧不在修剪台账')
  assert.equal(historicalReadings(state, 'P2')[0].value, 120)
  assert.deepEqual(validReadings(state, 'P2').map((r) => r.value).sort(), [110, 128])
  assert.equal(state.requests[REQUEST].plan.scheduled[0].plantId, 'P2')
  assert.equal(state.requests[NEXT_REQUEST].plan.scheduled[0].plantId, 'P4')
  console.log('  ✓ 重开后：P2 两轮各自有效读数与上午历史证据、P4 完整读数、两次排程均留存')
}

console.log('\n全部场景断言通过 ✅')
