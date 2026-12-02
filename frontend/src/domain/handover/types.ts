/**
 * 修剪交班领域：事件溯源类型定义。
 *
 * 所有业务事实都以不可变事件落盘，状态由事件回放得到。这样可以：
 * - 同一批次重复提交时幂等，不会产生重复事实；
 * - P2 复剪后旧轮次读数仍作为上午证据保留，而不是被覆盖；
 * - 应用重开后，逐株回执、有效读数与历史证据都能完整重建。
 */

/** 冠幅两个测量方向。 */
export type Axis = 'EW' | 'NS'

export const AXIS_LABEL: Record<Axis, string> = {
  EW: '东西',
  NS: '南北',
}

/** 补量完成后的现场用途。 */
export type PlantPurpose = 'acceptance' | 'moveOut'

export const PURPOSE_LABEL: Record<PlantPurpose, string> = {
  acceptance: '验收',
  moveOut: '移出留苗区',
}

/** 逐株回执在当前轮次上的生命周期。 */
export type ReceiptStatus = 'open' | 'measured' | 'released' | 'superseded'

export const RECEIPT_STATUS_LABEL: Record<ReceiptStatus, string> = {
  open: '待测量',
  measured: '测量已完成',
  released: '已办结',
  superseded: '已被新一轮替代',
}

/** 补量申请的执行状态。 */
export type RequestStatus = 'submitted' | 'opened' | 'completed'

export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  submitted: '已提交待领取',
  opened: '测量员已领取',
  completed: '本班测量已结束',
}

/** 一条冠幅读数：绑定到读数时该株所处的修剪轮次。 */
export type Reading = {
  axis: Axis
  value: number
  round: number
  shift: string
  /** 复剪后，旧轮次读数只作历史证据，不再是本轮有效读数。 */
  superseded: boolean
  note: string
}

/** 单株在某一修剪轮次上的逐株回执。 */
export type Receipt = {
  receiptId: string
  batchId: string
  plantId: string
  round: number
  shift: string
  pruneType: string
  status: ReceiptStatus
  /** 已确认的读数（含历史证据），按提交顺序保留。 */
  readings: Reading[]
  /** 该轮次补齐时回写的实际测量班次。 */
  completedShift?: string
  /** 办结（验收 / 移出）班次。 */
  releasedShift?: string
  releasePurpose?: PlantPurpose
  note?: string
}

/** 苗木目录中与排程有关的静态属性。 */
export type PlantCatalogEntry = {
  plantId: string
  rowOrder: number
  purpose: PlantPurpose
  /** 验收日程序号，数字越小越早；仅验收株使用。 */
  acceptanceRank?: number
  /** 完成单向冠幅测量所需分钟数。 */
  minutesPerAxis: number
  locationNote: string
}

export type PlantState = {
  plantId: string
  currentRound: number
  pruned: boolean
  receipts: Receipt[]
}

export type MeasurementCandidate = {
  plantId: string
  round: number
  missingAxes: Axis[]
  /** 补齐全部缺向所需分钟数（同一把量具上的纯作业时间）。 */
  durationMinutes: number
  purpose: PlantPurpose
  acceptanceRank?: number
  locationNote: string
  receiptId: string
}

export type PlannerAlternative = {
  name: string
  plantIds: string[]
  totalMinutes: number
  withinBudget: boolean
  protectsEarliestAcceptance: boolean
  finishesNearbyShortJob: boolean
  feasible: boolean
  reason: string
}

export type PlannerPlan = {
  budgetMinutes: number
  candidates: MeasurementCandidate[]
  /** 实际安排去做的候选（预算内、按用途/日程/时长排序后贪心选取）。 */
  scheduled: MeasurementCandidate[]
  /** 同一量具时间冲突下未能安排、需用分株回执续作的候选。 */
  deferred: MeasurementCandidate[]
  usedMinutes: number
  remainingMinutes: number
  withinBudget: boolean
  protectsEarliestAcceptance: boolean
  finishesNearbyShortJob: boolean
  alternatives: PlannerAlternative[]
  decisionNote: string
}

export type HandoverRequest = {
  requestId: string
  batchId: string
  shift: string
  budgetMinutes: number
  toolCount: number
  /** 交班人不替测量员指定植株；允许进入的植株由应用按回执推导。 */
  allowedPlantIds: string[]
  status: RequestStatus
  plan: PlannerPlan
  openedAt?: string
  completedShift?: string
}

/* ---------------------------------- 事件 ---------------------------------- */

type EventBase = {
  eventId: string
  batchId: string
  at: string
}

export type PruningBatchSubmitted = EventBase & {
  type: 'PruningBatchSubmitted'
  shift: string
  plantIds: string[]
  pruneTypes: Record<string, string>
  note: string
}

export type BatchConfirmed = EventBase & {
  type: 'BatchConfirmed'
  shift: string
  plantIds: string[]
}

export type PlantRepruned = EventBase & {
  type: 'PlantRepruned'
  shift: string
  plantId: string
  newRound: number
  pruneType: string
  note: string
}

export type CanopyReadingRecorded = EventBase & {
  type: 'CanopyReadingRecorded'
  shift: string
  plantId: string
  round: number
  axis: Axis
  value: number
  note: string
}

export type MakeupRequested = EventBase & {
  type: 'MakeupRequested'
  requestId: string
  shift: string
  budgetMinutes: number
  toolCount: number
  plan: PlannerPlan
}

export type MeasurementWorkOpened = EventBase & {
  type: 'MeasurementWorkOpened'
  requestId: string
  shift: string
}

export type MeasurementCompleted = EventBase & {
  type: 'MeasurementCompleted'
  requestId: string
  shift: string
  plantId: string
  round: number
}

export type PlantReleased = EventBase & {
  type: 'PlantReleased'
  shift: string
  plantId: string
  round: number
  purpose: PlantPurpose
}

export type HandoverEvent =
  | PruningBatchSubmitted
  | BatchConfirmed
  | PlantRepruned
  | CanopyReadingRecorded
  | MakeupRequested
  | MeasurementWorkOpened
  | MeasurementCompleted
  | PlantReleased

export type HandoverState = {
  batches: Record<
    string,
    {
      batchId: string
      shift: string
      plantIds: string[]
      pruneTypes: Record<string, string>
      confirmed: boolean
      confirmedAt?: string
      note: string
      submissions: { at: string; shift: string; plantIds: string[] }[]
    }
  >
  plants: Record<string, PlantState>
  requests: Record<string, HandoverRequest>
  /** 全局事件序号，重放后用于核对事实条数。 */
  eventCount: number
}
