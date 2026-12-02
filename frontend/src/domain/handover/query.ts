import { ALL_AXES, CATALOG_BY_ID } from './catalog'
import type {
  Axis,
  HandoverState,
  MeasurementCandidate,
  PlantCatalogEntry,
  Reading,
  Receipt,
} from './types'

export function currentReceipt(state: HandoverState, plantId: string): Receipt | undefined {
  const plant = state.plants[plantId]
  if (!plant) return undefined
  return plant.receipts.find((receipt) => receipt.round === plant.currentRound)
}

export function receiptById(state: HandoverState, receiptId: string): Receipt | undefined {
  for (const plant of Object.values(state.plants)) {
    const found = plant.receipts.find((receipt) => receipt.receiptId === receiptId)
    if (found) return found
  }
  return undefined
}

/** 当前轮次的有效读数（复剪后旧轮次读数被排除，只留作历史证据）。 */
export function validReadings(state: HandoverState, plantId: string): Reading[] {
  const plant = state.plants[plantId]
  if (!plant) return []
  const receipt = plant.receipts.find((item) => item.round === plant.currentRound)
  return receipt ? receipt.readings.filter((reading) => !reading.superseded) : []
}

/** 历史证据：所有被替代轮次的读数，例如 P2 上午的旧东西读数。 */
export function historicalReadings(state: HandoverState, plantId: string): Reading[] {
  const plant = state.plants[plantId]
  if (!plant) return []
  return plant.receipts.flatMap((receipt) => receipt.readings).filter((reading) => reading.superseded)
}

export function hasReading(state: HandoverState, plantId: string, axis: Axis): boolean {
  return validReadings(state, plantId).some((reading) => reading.axis === axis)
}

export function missingAxes(state: HandoverState, plantId: string): Axis[] {
  return ALL_AXES.filter((axis) => !hasReading(state, plantId, axis))
}

/**
 * 修剪结果同步到冠幅测量待办：
 * 已修剪、当前轮次回执仍开口且读数未齐的植株才会生成待办；
 * P3 未修剪，天然不进待办，也就不可能混入补量安排。
 */
export function canopyTodos(state: HandoverState): MeasurementCandidate[] {
  const todos: MeasurementCandidate[] = []
  for (const plant of Object.values(state.plants)) {
    if (!plant.pruned) continue
    const receipt = plant.receipts.find((item) => item.round === plant.currentRound)
    if (!receipt || (receipt.status !== 'open' && receipt.status !== 'measured')) continue
    const catalog = CATALOG_BY_ID.get(plant.plantId)
    if (!catalog) continue
    const missing = missingAxes(state, plant.plantId)
    if (missing.length === 0) continue
    todos.push(toCandidate(catalog, plant.currentRound, missing, receipt.receiptId))
  }
  return todos
}

export function toCandidate(
  catalog: PlantCatalogEntry,
  round: number,
  missing: Axis[],
  receiptId: string,
): MeasurementCandidate {
  return {
    plantId: catalog.plantId,
    round,
    missingAxes: missing,
    durationMinutes: missing.length * catalog.minutesPerAxis,
    purpose: catalog.purpose,
    acceptanceRank: catalog.acceptanceRank,
    locationNote: catalog.locationNote,
    receiptId,
  }
}

/** 两向齐备且回执已办结，才真正具备验收/移出条件——未安排的工作不能冒充完成。 */
export function canRelease(state: HandoverState, plantId: string): boolean {
  const receipt = currentReceipt(state, plantId)
  return receipt?.status === 'measured'
}

export function allReceipts(state: HandoverState): Receipt[] {
  return Object.values(state.plants).flatMap((plant) => plant.receipts)
}
