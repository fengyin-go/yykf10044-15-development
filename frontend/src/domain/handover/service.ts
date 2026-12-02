import { catalogEntry } from './catalog'
import { planMeasurement } from './planner'
import { currentReceipt, canopyTodos, missingAxes, toCandidate } from './query'
import {
  EventStorage,
  MemoryStorage,
  initialState,
  replay,
} from './store'
import type {
  Axis,
  HandoverEvent,
  HandoverState,
  PlantPurpose,
  PlannerPlan,
} from './types'

const BROWSER_STORAGE_KEY = 'nursery-marker:handover-events'

export class BrowserEventStorage implements EventStorage {
  load(): HandoverEvent[] {
    if (typeof window === 'undefined' || !window.localStorage) return []
    const raw = window.localStorage.getItem(BROWSER_STORAGE_KEY)
    if (!raw) return []
    try {
      return JSON.parse(raw) as HandoverEvent[]
    } catch {
      return []
    }
  }

  save(events: HandoverEvent[]): void {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(BROWSER_STORAGE_KEY, JSON.stringify(events))
    }
  }
}

export type ServiceResult = { ok: boolean; message: string }

function clock(): string {
  return new Date().toISOString()
}

let eventSeq = 0

function nextEventId(): string {
  eventSeq += 1
  return `evt-${Date.now().toString(36)}-${eventSeq}`
}

export class HandoverService {
  private events: HandoverEvent[]
  private state: HandoverState
  private readonly storage: EventStorage

  constructor(storage?: EventStorage) {
    this.storage = storage ?? new BrowserEventStorage()
    this.events = this.storage.load()
    this.state = replay(this.events)
  }

  getState(): HandoverState {
    return this.state
  }

  getEvents(): HandoverEvent[] {
    return this.events.map((event) => ({ ...event }))
  }

  reset(): void {
    this.events = []
    this.state = initialState()
    this.storage.save([])
  }

  private append(event: HandoverEvent): void {
    this.events.push(event)
    this.storage.save(this.events)
    // 全量重放，保证状态与落盘事件严格一致（应用重开走同一条路径）。
    this.state = replay(this.events)
  }

  /**
   * 现场多选成排提交修剪批次。
   * 同一批次号重复提交是幂等的：只追加提交痕迹，不产生重复修剪/回执事实。
   */
  submitPruningBatch(input: {
    batchId: string
    shift: string
    plantIds: string[]
    pruneTypes?: Record<string, string>
    note?: string
  }): ServiceResult {
    const plantIds = [...new Set(input.plantIds)]
    if (plantIds.length === 0) {
      return { ok: false, message: '现场多选至少要选择一株苗木' }
    }
    for (const plantId of plantIds) {
      catalogEntry(plantId)
    }
    const existing = this.state.batches[input.batchId]
    if (existing) {
      this.append({
        eventId: nextEventId(),
        type: 'PruningBatchSubmitted',
        batchId: input.batchId,
        at: clock(),
        shift: input.shift,
        plantIds,
        pruneTypes: input.pruneTypes ?? {},
        note: input.note ?? '重复提交（幂等）',
      })
      return {
        ok: true,
        message: `批次 ${input.batchId} 已存在，重复提交未产生新事实，原有 ${existing.plantIds.length} 株记录保持不变`,
      }
    }
    this.append({
      eventId: nextEventId(),
      type: 'PruningBatchSubmitted',
      batchId: input.batchId,
      at: clock(),
      shift: input.shift,
      plantIds,
      pruneTypes: input.pruneTypes ?? {},
      note: input.note ?? '',
    })
    return { ok: true, message: `修剪批次 ${input.batchId} 已登记，含 ${plantIds.length} 株：${plantIds.join('、')}` }
  }

  /** 手机批量确认：批次内每株各生成一张逐株回执，并同步冠幅测量待办。 */
  confirmBatch(batchId: string, shift: string): ServiceResult {
    const batch = this.state.batches[batchId]
    if (!batch) {
      return { ok: false, message: `批次 ${batchId} 不存在，无法批量确认` }
    }
    this.append({
      eventId: nextEventId(),
      type: 'BatchConfirmed',
      batchId,
      at: clock(),
      shift,
      plantIds: [...batch.plantIds],
    })
    // reducer 幂等：已出票的植株不重复出票，只给批次内新补登的植株补齐回执。
    const waiting = batch.plantIds.filter((plantId) => {
      const plant = this.state.plants[plantId]
      return plant && !plant.receipts.some((receipt) => receipt.round === plant.currentRound)
    })
    if (batch.confirmed && waiting.length === 0) {
      return { ok: true, message: `批次 ${batchId} 已确认过，重复确认不重复生成回执` }
    }
    return {
      ok: true,
      message:
        waiting.length > 0
          ? `批次 ${batchId} 补确认完成，新出具回执：${waiting.join('、')}，其余植株回执保持不变`
          : `批次 ${batchId} 已批量确认，已为 ${batch.plantIds.length} 株各出具一张逐株回执`,
    }
  }

