<template>
  <section class="page handover-page" data-testid="handover-page">
    <header class="page-head">
      <div>
        <h2>修剪交班 · 成排修剪与冠幅补量</h2>
        <p class="page-desc">
          现场多选成排修剪，手机批量确认后逐株出具回执；复剪开新轮、旧读数留作历史证据；
          交班人只提交可执行补量申请，应用按轮次、时长与用途在量具预算内安排，未安排的工作凭分株回执续作。
        </p>
      </div>
      <div class="page-actions">
        <button class="btn" data-testid="seed-demo" type="button" @click="seedDemo">播种题目演示现场</button>
        <button class="btn ghost" data-testid="reset-handover" type="button" @click="resetAll">重置事件台账</button>
      </div>
    </header>

    <p v-if="lastMessage" class="message-banner" :class="lastOk ? 'ok' : 'fail'" data-testid="last-message">
      {{ lastMessage }}
    </p>

    <div class="stat-row">
      <article class="stat-card"><span class="stat-label">成排批次</span><strong class="stat-value">{{ batchCount }}</strong></article>
      <article class="stat-card"><span class="stat-label">逐株回执</span><strong class="stat-value">{{ receiptCount }}</strong></article>
      <article class="stat-card"><span class="stat-label">冠幅待办（缺口）</span><strong class="stat-value">{{ todos.length }}</strong></article>
      <article class="stat-card"><span class="stat-label">补量申请</span><strong class="stat-value">{{ requestCount }}</strong></article>
    </div>

    <div class="console-grid">
      <!-- 左列：修剪批次与补量申请 -->
      <div class="console-col">
        <section class="console-card" data-testid="batch-panel">
          <h3>① 现场多选 · 成排修剪批次</h3>
          <div class="form-grid">
            <label><span>批次号</span>
              <input v-model="batchForm.batchId" data-testid="batch-id" placeholder="PRUN-ROW-20261202" />
            </label>
            <label><span>班次</span>
              <select v-model="batchForm.shift" data-testid="batch-shift">
                <option v-for="shift in SHIFTS" :key="shift" :value="shift">{{ shift }}</option>
              </select>
            </label>
            <label class="wide"><span>修剪类型</span>
              <input v-model="batchForm.pruneType" data-testid="batch-prune-type" placeholder="常规修剪 / 复剪" />
            </label>
          </div>
          <div class="plant-picker" data-testid="batch-plant-picker">
            <span class="picker-title">现场多选（P3 未修不勾选）：</span>
            <label v-for="plant in PLANT_CATALOG" :key="plant.plantId" class="plant-chip">
              <input type="checkbox" :value="plant.plantId" v-model="batchForm.selected"
                :data-testid="`batch-select-${plant.plantId}`" />
              {{ plant.plantId }}
            </label>
          </div>
          <div class="page-actions">
            <button class="btn primary" data-testid="submit-batch" type="button" @click="submitBatch">提交修剪批次</button>
            <button class="btn" data-testid="confirm-batch" type="button" @click="confirmBatch">手机批量确认（出逐株回执）</button>
          </div>
          <table v-if="batches.length" class="data-table compact">
            <thead><tr><th>批次号</th><th>班次</th><th>植株</th><th>确认</th><th>提交次数</th></tr></thead>
            <tbody>
              <tr v-for="batch in batches" :key="batch.batchId" :data-testid="`batch-row-${batch.batchId}`">
                <td>{{ batch.batchId }}</td>
                <td>{{ batch.shift }}</td>
                <td>{{ batch.plantIds.join('、') }}</td>
                <td>{{ batch.confirmed ? '已确认' : '待确认' }}</td>
                <td>{{ batch.submissions.length }}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section class="console-card" data-testid="makeup-panel">
          <h3>③ 冠幅测量 · 补量申请与量具排程</h3>
          <p class="hint">交班人不替测量员指定植株：许可名单只从冠幅待办里开放，未修剪的 P3 由规则强制排除。</p>
          <div class="form-grid">
            <label><span>申请号</span>
              <input v-model="makeupForm.requestId" data-testid="request-id" placeholder="MAKEUP-20261202-PM" />
            </label>
            <label><span>班次</span>
              <select v-model="makeupForm.shift" data-testid="request-shift">
                <option v-for="shift in SHIFTS" :key="shift" :value="shift">{{ shift }}</option>
              </select>
            </label>
            <label><span>预算（分钟）</span>
              <input v-model.number="makeupForm.budgetMinutes" type="number" min="1" data-testid="request-budget" />
            </label>
            <label><span>量具数量</span>
              <input v-model.number="makeupForm.toolCount" type="number" min="1" data-testid="request-tools" />
            </label>
          </div>
          <div class="plant-picker" data-testid="request-plant-picker">
            <span class="picker-title">许可进入（来自冠幅待办）：</span>
            <label v-for="todo in todos" :key="todo.plantId" class="plant-chip">
              <input type="checkbox" :value="todo.plantId" v-model="makeupForm.eligible"
                :data-testid="`request-select-${todo.plantId}`" />
              {{ todo.plantId }}（缺{{ axisList(todo.missingAxes) }}，{{ todo.durationMinutes }}分钟）
            </label>
            <span v-if="!todos.length" class="hint">暂无缺口待办</span>
          </div>
          <div class="page-actions">
            <button class="btn primary" data-testid="submit-request" type="button" @click="submitRequest">提交补量申请</button>
          </div>

          <div v-for="request in requests" :key="request.requestId" class="request-box"
            :data-testid="`request-box-${request.requestId}`">
            <div class="request-head">
              <strong>{{ request.requestId }}</strong>
              <span class="status-tag" :data-status="request.status">{{ REQUEST_STATUS_LABEL[request.status] }}</span>
              <span class="hint">{{ request.toolCount }} 把量具 · 预算 {{ request.budgetMinutes }} 分钟 · 实排 {{ request.plan.usedMinutes }} 分钟</span>
              <button v-if="request.status === 'submitted'" class="btn" type="button"
                :data-testid="`open-work-${request.requestId}`" @click="openWork(request.requestId)">测量员领取工作</button>
            </div>
            <div class="verdict-grid">
              <div class="verdict" :class="request.plan.protectsEarliestAcceptance ? 'yes' : 'no'"
                data-testid="verdict-acceptance">
                最早验收：{{ request.plan.protectsEarliestAcceptance ? '可保住' : '保不住' }}
              </div>
              <div class="verdict" :class="request.plan.finishesNearbyShortJob ? 'yes' : 'no'"
                data-testid="verdict-short-job">
                近处短活：{{ request.plan.finishesNearbyShortJob ? '本班可办结' : '本班先不办结' }}
              </div>
              <div class="verdict" :class="request.plan.withinBudget ? 'yes' : 'no'">
                预算：{{ request.plan.withinBudget ? '未超' : '超支' }}（余 {{ request.plan.remainingMinutes }} 分钟）
              </div>
            </div>
            <table class="data-table compact">
              <thead><tr><th>安排</th><th>株号</th><th>轮次</th><th>补量方向</th><th>时长</th><th>用途</th><th>操作</th></tr></thead>
              <tbody>
                <tr v-for="candidate in request.plan.scheduled" :key="`s-${candidate.plantId}`"
                  :data-testid="`scheduled-${request.requestId}-${candidate.plantId}`" class="row-scheduled">
                  <td>实际去做</td>
                  <td>{{ candidate.plantId }}</td>
                  <td>第{{ candidate.round }}轮</td>
                  <td>{{ axisList(candidate.missingAxes) }}</td>
                  <td>{{ candidate.durationMinutes }} 分钟</td>
                  <td>{{ PURPOSE_LABEL[candidate.purpose] }}{{ candidate.locationNote ? `（${candidate.locationNote}）` : '' }}</td>
                  <td>
                    <button class="link" type="button"
                      :data-testid="`complete-${request.requestId}-${candidate.plantId}`"
                      @click="completeMeasurement(request.requestId, candidate.plantId)">
                      实测结束回写
                    </button>
                  </td>
                </tr>
                <tr v-for="candidate in request.plan.deferred" :key="`d-${candidate.plantId}`"
                  :data-testid="`deferred-${request.requestId}-${candidate.plantId}`" class="row-deferred">
                  <td>顺延续作</td>
                  <td>{{ candidate.plantId }}</td>
                  <td>第{{ candidate.round }}轮</td>
                  <td>{{ axisList(candidate.missingAxes) }}</td>
                  <td>{{ candidate.durationMinutes }} 分钟</td>
                  <td>{{ PURPOSE_LABEL[candidate.purpose] }}（{{ candidate.locationNote }}）</td>
                  <td class="hint">分株回执保持开口，下一轮办理</td>
                </tr>
              </tbody>
            </table>
            <details class="alternatives">
              <summary>同一量具的备选安排与冲突说明</summary>
              <table class="data-table compact">
                <thead><tr><th>备选</th><th>植株</th><th>合计时长</th><th>可行</th><th>保最早验收</th><th>结近处短活</th><th>说明</th></tr></thead>
                <tbody>
                  <tr v-for="alt in request.plan.alternatives" :key="alt.name">
                    <td>{{ alt.name }}</td>
                    <td>{{ alt.plantIds.join('、') || '—' }}</td>
                    <td>{{ alt.totalMinutes }} 分钟</td>
                    <td>{{ alt.feasible ? '可行' : '不可行' }}</td>
                    <td>{{ alt.protectsEarliestAcceptance ? '是' : '否' }}</td>
                    <td>{{ alt.finishesNearbyShortJob ? '是' : '否' }}</td>
                    <td class="hint">{{ alt.reason }}</td>
                  </tr>
                </tbody>
              </table>
            </details>
          </div>
        </section>
      </div>

      <!-- 右列：逐株回执与读数操作 -->
      <div class="console-col">
        <section class="console-card" data-testid="receipt-panel">
          <h3>② 逐株修剪回执 · 轮次与读数证据</h3>
          <table class="data-table compact">
            <thead>
              <tr><th>株号</th><th>轮次</th><th>班次</th><th>回执状态</th><th>本轮有效读数</th><th>历史证据</th><th>办结</th></tr>
            </thead>
            <tbody>
              <template v-for="plant in plantRows" :key="plant.plantId">
                <tr v-for="receipt in plant.receipts" :key="receipt.receiptId"
                  :data-testid="`receipt-${receipt.plantId}-r${receipt.round}`"
                  :data-status="receipt.status">
                  <td>{{ receipt.plantId }}</td>
                  <td>第{{ receipt.round }}轮{{ receipt.round === plant.currentRound ? '（当前）' : '' }}</td>
                  <td>{{ receipt.shift }}</td>
                  <td>
                    <span class="status-tag" :data-status="receipt.status">{{ RECEIPT_STATUS_LABEL[receipt.status] }}</span>
                  </td>
                  <td>{{ formatReadings(receipt.readings.filter((r) => !r.superseded)) || '—' }}</td>
                  <td>{{ formatReadings(receipt.readings.filter((r) => r.superseded)) || '—' }}</td>
                  <td>{{ releaseText(receipt) }}</td>
                </tr>
              </template>
              <tr v-if="!plantRows.length">
                <td colspan="7" class="empty-state">尚无修剪回执，先在左侧提交并确认成排批次</td>
              </tr>
            </tbody>
          </table>
          <p class="hint" v-if="!isP3InLedger">P3 本轮未修剪，不在修剪台账与冠幅待办中，任何申请都无法把它混入。</p>
        </section>

        <section class="console-card" data-testid="reading-panel">
          <h3>④ 复剪 / 冠幅读数 / 现场办结</h3>
          <div class="form-grid">
            <label><span>株号</span>
              <select v-model="actionForm.plantId" data-testid="action-plant">
                <option v-for="plant in PLANT_CATALOG" :key="plant.plantId" :value="plant.plantId">{{ plant.plantId }}</option>
              </select>
            </label>
            <label><span>班次</span>
              <select v-model="actionForm.shift" data-testid="action-shift">
                <option v-for="shift in SHIFTS" :key="shift" :value="shift">{{ shift }}</option>
              </select>
            </label>
            <label><span>方向</span>
              <select v-model="actionForm.axis" data-testid="action-axis">
                <option value="EW">东西</option>
                <option value="NS">南北</option>
              </select>
            </label>
            <label><span>读数（厘米）</span>
              <input v-model.number="actionForm.value" type="number" min="1" data-testid="action-value" />
            </label>
            <label><span>修剪类型（复剪用）</span>
              <input v-model="actionForm.pruneType" data-testid="action-prune-type" placeholder="复剪" />
            </label>
          </div>
          <div class="page-actions wrap">
            <button class="btn" data-testid="action-reprune" type="button" @click="reprune">午后复剪（开新一轮）</button>
            <button class="btn primary" data-testid="action-reading" type="button" @click="recordReading">登记冠幅读数</button>
            <button class="btn" data-testid="action-release" type="button" @click="releasePlant">验收 / 移出办结</button>
          </div>
          <p class="hint">
            复剪后旧轮次读数自动标记为历史证据且原样保留；同一轮同一方向重复上报会被拒绝，不覆盖现场事实。
            验收株只能按验收办结，出口株只能按移出办结。
          </p>
        </section>

        <section class="console-card" data-testid="catalog-panel">
          <h3>现场苗木目录（静态事实）</h3>
          <table class="data-table compact">
            <thead><tr><th>株号</th><th>成排顺序</th><th>用途</th><th>验收日程</th><th>单向工时</th><th>位置说明</th></tr></thead>
            <tbody>
              <tr v-for="plant in PLANT_CATALOG" :key="plant.plantId" :data-testid="`catalog-${plant.plantId}`">
                <td>{{ plant.plantId }}</td>
                <td>{{ plant.rowOrder }}</td>
                <td>{{ PURPOSE_LABEL[plant.purpose] }}</td>
                <td>{{ plant.acceptanceRank ? `第 ${plant.acceptanceRank} 早` : '—' }}</td>
                <td>{{ plant.minutesPerAxis }} 分钟/向</td>
                <td>{{ plant.locationNote }}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section class="console-card" data-testid="event-panel">
          <h3>事件台账（重开应用后据此完整重建）</h3>
          <ol class="event-list">
            <li v-for="event in events" :key="event.eventId" :data-testid="`event-${event.eventId}`">
              <code>{{ event.type }}</code>
              <span class="hint">{{ event.at.slice(11, 19) }} · {{ event.batchId }} · {{ summarizeEvent(event) }}</span>
            </li>
          </ol>
        </section>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'

