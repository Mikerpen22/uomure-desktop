// Added for uomure (M4c): a Bot that asks for an approval in a message moves nothing; on the
// research day's credit beat every such Bot filed nothing (0 of 8). When a member's reply asks
// for one in the company language's words, its turn filed nothing, and it has no held
// request of its own in the room, it gets one follow-up turn (groups.js) that quotes its
// reply and then the nudge (bot-text.js), as the research harness measured it: credit went
// to 7 of 8. The follow-up's reply is posted only when it says something. Prose is never
// turned into a request.

import { botText } from './bot-text.js'

// Unmeasured, on by default: the research day's nudge over-fired on Bots that only described
// someone else's approval, which then filed duplicates of a request already held. Off gives
// the measured trigger, for a parity run.
export const QUIET_WHILE_THREAD_HELD = true

export const asksInProse = (text, language) => typeof text === 'string' && botText(language).ask.test(text)

/**
 * Whether a reply earns the follow-up turn.
 * @param {{ asks: boolean, filed: boolean, ownHeld: boolean, threadHeld: boolean }} turn
 *   the reply asks in prose; its turn filed a request; the Bot has a held request of its own
 *   in the room; the reply's thread has a held request from anyone
 */
export function nudges({ asks, filed, ownHeld, threadHeld }, { quietWhileThreadHeld = QUIET_WHILE_THREAD_HELD } = {}) {
  return asks && !filed && !ownHeld && !(quietWhileThreadHeld && threadHeld)
}

export function nudgeTurn({ language, currency, raw, name }) {
  const text = botText(language)
  return text.nudgeTurn({ raw, nudge: text.nudge({ currency }), name })
}
