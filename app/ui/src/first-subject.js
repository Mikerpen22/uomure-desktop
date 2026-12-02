// Added for uomure: what the window opens on when the team has no Main Bot, as a teammate's
// view of a shared Host has none: its first Bot the sidebar shows, else its first channel.
export const firstSubjectOf = snap => snap?.bots?.find(bot => bot.hidden !== true)?.id ?? snap?.rooms?.[0]?.id