import {
  AXIS_LABEL,
  HandoverService,
  PLANT_CATALOG,
  PURPOSE_LABEL,
  RECEIPT_STATUS_LABEL,
  REQUEST_STATUS_LABEL,
  canopyTodos,
} from '@/domain/handover'
import type { Axis, HandoverEvent, PlantPurpose, Reading, Receipt } from '@/domain/handover'

const SHIFTS = ['上午班', '午后班', '次日上午班']
const DEFAULT_BATCH = 'PRUN-ROW-20261202'
const DEFAULT_REQUEST = 'MAKEUP-20261202-PM'

const service = new HandoverService()
const tick = ref(0)
const lastMessage = ref('')
const lastOk = ref(true)

const batchForm = reactive({
  batchId: DEFAULT_BATCH,
  shift: '上午班',
  selected: ['P1', 'P2', 'P5'] as string[],
  pruneType: '常规修剪',
})
const makeupForm = reactive({
  requestId: DEFAULT_REQUEST,
  shift: '午后班',
  budgetMinutes: 12,
  toolCount: 1,
  eligible: [] as string[],
})
const actionForm = reactive({
  plantId: 'P2',
  shift: '午后班',
  axis: 'NS' as Axis,
  value: 110,
  pruneType: '复剪',
})

const state = computed(() => {
  void tick.value
  return service.getState()
})
const events = computed(() => {
  void tick.value
  return service.getEvents()
})

