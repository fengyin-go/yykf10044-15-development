import type {
  Axis,
  MeasurementCandidate,
  PlannerAlternative,
  PlannerPlan,
} from './types'

/**
 * 同一把量具上的排序依据（题目要求按轮次、时长、用途给安排）：
 * 1. 用途：验收（尤其验收日程最早的）优先于近处移出短活——用途决定业务后果；
 * 2. 轮次：轮次越早、证据链越早需要闭合的优先；
 * 3. 时长：同等条件下，长活先占预算，避免短活挤占后长活彻底排不进去。
 */
export function candidateRankKey(candidate: MeasurementCandidate): string {
  const purposeWeight = candidate.purpose === 'acceptance' ? 0 : 1
  const acceptanceRank = candidate.acceptanceRank ?? 99
  return [
    purposeWeight.toString(),
    acceptanceRank.toString().padStart(3, '0'),
    candidate.round.toString().padStart(3, '0'),
    // 时长取负号降序：长活在前；这里只参与同用途内部的稳定排序。
    (999 - candidate.durationMinutes).toString().padStart(3, '0'),
    candidate.plantId,
  ].join('|')
}

function sortedCandidates(candidates: MeasurementCandidate[]): MeasurementCandidate[] {
  return [...candidates].sort((a, b) => candidateRankKey(a).localeCompare(candidateRankKey(b)))
}

/** 在预算内按顺序贪心选取；同一把量具，超预算的候选顺延，不做抢占。 */
function greedySchedule(
  ordered: MeasurementCandidate[],
  budgetMinutes: number,
): { scheduled: MeasurementCandidate[]; deferred: MeasurementCandidate[]; usedMinutes: number } {
  const scheduled: MeasurementCandidate[] = []
  const deferred: MeasurementCandidate[] = []
  let used = 0
  for (const candidate of ordered) {
    if (used + candidate.durationMinutes <= budgetMinutes) {
      scheduled.push(candidate)
      used += candidate.durationMinutes
    } else {
      deferred.push(candidate)
    }
  }
  return { scheduled, deferred, usedMinutes: used }
}

function axisText(axes: Axis[]): string {
  return axes.map((axis) => (axis === 'EW' ? '东西' : '南北')).join('+')
}

function describeCandidate(candidate: MeasurementCandidate): string {
  return `${candidate.plantId}（第${candidate.round}轮，补${axisText(candidate.missingAxes)}，${candidate.durationMinutes}分钟，${candidate.locationNote}）`
}

function planOf(
  selection: MeasurementCandidate[],
  allCandidates: MeasurementCandidate[],
  budgetMinutes: number,
): { totalMinutes: number; withinBudget: boolean; plantIds: string[] } {
  const totalMinutes = selection.reduce((sum, item) => sum + item.durationMinutes, 0)
  return {
    totalMinutes,
    withinBudget: totalMinutes <= budgetMinutes,
    plantIds: selection.map((item) => item.plantId),
  }
}

/**
 * 给出本班实际执行的测量安排。
 *
 * 入参是冠幅测量待办（已经天然排除未修剪的 P3）。返回内容同时回答两件事：
 * - protectsEarliestAcceptance：最早验收株（P2）能否在本班拿到完整读数；
 * - finishesNearbyShortJob：靠近出口的短活（P4）能否本班先办结。
 * 一把量具、12 分钟时二者互斥，未被选中的一方保留分株回执，下一轮续作。
 */
export function planMeasurement(
  candidates: MeasurementCandidate[],
  budgetMinutes: number,
  toolCount = 1,
): PlannerPlan {
  const ordered = sortedCandidates(candidates)
  const { scheduled, deferred, usedMinutes } = greedySchedule(ordered, budgetMinutes)

  const earliestAcceptance = ordered.find((item) => item.purpose === 'acceptance')
  const nearbyShortJob = ordered.find((item) => item.purpose === 'moveOut')

  const protectsEarliestAcceptance = earliestAcceptance
    ? scheduled.some((item) => item.plantId === earliestAcceptance.plantId)
    : false
  const finishesNearbyShortJob = nearbyShortJob
    ? scheduled.some((item) => item.plantId === nearbyShortJob.plantId)
    : false

  // 备选方案 A：全部候选都上同一把量具——用于显式展示冲突超预算。
  const allSelection = planOf(ordered, candidates, budgetMinutes)
  // 备选方案 B：优先近处短活——用于说明它会牺牲最早验收。
  const shortFirst: MeasurementCandidate[] = []
  let shortUsed = 0
  for (const candidate of [...ordered].sort((a, b) => a.durationMinutes - b.durationMinutes)) {
    if (shortUsed + candidate.durationMinutes <= budgetMinutes) {
      shortFirst.push(candidate)
      shortUsed += candidate.durationMinutes
    }
  }
  const shortFirstPlan = planOf(shortFirst, candidates, budgetMinutes)
  const shortFirstProtects = earliestAcceptance
    ? shortFirst.some((item) => item.plantId === earliestAcceptance.plantId)
    : false

  const alternatives: PlannerAlternative[] = [
    {
      name: '两株同量具全做',
      plantIds: allSelection.plantIds,
      totalMinutes: allSelection.totalMinutes,
      withinBudget: allSelection.withinBudget,
      protectsEarliestAcceptance: allSelection.plantIds.includes(earliestAcceptance?.plantId ?? ''),
      finishesNearbyShortJob: allSelection.plantIds.includes(nearbyShortJob?.plantId ?? ''),
      feasible: allSelection.withinBudget && toolCount >= 1,
      reason: allSelection.withinBudget
        ? '预算内可全部完成'
        : `合计 ${allSelection.totalMinutes} 分钟，超过 ${budgetMinutes} 分钟预算，同一把量具不可行`,
    },
    {
      name: '近处短活优先',
      plantIds: shortFirstPlan.plantIds,
      totalMinutes: shortFirstPlan.totalMinutes,
      withinBudget: shortFirstPlan.withinBudget,
      protectsEarliestAcceptance: shortFirstProtects,
      finishesNearbyShortJob: shortFirstPlan.plantIds.includes(nearbyShortJob?.plantId ?? ''),
      feasible: shortFirstPlan.withinBudget,
      reason: shortFirstProtects
        ? '短活先做仍赶得上最早验收'
        : `只办结近处短活会挤掉最早验收株 ${earliestAcceptance?.plantId ?? ''}，验收日程保不住`,
    },
  ]

  const scheduledText = scheduled.length
    ? scheduled.map(describeCandidate).join('；')
    : '无符合条件的补量植株'
  const deferredText = deferred.length
    ? `；顺延（凭分株回执下一轮续作，不标记完成）：${deferred.map(describeCandidate).join('；')}`
    : ''
  const decisionNote =
    `量具 ${toolCount} 把、预算 ${budgetMinutes} 分钟。实际安排：${scheduledText}${deferredText}。` +
    `最早验收${protectsEarliestAcceptance ? '可保住' : '保不住'}；` +
    `近处短活${finishesNearbyShortJob ? '本班可办结' : '本班先不办结'}。`

  return {
    budgetMinutes,
    candidates: ordered,
    scheduled,
    deferred,
    usedMinutes,
    remainingMinutes: budgetMinutes - usedMinutes,
    withinBudget: usedMinutes <= budgetMinutes,
    protectsEarliestAcceptance,
    finishesNearbyShortJob,
    alternatives,
    decisionNote,
  }
}
