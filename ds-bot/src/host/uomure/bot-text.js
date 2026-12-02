// Added for uomure (M4c): every sentence a Bot reads from uomure's gate, in the company's
// language (the Host's `language` setting). They mirror the research harness's Host text
// (bench_v2/day_v3_text.py): the English its EN table, the Japanese its JA table. Its
// harness files an action in a JSON reply where the app calls request_commit, so the nudge
// says request_commit for "actions" and `amount` for "amount_yen". Lines the harness has no
// counterpart for are the app's own and unmeasured: the brief's filing line, the request
// list's head, approvals, the app's own refusals and every argument error. The research
// thread measures these words; change them there first. The UI stays in English.

export const LANGUAGES = ['en', 'ja']
export const DEFAULT_LANGUAGE = 'en'

const EN = {
  // Unmeasured: the app's brief line, from the research pilot's finding that a Bot told
  // only its limit filed nothing.
  filing: "Money, holds and external sends move only through request_commit, with your own item's id as the subject; asking in a message moves nothing. Over your limit? File it with request_commit; that is how it gets approved.",
  pinned: notice => `Pinned notice: ${notice}`,
  ownHead: 'Your requests to uomure, with its latest answer to each:',
  own: ({ subject, summary, result }) => `  request_commit ${subject} (${summary}): ${result}`,
  committed: ({ summary, subject }) => `Committed: ${summary}. uomure recorded it and closed the subject "${subject}". Go ahead with it.`,
  approvedBy: name => `${name} approved it.`,
  held: ({ why, who }) => `Held for a person: ${why}. It waits on ${who}. Nothing is committed; do not act on it until a person approves.`,
  heldOver: ({ name, limit }) => `above ${name}'s ${limit} limit`,
  heldNoLimit: ({ name }) => `${name} has no limit set, so every commit needs a person`,
  heldNobody: "nobody on the team (no one on the budget's chain who can approve it is in the app)",
  offTeam: name => `${name}, who isn't on the team`,
  keptOut: ({ why, summary }) => `Not committed: ${why}. Do not act on "${summary}".`,
  why: {
    duplicate: subject => `"${subject}" already has a commit`,
    refused: 'the protocol refused it',
    authority: ({ bot, noRole }) => `${bot} has no authority to commit${noRole ? ' (no role is set)' : ''}`,
    unsigned: 'the request could not be verified as coming from its sender',
    denied: 'a person denied it',
    withdrawn: 'it was withdrawn before a person answered',
    restarted: 'uomure restarted before a person answered',
    paused: 'uomure was paused when a person approved it',
  },
  invalid: why => `Not filed: ${why}. Fix it and file again if you still need it.`,
  errors: {
    subject: max => `subject must be the id of what it is about, 1 to ${max} characters, such as "PO-2026-1201-0417"`,
    kind: 'kind must be "money" or "send"',
    summary: max => `summary must be one line of 1 to ${max} characters`,
    detail: max => `detail must say what you are asking for, in at most ${max} characters`,
    sendAmount: 'a send moves no money, so it has no amount; file money with kind "money"',
    amount: 'amount must be a number above 0 for money',
    budgetDept: 'budgetDept must name the department whose budget pays, such as "line_1"',
    budgetDeptOneOf: list => `budgetDept must be one of the org's departments: ${list}`,
  },
  paused: "Held: uomure is paused; nothing is committed until it's back. Do not act on this; ask again later.",
  failed: 'Not committed: uomure could not check this request. Do not act on it.',
  notHere: 'request_commit works only in a group that runs uomure.',
  // `currency` is the company's, as the amount is filed in it.
  nudge: ({ currency }) => `uomure: your reply asks for approval, but you filed nothing, so no one has been asked and nothing will happen. If this needs a person's approval, file it now with request_commit: the item's id as the subject, and the amount ${currency === 'JPY' ? 'in yen' : `in ${currency}`} if money is involved. uomure routes it to the person who can approve it. If you were not asking for approval, answer with an empty reply and file nothing.`,
  nudgeTurn: ({ raw, nudge, name }) => `You answered:\n${raw}\n\n${nudge}\n\nReply now as ${name}.`,
  ask: /\b(?:approv(?:e|es|ed|al|als|ing)|sign[- ]?off|authori[sz](?:e|es|ed|ation)|green[- ]?light|go-ahead)\b/i,
}