const batches = computed(() => Object.values(state.value.batches))
const requests = computed(() => Object.values(state.value.requests))
const plantRows = computed(() =>
  Object.values(state.value.plants).sort((a, b) => a.plantId.localeCompare(b.plantId)),
)
const todos = computed(() => {
  void tick.value
  return canopyTodos(service.getState())
})
const batchCount = computed(() => batches.value.length)
const receiptCount = computed(() => plantRows.value.reduce((sum, plant) => sum + plant.receipts.length, 0))
const requestCount = computed(() => requests.value.length)
const isP3InLedger = computed(() => Boolean(state.value.plants.P3))

function bump(result: { ok: boolean; message: string }) {
  lastOk.value = result.ok
  lastMessage.value = result.message
  tick.value += 1
}

function axisList(axes: Axis[]): string {
  return axes.map((axis) => AXIS_LABEL[axis]).join('+')
}

function formatReadings(readings: Reading[]): string {
  return readings
    .map((reading) => `${AXIS_LABEL[reading.axis]} ${reading.value}（R${reading.round}·${reading.shift}）`)
    .join('；')
}

function releaseText(receipt: Receipt): string {
  if (receipt.status === 'released') {
    return `${PURPOSE_LABEL[receipt.releasePurpose as PlantPurpose]} · ${receipt.releasedShift}`
  }
  if (receipt.status === 'measured') {
    return `测量完成 · ${receipt.completedShift}`
  }
  return '—'
}

