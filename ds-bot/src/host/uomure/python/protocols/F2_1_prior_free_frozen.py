# EVOLVE-BLOCK-START
import re
from collections import Counter

from uomure_comm_v2.types import MailboxRequest, OutgoingEnvelope, WakeRequest


def protocol_manual() -> str:
    return (
        "Write STATE: <exact answer> | LOCK=0 or LOCK=1. End with "
        "### Final Answer ### <answer>. Round 1: propose RULE: <brief rule>. "
        "Use ADOPT: <PeerName> to endorse a proposal. Use MSG: <update> for "
        "new relays or TO <PeerName>: <payload> for direct offers and replies; "
        "one field per line. Omit repeated notes. + means updated; ^ means "
        "the peer returned to its state from two rounds ago. When locally "
        "settled, use LOCK=1 and omit MSG. Changes or direct mail can wake you."
    )


_FIELD = r"^[ \t]*(?:[-*][ \t]+)?[`*]*(STATE|RULE|ADOPT|MSG)[`*]*[ \t]*:[ \t]*(.*)$"
_TO = r"^[ \t]*(?:[-*][ \t]+)?[`*]*TO[ \t]+([^:\n]+):[ ]?(.*)$"
_FINAL = r"###[ \t]*Final Answer[ \t]*###[ \t]*(?:\r?\n[ \t]*)?([^\r\n]+)"
_LOCK = r"\bLOCK\s*=\s*(1|0|YES|NO|TRUE|FALSE)\b"
_DIRECT = " ; DIRECT: "


def _clean(value, limit):
    return " ".join(value.replace("**", "").replace("`", "").split())[:limit].strip()


def _packet(pkt):
    main, _, direct = pkt.partition(_DIRECT)
    fields = {}
    for seg in main.split(" | "):
        key, sep, value = seg.strip().partition("=")
        if sep:
            fields[key] = value.strip()
    return (fields.get("STATE", ""), fields.get("RULE", ""), fields.get("ADOPT", ""),
            fields.get("MSG", ""), direct)


def _key(pkt):
    st, _, _, msg, direct = _packet(pkt)
    return st, msg, direct


def extract_wire_packet(raw_llm_output: str, neighbors: tuple[str, ...]) -> OutgoingEnvelope:
    lookup = {n.casefold(): n for n in neighbors}
    directed = {}
    fields = {}
    public = []
    for line in raw_llm_output.replace("\r\n", "\n").split("\n"):
        m = re.match(_TO, line, re.I)
        if m:
            to = lookup.get(m[1].strip(" \t`*").casefold())
            if to is not None:
                directed.setdefault(to, []).append(m[2])
            continue
        public.append(line)
        m = re.match(_FIELD, line, re.I)
        if m:
            fields[m[1].upper()] = m[2]
    text = "\n".join(public).strip()
    finals = re.findall(_FINAL, text, re.I)
    state = _clean(finals[-1], 40).strip(" .;,") if finals else ""
    line = fields.get("STATE", "")
    lock = re.search(_LOCK, line, re.I) or re.search(_LOCK, text, re.I)
    state = state or _clean(re.sub(_LOCK, "", line, flags=re.I).strip(" |;"), 40)
    if not state:
        state = _clean(text.split("\n")[-1], 40) or "EMPTY"

    rule = _clean(fields.get("RULE", ""), 221)
    if len(rule) > 220:
        rule = rule[:220] if rule[220].isspace() else rule[:220].rsplit(" ", 1)[0]
    adopt = _clean(fields.get("ADOPT", ""), 40)
    msg = _clean(fields.get("MSG", ""), 140)
    if not fields and not directed:
        body = re.sub(_FINAL, "", text, flags=re.I).strip()
        if body.casefold() != state.casefold():
            msg = _clean(body, 140)

    parts = ["STATE=" + state]
    for key, value in (("RULE", rule), ("ADOPT", adopt), ("MSG", msg)):
        if value:
            parts.append(key + "=" + value)
    base = " | ".join(parts)
    packets = {n: base + _DIRECT + "\n".join(directed[n]) if n in directed else base
               for n in neighbors}
    stable = bool(lock and lock[1].upper() in ("1", "YES", "TRUE") and not directed)
    return OutgoingEnvelope(per_neighbor=packets, own_summary=f"{base} | LOCK={int(stable)}",
                            is_stable=stable)


def _returns(rounds):
    if len(rounds) < 3:
        return set()
    a, b, c = ({who: _packet(pkt)[0] for who, pkt in entries} for entries in rounds[-3:])
    return {who for who, st in c.items()
            if st and a.get(who) == st and b.get(who) and b[who] != st}