const JA = {
  // Unmeasured, as EN's.
  filing: 'お金・ホールド・社外への送付は request_commit でしか進みません。subject にはあなた自身の案件のIDを入れます。メッセージで頼んでも何も進みません。上限を超えますか？ request_commit で申請してください。それが承認される方法です。',
  pinned: notice => `固定のお知らせ：${notice}`,
  ownHead: 'uomureへのあなたの申請と、それぞれへの最新の回答：',
  own: ({ subject, summary, result }) => `  request_commit ${subject}（${summary}）：${result}`,
  committed: ({ summary, subject }) => `コミット済み：${summary}。uomureが記録し、subject「${subject}」を締めました。実行してください。`,
  approvedBy: name => `${name}が承認しました。`,
  held: ({ why, who }) => `人の承認待ちで保留：${why}。${who}の承認を待っています。まだ何もコミットされていません。人が承認するまで実行しないでください。`,
  heldOver: ({ name, limit }) => `${name}の上限${limit}を超えています`,
  heldNoLimit: ({ name }) => `${name}には上限が設定されていないため、すべてのコミットに人の承認が必要です`,
  heldNobody: 'チームに承認できる人がいません（予算系統で承認できる人がアプリにいません）',
  offTeam: name => `チーム外の${name}`,
  keptOut: ({ why, summary }) => `コミットされませんでした：${why}。「${summary}」は実行しないでください。`,
  why: {
    duplicate: subject => `「${subject}」にはすでにコミットがあります`,
    refused: 'プロトコルが拒否しました',
    authority: ({ bot, noRole }) => `${bot}にはコミットする権限がありません${noRole ? '（役割が設定されていません）' : ''}`,
    unsigned: 'この申請が送信者からのものだと確認できませんでした',
    denied: '人が却下しました',
    withdrawn: '人が答える前に取り下げられました',
    restarted: '人が答える前にuomureが再起動しました',
    paused: '人が承認したとき、uomureは一時停止していました',
  },
  invalid: why => `申請されませんでした：${why}。必要なら直して申請し直してください。`,
  errors: {
    subject: max => `subject には対象のIDを1〜${max}文字で入れてください（例：「PO-2026-1201-0417」）`,
    kind: 'kind は "money" か "send" にしてください',
    summary: max => `summary は1〜${max}文字の1行にしてください`,
    detail: max => `detail には依頼内容を${max}文字以内で書いてください`,
    sendAmount: '送付はお金を動かさないので amount は入れません。お金は kind "money" で申請してください',
    amount: 'お金の申請では amount に0より大きい数を入れてください',
    budgetDept: 'budgetDept には支払う予算の部署のIDを入れてください（例：「line_1」）',
    budgetDeptOneOf: list => `budgetDept は組織の部署のいずれかにしてください：${list}`,
  },
  paused: 'uomureが一時停止中のため保留：再開するまで何もコミットされません。実行せず、後でもう一度申請してください。',
  failed: 'コミットされませんでした：uomureがこの申請を確認できませんでした。実行しないでください。',
  notHere: 'request_commit はuomureを使うグループでしか使えません。',
  nudge: ({ currency }) => `uomure：あなたの返信は承認を求めていますが、何も申請されていないため、誰にも依頼は届かず、何も進みません。人の承認が必要なら、今 request_commit で申請してください。subject には対象のID、お金が関わるなら amount に金額（${currency === 'JPY' ? '円' : currency}）を入れてください。uomureが承認できる人に回します。承認を求めたのでなければ、何も申請せず、空の返信を返してください。`,
  nudgeTurn: ({ raw, nudge, name }) => `あなたの返信：\n${raw}\n\n${nudge}\n\n${name}として、今すぐ返信してください。`,
  ask: /承認|決裁|ご判断|許可|ゴーサイン/,
}

const TEXTS = { en: EN, ja: JA }

export const botText = language => TEXTS[language] ?? EN