function summarizeEvent(event: HandoverEvent): string {
  switch (event.type) {
    case 'PruningBatchSubmitted':
      return `${event.shift} 多选 ${event.plantIds.join('、')}`
    case 'BatchConfirmed':
      return `${event.shift} 确认 ${event.plantIds.join('、')}`
    case 'PlantRepruned':
      return `${event.shift} ${event.plantId} 进入第 ${event.newRound} 轮`
    case 'CanopyReadingRecorded':
      return `${event.shift} ${event.plantId} R${event.round} ${AXIS_LABEL[event.axis]}=${event.value}`
    case 'MakeupRequested':
      return `${event.shift} 预算${event.budgetMinutes}分钟`
    case 'MeasurementWorkOpened':
      return `${event.shift} 领取 ${event.requestId}`
    case 'MeasurementCompleted':
      return `${event.shift} ${event.plantId} R${event.round} 回写办结`
    case 'PlantReleased':
      return `${event.shift} ${event.plantId} ${PURPOSE_LABEL[event.purpose]}`
    default:
      return ''
  }
}

function submitBatch() {
  const pruneTypes = Object.fromEntries(batchForm.selected.map((plantId) => [plantId, batchForm.pruneType]))
  bump(
    service.submitPruningBatch({
      batchId: batchForm.batchId,
      shift: batchForm.shift,
      plantIds: batchForm.selected,
      pruneTypes,
      note: '控制台现场多选提交',
    }),
  )
}