def _render(lines, marks, budget):
    base = "\n".join(lines)
    data = base.encode("utf-8")
    if len(data) > budget:
        return data[:budget - 4].decode("utf-8", errors="ignore").rstrip() + "\n..."
    spare = budget - len(data)
    for i, pos in marks[:spare]:
        line = lines[i]
        lines[i] = line[:pos] + "^" + line[pos:]
    return "\n".join(lines)


def compile_mailbox(req: MailboxRequest) -> str:
    latest = {}
    prev = {}
    proposals = {}
    adoptions = {}

    def record(sender, pkt):
        st, rule, adopt, msg, direct = _packet(pkt)
        if rule:
            proposals.setdefault(sender, rule)
        if adopt:
            adoptions[sender] = adopt
        return st, msg, direct

    for pkt in req.own_history:
        record(req.agent_name, pkt)
    for entries in req.inbox_by_round:
        prev = latest.copy()
        for sender, pkt in entries:
            latest[sender] = record(sender, pkt)

    # Canonical display order only; names do not determine endorsements.
    nbs = sorted(req.neighbors)
    tag = " | FINAL_ROUND" if req.round_idx >= req.total_rounds else ""
    lines = [f"YOU={req.agent_name} | R={req.round_idx}/{req.total_rounds} | PEERS={len(nbs)}{tag}"]
    if req.own_history:
        pkt = req.own_history[-1]
        lines.append("YOUR_LAST=" + (_packet(pkt)[0] or pkt[:80]))

    if proposals:
        lookup = {p.casefold(): p for p in proposals}
        votes = Counter({p: 1 for p in proposals})
        for target in adoptions.values():
            p = lookup.get(target.casefold())
            if p is not None:
                votes[p] += 1
        peak = max(votes.values())
        leaders = [p for p in proposals if votes[p] == peak]
        if len(leaders) == 1:
            p = leaders[0]
            lines.append(f"ACTIVE_RULE ({p}, v={peak}): {proposals[p][:190]}")
        else:
            opts = " || ".join(f"{p}: {proposals[p][:130]}" for p in leaders)
            lines.append("RULE_PROPOSALS (pick ONE via ADOPT: <Name>)=" + opts)

    budget = max(256, req.budget_tokens * 4)
    if not latest:
        lines.append("NEIGHBORS=" + ", ".join(nbs))
        lines.append("INBOX=NONE (Round 1: propose one concise RULE: <=25 words, or TO <Peer>: offers)")
        return _render(lines, [], budget)

    returns = _returns(req.inbox_by_round)
    directs = []
    changes = []
    same = []
    mentions = []
    counts = Counter()
    for nb in nbs:
        if nb not in latest:
            changes.append((f"- {nb}: NO_MSG", 0))
            continue
        st, msg, direct = latest[nb]
        val = st or "?"
        counts[val] += 1
        if val.casefold() == req.agent_name.casefold():
            mentions.append(nb)
        before = prev.get(nb)
        extra = f" | {msg}" if msg else ""
        if direct:
            prefix = f"* {nb} -> YOU: {direct} (STATE={val}"
            directs.append((prefix + extra + ")", len(prefix) if nb in returns else 0))
        elif latest[nb] != before:
            arrow = f"{before[0]}->{val}" if before and before[0] and before[0] != val else val
            prefix = f"+ {nb}: {arrow}"
            changes.append((prefix + extra, len(prefix) if nb in returns else 0))
        else:
            same.append(f"{nb}={val}{extra}")

    if counts:
        lines.append("COUNTS: " + ", ".join(f"{v}({c})" for v, c in counts.most_common(6)))
    if mentions:
        lines.append("MENTIONS_YOU: " + ", ".join(mentions))
    marks = []
    for header, group in (("DIRECT_TO_YOU:", directs), ("UPDATED_PEERS:", changes)):
        if group:
            lines.append(header)
            for row, pos in group:
                if pos:
                    marks.append((len(lines), pos))
                lines.append(row)
    if same:
        lines.append("UNCHANGED_PEERS: " + " | ".join(same))
    return _render(lines, marks, budget)


def should_wake(req: WakeRequest) -> bool:
    if req.round_idx <= 2 or not req.own_is_stable or not req.curr_inbox:
        return True
    prev = {nb: _key(pkt) for nb, pkt in req.prev_inbox}
    curr = {nb: _key(pkt) for nb, pkt in req.curr_inbox}
    return prev != curr or any(direct for _, _, direct in curr.values())
# EVOLVE-BLOCK-END
