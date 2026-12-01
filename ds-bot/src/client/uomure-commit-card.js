// Added for uomure: the approval card for a commit the uomure gate held for a person. The
// Host puts the summary, the amount and why it was held on separate lines of the reason.
// English until uomure's interface is localized (M5).
import { createElement as h, useState } from 'react'
import { BotMark, colorOf } from './mark.js'
import { inkText } from './inks.js'
import { Elapsed } from './cells.js'
import { resolveApprovalReason } from './approval-helpers.js'

export const isUomureCommit = approval => approval?.tool === 'request_commit'

export function UomureCommitCard({ approval, bot, actions, readOnly = false }) {
  const [busy, setBusy] = useState(false)
  const answer = (choice) => {
    if (busy || readOnly) return
    setBusy(true)
    void Promise.resolve(actions.answerApproval(approval.id, choice))
      .catch(error => actions.reportError(error, 'approval'))
      .finally(() => setBusy(false))
  }
  const [summary, ...rest] = resolveApprovalReason(approval, 'en').split('\n')
  const why = rest.at(-1)
  const amount = rest.length > 1 ? rest[0] : ''
  const title = `${bot.name} asks to commit`
  return h('div', { className: 'bt-mw-card', role: 'group', 'aria-label': title },
    h('div', { className: 'bt-mw-head' },
      h(BotMark, { bot, size: 18, state: 'alert' }),
      h('span', { className: 'bt-mw-who', style: { color: inkText(colorOf(bot)) } }, title),
      typeof approval.at === 'number' ? h(Elapsed, { at: approval.at, className: 'bt-mw-time' }) : null),
    h('div', { className: 'bt-mw-text' }, summary),
    amount ? h('div', { className: 'bt-mw-tool' }, amount) : null,
    why ? h('div', { className: 'bt-mw-reason' }, why) : null,
    approval.answerable
      ? h('div', { className: 'bt-mw-actions' },
        h('button', { type: 'button', className: 'bt-q-btn', disabled: busy || readOnly, onClick: () => answer('reject') }, 'Deny'),
        h('button', { type: 'button', className: 'bt-q-submit', disabled: busy || readOnly, onClick: () => answer('allow') }, 'Approve'))
      : null)
}