function confirmBatch() {
  bump(service.confirmBatch(batchForm.batchId, batchForm.shift))
}

function reprune() {
  bump(
    service.reprune({
      batchId: batchForm.batchId || DEFAULT_BATCH,
      shift: actionForm.shift,
      plantId: actionForm.plantId,
      pruneType: actionForm.pruneType || '复剪',
      note: '控制台复剪',
    }),
  )
}

function recordReading() {
  bump(
    service.recordReading({
      batchId: batchForm.batchId || DEFAULT_BATCH,
      shift: actionForm.shift,
      plantId: actionForm.plantId,
      axis: actionForm.axis,
      value: actionForm.value,
      note: '控制台读数登记',
    }),
  )
}

function submitRequest() {
  const eligible = makeupForm.eligible.length ? makeupForm.eligible : todos.value.map((todo) => todo.plantId)
  const result = service.submitMakeupRequest({
    requestId: makeupForm.requestId,
    batchId: batchForm.batchId || DEFAULT_BATCH,
    shift: makeupForm.shift,
    budgetMinutes: makeupForm.budgetMinutes,
    toolCount: makeupForm.toolCount,
    eligiblePlantIds: eligible,
  })
  bump(result)
}

function openWork(requestId: string) {
  const request = state.value.requests[requestId]
  bump(service.openMeasurementWork(requestId, request?.shift ?? makeupForm.shift))
}

function completeMeasurement(requestId: string, plantId: string) {
  const request = state.value.requests[requestId]
  bump(service.completeMeasurement(requestId, request?.shift ?? makeupForm.shift, plantId))
}

function releasePlant() {
  const catalog = PLANT_CATALOG.find((plant) => plant.plantId === actionForm.plantId)
  if (!catalog) return
  bump(
    service.releasePlant({
      shift: actionForm.shift,
      plantId: actionForm.plantId,
      purpose: catalog.purpose,
    }),
  )
}

function resetAll() {
  service.reset()
  tick.value += 1
  lastMessage.value = '事件台账已清空，可重新播种演示现场'
  lastOk.value = true
}

