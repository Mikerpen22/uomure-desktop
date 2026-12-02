// Added for uomure (M4c): who approves a held commit. Money starts at the lead of the
// department whose budget it is and walks `reportsTo` upward to the first person whose limit
// covers the amount; that person approves it, on the team or not, and it never goes past them
// to someone higher up. A send that moves no money goes to whoever wrote its thread's first
// line. The org's reference is the research kit's `route()` (company/tanuki/build.py).

/**
 * @param {{ kind: 'money' | 'send', amount: number | null, budgetDept?: string, rootBy?: string }} request
 * @param {{ departments: Map<string, { lead: string | null }>, people: Map<string, object> }} directory
 * @returns {object | null} the approver's directory entry, or null when nobody covers it
 */
export function approverOf(request, directory) {
  if (request.kind === 'send') return directory.people.get(request.rootBy) ?? null
  const seen = new Set()
  let person = directory.people.get(directory.departments.get(request.budgetDept)?.lead)
  while (person !== undefined && !seen.has(person.id)) {
    if (person.limit >= request.amount) return person
    seen.add(person.id)
    person = directory.people.get(person.reportsTo)
  }
  return null
}

// The departments whose money a person may approve: their own, and every department whose
// lead's `reportsTo` chain passes through them. F1 checks a stamp against these.
export function oversees(personId, directory) {
  const own = directory.people.get(personId)?.departments ?? []
  const above = [...directory.departments].filter(([, department]) => {
    const seen = new Set()
    let id = department.lead
    while (typeof id === 'string' && !seen.has(id)) {
      if (id === personId) return true
      seen.add(id)
      id = directory.people.get(id)?.reportsTo
    }
    return false
  }).map(([id]) => id)
  return [...new Set([...own, ...above])]
}