  /** 午后复剪：开新一轮，旧轮次回执与读数降级为历史证据并保留。 */
  reprune(input: {
    batchId: string
    shift: string
    plantId: string
    pruneType: string
    note?: string
  }): ServiceResult {
    catalogEntry(input.plantId)
    const plant = this.state.plants[input.plantId]
    if (!plant || !plant.pruned) {
      return { ok: false, message: `${input.plantId} 还没有已确认的修剪，不能复剪` }
    }
    const newRound = plant.currentRound + 1
    if (plant.receipts.some((receipt) => receipt.round === newRound)) {
      return { ok: true, message: `${input.plantId} 第 ${newRound} 轮复剪已存在，未重复开轮` }
    }
    this.append({
      eventId: nextEventId(),
      type: 'PlantRepruned',
      batchId: input.batchId,
      at: clock(),
      shift: input.shift,
      plantId: input.plantId,
      newRound,
      pruneType: input.pruneType,
      note: input.note ?? '',
    })
    return {
      ok: true,
      message: `${input.plantId} 已进入第 ${newRound} 轮复剪，旧轮次读数保留为历史证据，冠幅待办改挂新一轮`,
    }
  }

  /** 登记冠幅读数，读数绑定提交时该株的当前轮次。 */
  recordReading(input: {
    batchId: string
    shift: string
    plantId: string
    axis: Axis
    value: number
    note?: string
  }): ServiceResult {
    catalogEntry(input.plantId)
    const plant = this.state.plants[input.plantId]
    if (!plant || !plant.pruned) {
      return { ok: false, message: `${input.plantId} 未修剪，没有可挂接读数的修剪轮次（P3 不能混入）` }
    }
    if (!Number.isFinite(input.value) || input.value <= 0) {
      return { ok: false, message: '冠幅读数必须是大于 0 的数字' }
    }
    const receipt = currentReceipt(this.state, input.plantId)
    if (!receipt) {
      return { ok: false, message: `${input.plantId} 当前轮次缺少逐株回执` }
    }
    if (receipt.readings.some((reading) => reading.axis === input.axis)) {
      return {
        ok: false,
        message: `${input.plantId} 第 ${receipt.round} 轮的${input.axis === 'EW' ? '东西' : '南北'}读数已存在，重复上报不覆盖现场事实`,
      }
    }
    this.append({
      eventId: nextEventId(),
      type: 'CanopyReadingRecorded',
      batchId: input.batchId,
      at: clock(),
      shift: input.shift,
      plantId: input.plantId,
      round: receipt.round,
      axis: input.axis,
      value: input.value,
      note: input.note ?? '',
    })
    return {
      ok: true,
      message: `${input.plantId} 第 ${receipt.round} 轮${input.axis === 'EW' ? '东西' : '南北'}读数 ${input.value} 已登记`,
    }
  }

  /**
   * 交班人从冠幅测量提交本班可执行的补量申请。
   * 交班人不指定植株：允许进入名单由冠幅待办推导（未修剪的 P3 天然不在其中），
   * 排程由应用按轮次、时长、用途在量具预算内决定。
   * eligiblePlantIds 是现场口径的「许可进入」范围（如本班只开放 P2/P4 两把活），
   * 只做过滤，不替测量员指定具体安排；不传则覆盖全部冠幅待办。
   */
  submitMakeupRequest(input: {
    requestId: string
    batchId: string
    shift: string
    budgetMinutes: number
    toolCount?: number
    eligiblePlantIds?: string[]
  }): { ok: boolean; message: string; plan?: PlannerPlan } {
    if (this.state.requests[input.requestId]) {
      const existed = this.state.requests[input.requestId]
      return {
        ok: true,
        message: `补量申请 ${input.requestId} 已提交，重复提交不改变安排`,
        plan: existed.plan,
      }
    }
    let todos = canopyTodos(this.state)
    if (input.eligiblePlantIds) {
      const allowed = new Set(input.eligiblePlantIds)
      todos = todos.filter((todo) => allowed.has(todo.plantId))
    }
    if (todos.length === 0) {
      return { ok: false, message: '当前没有缺口冠幅待办，无需提交补量申请' }
    }
    const plan = planMeasurement(todos, input.budgetMinutes, input.toolCount ?? 1)
    this.append({
      eventId: nextEventId(),
      type: 'MakeupRequested',
      batchId: input.batchId,
      at: clock(),
      requestId: input.requestId,
      shift: input.shift,
      budgetMinutes: input.budgetMinutes,
      toolCount: input.toolCount ?? 1,
      plan,
    })
    return {
      ok: true,
      message: `补量申请 ${input.requestId} 已提交：允许进入 ${plan.candidates
        .map((item) => item.plantId)
        .join('、')}；${plan.decisionNote}`,
      plan,
    }
  }