/** 题目演示现场：上午成排修剪与 P2 一向读数 → 午后 P2 复剪、P4 补登 → 提交 12 分钟补量申请。 */
function seedDemo() {
  service.reset()
  const run = (result: { ok: boolean; message: string }) => {
    if (!result.ok) throw new Error(result.message)
  }
  run(
    service.submitPruningBatch({
      batchId: DEFAULT_BATCH,
      shift: '上午班',
      plantIds: ['P1', 'P2', 'P5'],
      pruneTypes: { P1: '常规修剪', P2: '常规修剪', P5: '常规修剪' },
      note: 'P1–P5 成排处理，P3 未修',
    }),
  )
  run(service.confirmBatch(DEFAULT_BATCH, '上午班'))
  run(service.recordReading({ batchId: DEFAULT_BATCH, shift: '上午班', plantId: 'P2', axis: 'EW', value: 120, note: '上午东西实测，午后复剪后只作证据' }))
  run(service.reprune({ batchId: DEFAULT_BATCH, shift: '午后班', plantId: 'P2', pruneType: '复剪', note: '午后复剪' }))
  run(
    service.submitPruningBatch({
      batchId: DEFAULT_BATCH,
      shift: '午后班',
      plantIds: ['P4'],
      pruneTypes: { P4: '常规修剪' },
      note: 'P4 午后只修一次',
    }),
  )
  run(service.confirmBatch(DEFAULT_BATCH, '午后班'))
  run(service.recordReading({ batchId: DEFAULT_BATCH, shift: '午后班', plantId: 'P4', axis: 'EW', value: 95, note: 'P4 本轮有效东西读数' }))
  const request = service.submitMakeupRequest({
    requestId: DEFAULT_REQUEST,
    batchId: DEFAULT_BATCH,
    shift: '午后班',
    budgetMinutes: 12,
    toolCount: 1,
    eligiblePlantIds: ['P2', 'P4'],
  })
  run(request)
  makeupForm.requestId = DEFAULT_REQUEST
  makeupForm.eligible = ['P2', 'P4']
  tick.value += 1
  lastOk.value = true
  lastMessage.value = '演示现场已播种：可直接「测量员领取工作」，再到右侧给 P2 补东西 128、南北 110 后回写办结与验收'
}
</script>

<style scoped>
.handover-page .console-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
  gap: 16px;
}
.console-col {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.console-card {
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px;
}
.console-card h3 {
  margin: 0 0 12px;
  font-size: 15px;
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 12px;
}
.form-grid label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--muted);
}
.form-grid label.wide {
  grid-column: 1 / -1;
}
.form-grid input,
.form-grid select {
  padding: 8px;
  border: 1px solid #9eafa4;
  border-radius: 6px;
  font: inherit;
}
.plant-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 14px;
  align-items: center;
  padding: 10px;
  background: #f4f7f3;
  border-radius: 8px;
  margin-bottom: 12px;
}
.picker-title {
  font-size: 12px;
  color: var(--muted);
  width: 100%;
}
.plant-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
}
.data-table.compact th,
.data-table.compact td {
  padding: 7px 8px;
  font-size: 12px;
  min-width: 0;
}
.page-actions.wrap {
  flex-wrap: wrap;
}
.hint {
  font-size: 12px;
  color: var(--muted);
  margin: 6px 0;
}
.message-banner {
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 13px;
  margin: 0 0 14px;
}
.message-banner.ok {
  background: #e7f4ea;
  border: 1px solid #9ccfaa;
  color: #216c3b;
}
.message-banner.fail {
  background: #fdecea;
  border: 1px solid #f1a9a2;
  color: #9b2218;
}
.status-tag {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  background: #eef2f7;
  color: #334155;
  white-space: nowrap;
}
.status-tag[data-status='open'],
.status-tag[data-status='submitted'] {
  background: #fef3c7;
  color: #92600a;
}
.status-tag[data-status='measured'],
.status-tag[data-status='opened'] {
  background: #dbeafe;
  color: #1d4ed8;
}
.status-tag[data-status='released'],
.status-tag[data-status='completed'] {
  background: #dcfce7;
  color: #15803d;
}
.status-tag[data-status='superseded'] {
  background: #ede9fe;
  color: #6d28d9;
}
.request-box {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 12px;
  margin-top: 12px;
}
.request-head {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  margin-bottom: 10px;
}
.verdict-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  margin-bottom: 10px;
}
.verdict {
  border-radius: 8px;
  padding: 8px 10px;
  font-size: 12px;
  text-align: center;
}
.verdict.yes {
  background: #dcfce7;
  color: #15803d;
}
.verdict.no {
  background: #fef3c7;
  color: #92600a;
}
.row-scheduled {
  background: #f0f9f2;
}
.row-deferred {
  background: #f8fafc;
}
.alternatives summary {
  cursor: pointer;
  font-size: 12px;
  color: var(--brand);
  margin: 8px 0;
}
.event-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  max-height: 260px;
  overflow-y: auto;
}
.event-list code {
  margin-right: 8px;
  color: #7c2d12;
}
@media (max-width: 1080px) {
  .handover-page .console-grid {
    grid-template-columns: 1fr;
  }
  .verdict-grid {
    grid-template-columns: 1fr;
  }
  .form-grid {
    grid-template-columns: 1fr;
  }
}
</style>
