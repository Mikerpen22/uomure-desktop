// Added for uomure (M4c): who may read what a thread holds. A thread's audience is its
// departments (none: everyone). Text may enter what a member reads on thread T, and a line
// a member writes from it may go to T, only when every reader of T can read that text:
// its departments are none, or T is sent to some departments and each of them is one of
// the text's. Everyone's threads therefore reach a Finance thread, never the reverse.

// Whether every reader of a thread sent to `audience` may read text sent to `scope`.
export const covers = (audience, scope) => scope.length === 0 || (audience.length > 0 && audience.every(role => scope.includes(role)))

// A member's line is placed when the Host knew the turn that wrote it and every model
// request of that turn read only what its thread's readers may read (threads.js). A
// member's line without both was written before M4c, or by a turn that read more than its
// thread, and could repeat anything its Bot read in the room; before the room's first
// department-only line (`privateFrom`, its seq) that was only what everyone may read.
export const isPlaced = (line, privateFrom = 0) => line.botId === undefined
  || (typeof line.threadId === 'string' && typeof line.turn === 'string')
  || (Number.isInteger(line.seq) && line.seq < privateFrom)
