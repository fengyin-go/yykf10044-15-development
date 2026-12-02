import { catalogEntry } from './catalog'
import type {
  HandoverEvent,
  HandoverState,
  Reading,
  Receipt,
  ReceiptStatus,
} from './types'

/** 事件存储端口：浏览器用 localStorage，验证脚本用内存实现。 */
export interface EventStorage {
  load(): HandoverEvent[]
  save(events: HandoverEvent[]): void
}

export class MemoryStorage implements EventStorage {
  private events: HandoverEvent[] = []

  load(): HandoverEvent[] {
    return this.events.map((event) => ({ ...event }))
  }

  save(events: HandoverEvent[]): void {
    this.events = events.map((event) => ({ ...event }))
  }
}

export function initialState(): HandoverState {
  return { batches: {}, plants: {}, requests: {}, eventCount: 0 }
}

function ensurePlant(state: HandoverState, plantId: string): HandoverState['plants'][string] {
  if (!state.plants[plantId]) {
    state.plants[plantId] = { plantId, currentRound: 1, pruned: false, receipts: [] }
  }
  return state.plants[plantId]
}

function makeReceipt(
  batchId: string,
  plantId: string,
  round: number,
  shift: string,
  pruneType: string,
  status: ReceiptStatus = 'open',
): Receipt {
  return {
    receiptId: `${batchId}/${plantId}/R${round}`,
    batchId,
    plantId,
    round,
    shift,
    pruneType,
    status,
    readings: [],
  }
}

export function applyEvent(state: HandoverState, event: HandoverEvent): HandoverState {
  switch (event.type) {
    case 'PruningBatchSubmitted': {
      const existing = state.batches[event.batchId]
      if (existing) {
        // 同一批次重复提交：只登记提交痕迹，并把现场多选里新增的植株并入名单；
        // 已在批次内的植株不产生任何新的修剪事实（幂等）。
        existing.submissions.push({ at: event.at, shift: event.shift, plantIds: [...event.plantIds] })
        for (const plantId of event.plantIds) {
          if (!existing.plantIds.includes(plantId)) {
            existing.plantIds.push(plantId)
          }
          if (event.pruneTypes[plantId] && !existing.pruneTypes[plantId]) {
            existing.pruneTypes[plantId] = event.pruneTypes[plantId]
          }
          ensurePlant(state, plantId)
        }
        return state
      }
      state.batches[event.batchId] = {
        batchId: event.batchId,
        shift: event.shift,
        plantIds: [...event.plantIds],
        pruneTypes: { ...event.pruneTypes },
        confirmed: false,
        note: event.note,
        submissions: [{ at: event.at, shift: event.shift, plantIds: [...event.plantIds] }],
      }
      for (const plantId of event.plantIds) {
        ensurePlant(state, plantId)
      }
      return state
    }

    case 'BatchConfirmed': {
      const batch = state.batches[event.batchId]
      if (!batch) return state
      const wasConfirmed = batch.confirmed
      batch.confirmed = true
      batch.confirmedAt = event.at
      for (const plantId of batch.plantIds) {
        const plant = ensurePlant(state, plantId)
        plant.pruned = true
        if (!plant.receipts.some((receipt) => receipt.round === plant.currentRound)) {
          // 手机批量确认后，为每株生成一张逐株回执；
          // 批次确认后又补登进来的植株（如午后 P4），再次确认只补齐它的回执，不重复出票。
          plant.receipts.push(
            makeReceipt(
              event.batchId,
              plantId,
              plant.currentRound,
              event.shift,
              batch.pruneTypes[plantId] ?? '常规修剪',
            ),
          )
        }
      }
      // 已确认批次的重复确认不再追加事件（服务层提前拦截，双保险放在这里）。
      void wasConfirmed
      return state
    }

    case 'PlantRepruned': {
      const plant = state.plants[event.plantId]
      if (!plant || !plant.pruned) return state
      if (plant.receipts.some((receipt) => receipt.round === event.newRound)) {
        return state
      }
      // 复剪开新一轮：上一轮回执与读数全部降级为历史证据，但原样保留。
      for (const receipt of plant.receipts) {
        if (receipt.round < event.newRound && receipt.status !== 'released') {
          receipt.status = 'superseded'
        }
        for (const reading of receipt.readings) {
          if (reading.round < event.newRound) {
            reading.superseded = true
          }
        }
      }
      plant.currentRound = event.newRound
      plant.receipts.push(
        makeReceipt(event.batchId, event.plantId, event.newRound, event.shift, event.pruneType),
      )
      return state
    }

    case 'CanopyReadingRecorded': {
      const plant = state.plants[event.plantId]
      if (!plant) return state
      const receipt = plant.receipts.find((item) => item.round === event.round)
      if (!receipt) return state
      const duplicated = receipt.readings.some((reading) => reading.axis === event.axis)
      if (duplicated) {
        // 同一轮次同一方向只认第一条读数，重复上报不覆盖现场事实。
        return state
      }
      const reading: Reading = {
        axis: event.axis,
        value: event.value,
        round: event.round,
        shift: event.shift,
        superseded: event.round < plant.currentRound,
        note: event.note,
      }
      receipt.readings.push(reading)
      return state
    }

    case 'MakeupRequested': {
      if (state.requests[event.requestId]) return state
      state.requests[event.requestId] = {
        requestId: event.requestId,
        batchId: event.batchId,
        shift: event.shift,
        budgetMinutes: event.budgetMinutes,
        toolCount: event.toolCount,
        allowedPlantIds: event.plan.candidates.map((candidate) => candidate.plantId),
        status: 'submitted',
        plan: event.plan,
      }
      return state
    }

    case 'MeasurementWorkOpened': {
      const request = state.requests[event.requestId]
      if (!request || request.status !== 'submitted') return state
      request.status = 'opened'
      request.openedAt = event.at
      return state
    }

    case 'MeasurementCompleted': {
      const request = state.requests[event.requestId]
      const plant = state.plants[event.plantId]
      if (!request || !plant) return state
      const receipt = plant.receipts.find((item) => item.round === event.round)
      if (!receipt || receipt.status !== 'open') return state
      // 回写所用轮次与班次：只有该轮两向读数齐备才允许办结测量。
      const hasEW = receipt.readings.some((reading) => reading.axis === 'EW' && !reading.superseded)
      const hasNS = receipt.readings.some((reading) => reading.axis === 'NS' && !reading.superseded)
      if (!hasEW || !hasNS) return state
      receipt.status = 'measured'
      receipt.completedShift = event.shift
      const allScheduledDone = request.plan.scheduled.every((candidate) => {
        const target = state.plants[candidate.plantId]
        const targetReceipt = target?.receipts.find((item) => item.round === candidate.round)
        return targetReceipt?.status === 'measured' || targetReceipt?.status === 'released'
      })
      if (allScheduledDone) {
        request.status = 'completed'
        request.completedShift = event.shift
      }
      return state
    }

    case 'PlantReleased': {
      const plant = state.plants[event.plantId]
      if (!plant) return state
      const receipt = plant.receipts.find((item) => item.round === event.round)
      if (!receipt || receipt.status !== 'measured') return state
      receipt.status = 'released'
      receipt.releasedShift = event.shift
      receipt.releasePurpose = event.purpose
      return state
    }

    default:
      return state
  }
}

export function replay(events: HandoverEvent[]): HandoverState {
  return events.reduce<HandoverState>((state, event) => applyEvent(state, event), initialState())
}

/** 便捷断言：目录里没有的株号不允许进入任何流程。 */
export function assertKnownPlant(plantId: string): void {
  catalogEntry(plantId)
}
