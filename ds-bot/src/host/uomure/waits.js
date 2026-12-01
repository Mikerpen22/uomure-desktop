// A held commit's approval card is a DS Bot approval, kept as an `approval` wait in
// coordination.sqlite. A restart loses the card's request, and uomure withdraws the commit
// (index.js, sync), but the wait stays open, and DS Bot's recovery path in answerApproval
// would still settle it as allowed and tell the Bot so. This closes every such wait no
// live card answers, so nobody can approve a request uomure already withdrew.
import { COMMIT_TOOL } from './gate.js'

export const WITHDRAWN = 'uomure withdrew this commit request when it restarted; the Bot asks again if it still needs it'

export function closeWithdrawnWaits(rt, db) {
  if (!db || db.readonly || db.isClosed?.()) return []
  const left = db.listWaits({ kind: 'approval', status: 'open', limit: null })
    .filter(wait => wait.meta?.tool === COMMIT_TOOL && rt.approvalById?.(wait.meta?.approvalId)?.answer === undefined)
  db.transaction(() => {
    for (const wait of left) {
      db.resolveWait({ waitId: wait.waitId, status: 'cancelled', resolution: { approvalId: wait.meta.approvalId, outcome: 'withdrawn', reason: WITHDRAWN }, wake: false })
      // As DS Bot's own orphan cleanup does (resume.js): the work no longer waits on this card.
      if (db.listWaits({ workId: wait.workId, status: 'open', limit: null }).some(item => item.required)) continue
      const work = db.getWork(wait.workId)
      if (work?.status !== 'waiting' && work?.status !== 'idle') continue
      if (db.listInbox(wait.workId, { unreadOnly: true, includeNotes: false, limit: 1 }).length > 0) db.requeueInterruptedWork(wait.workId, { reason: 'uomure_withdrawn' })
      else if (work.status === 'waiting') db.unstarveWaitingWork(wait.workId, { reason: 'uomure_withdrawn' })
    }
  })
  return left.map(wait => wait.waitId)
}