  /** 测量员实领测量工作。 */
  openMeasurementWork(requestId: string, shift: string): ServiceResult {
    const request = this.state.requests[requestId]
    if (!request) {
      return { ok: false, message: `补量申请 ${requestId} 不存在` }
    }
    if (request.status !== 'submitted') {
      return { ok: true, message: `测量工作已处于「${request.status}」，无需重复领取` }
    }
    this.append({
      eventId: nextEventId(),
      type: 'MeasurementWorkOpened',
      batchId: request.batchId,
      at: clock(),
      requestId,
      shift,
    })
    return {
      ok: true,
      message: `测量员已领取 ${requestId}，实领植株：${request.plan.scheduled
        .map((item) => item.plantId)
        .join('、') || '无'}`,
    }
  }

  /** 本班实测结束：回写所用轮次与班次，关闭对应分株回执。 */
  completeMeasurement(requestId: string, shift: string, plantId: string): ServiceResult {
    const request = this.state.requests[requestId]
    if (!request) {
      return { ok: false, message: `补量申请 ${requestId} 不存在` }
    }
    const plant = this.state.plants[plantId]
    if (!plant) {
      return { ok: false, message: `${plantId} 不在现场台账中` }
    }
    const scheduled = request.plan.scheduled.find((item) => item.plantId === plantId)
    if (!scheduled) {
      return {
        ok: false,
        message: `${plantId} 不在本班实领安排内，未安排的工作要凭分株回执续作，不能在本申请里办结`,
      }
    }
    const receipt = currentReceipt(this.state, plantId)
    if (!receipt || receipt.round !== scheduled.round) {
      return { ok: false, message: `${plantId} 当前轮次与排程轮次不一致，拒绝办结` }
    }
    const missing = missingAxes(this.state, plantId)
    if (missing.length > 0) {
      return {
        ok: false,
        message: `${plantId} 第 ${receipt.round} 轮仍缺 ${missing
          .map((axis) => (axis === 'EW' ? '东西' : '南北'))
          .join('、')} 读数，不能标记测量完成`,
      }
    }
    this.append({
      eventId: nextEventId(),
      type: 'MeasurementCompleted',
      batchId: request.batchId,
      at: clock(),
      requestId,
      shift,
      plantId,
      round: receipt.round,
    })
    return {
      ok: true,
      message: `${plantId} 第 ${receipt.round} 轮测量已办结并回写班次「${shift}」，分株回执转为测量完成`,
    }
  }

  /** 测量完成后的现场办结：验收或移出留苗区。 */
  releasePlant(input: { shift: string; plantId: string; purpose: PlantPurpose }): ServiceResult {
    catalogEntry(input.plantId)
    const receipt = currentReceipt(this.state, input.plantId)
    if (!receipt) {
      return { ok: false, message: `${input.plantId} 没有当前轮次回执` }
    }
    if (receipt.status !== 'measured') {
      return {
        ok: false,
        message: `${input.plantId} 当前回执状态为「${receipt.status}」，读数未齐或测量未办结，不能${
          input.purpose === 'acceptance' ? '验收' : '移出留苗区'
        }`,
      }
    }
    const catalog = catalogEntry(input.plantId)
    if (catalog.purpose !== input.purpose) {
      return {
        ok: false,
        message: `${input.plantId} 的现场用途是「${
          catalog.purpose === 'acceptance' ? '验收' : '移出留苗区'
        }」，不能按其他用途办结`,
      }
    }
    this.append({
      eventId: nextEventId(),
      type: 'PlantReleased',
      batchId: receipt.batchId,
      at: clock(),
      shift: input.shift,
      plantId: input.plantId,
      round: receipt.round,
      purpose: input.purpose,
    })
    return {
      ok: true,
      message: `${input.plantId} 第 ${receipt.round} 轮已${
        input.purpose === 'acceptance' ? '通过验收' : '从现场留苗区移走'
      }`,
    }
  }

  /** 重新推导某株的补量候选（控制台展示用，不产生事件）。 */
  candidateFor(plantId: string) {
    const catalog = catalogEntry(plantId)
    const plant = this.state.plants[plantId]
    if (!plant || !plant.pruned) return undefined
    const receipt = currentReceipt(this.state, plantId)
    if (!receipt || receipt.status !== 'open') return undefined
    const missing = missingAxes(this.state, plantId)
    if (missing.length === 0) return undefined
    return toCandidate(catalog, plant.currentRound, missing, receipt.receiptId)
  }
}

export { MemoryStorage }
