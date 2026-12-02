import type { Axis, PlantCatalogEntry } from './types'

/**
 * 成排修剪的现场苗木目录（P1–P5）。
 * 用途、验收日程与位置是现场静态事实，排程只能依据这些事实做安排，
 * 不能由交班人在补量申请里临时指定植株。
 */
export const PLANT_CATALOG: PlantCatalogEntry[] = [
  {
    plantId: 'P1',
    rowOrder: 1,
    purpose: 'acceptance',
    acceptanceRank: 2,
    minutesPerAxis: 6,
    locationNote: '成排第 1 株',
  },
  {
    plantId: 'P2',
    rowOrder: 2,
    purpose: 'acceptance',
    // P2 是验收日程最早的一株。
    acceptanceRank: 1,
    minutesPerAxis: 6,
    locationNote: '验收日程最早',
  },
  {
    plantId: 'P3',
    rowOrder: 3,
    purpose: 'acceptance',
    acceptanceRank: 3,
    minutesPerAxis: 6,
    locationNote: '本轮未修剪，不进入补量',
  },
  {
    plantId: 'P4',
    rowOrder: 4,
    purpose: 'moveOut',
    minutesPerAxis: 5,
    locationNote: '靠近苗圃出口',
  },
  {
    plantId: 'P5',
    rowOrder: 5,
    purpose: 'acceptance',
    acceptanceRank: 4,
    minutesPerAxis: 6,
    locationNote: '成排第 5 株',
  },
]

export const CATALOG_BY_ID: Map<string, PlantCatalogEntry> = new Map(
  PLANT_CATALOG.map((entry) => [entry.plantId, entry]),
)

export const ALL_AXES: Axis[] = ['EW', 'NS']

export function catalogEntry(plantId: string): PlantCatalogEntry {
  const entry = CATALOG_BY_ID.get(plantId)
  if (!entry) {
    throw new Error(`苗木目录中没有 ${plantId}`)
  }
  return entry
}
