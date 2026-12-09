/**
 * When a fill-up reminder should fire.
 *
 * `notifyAt` is the due date minus the user's lead time. If that moment
 * has already passed — reminders were enabled, or a fill-up logged, when
 * the due date was closer than the lead — scheduling nothing ever is the
 * wrong answer: Settings says reminders are armed and no notification
 * ever comes for that cycle.
 *
 * Clamping to "now" is also wrong: this runs again on every cold start,
 * so it would re-notify on each one. The due date itself is the latest
 * moment that is still useful and still in the future. Once the due
 * date has passed too, there is nothing left to remind about.
 */
export function reminderFireDate(
  notifyAt: Date,
  dueDate: Date,
  now: number,
): Date | null {
  if (notifyAt.getTime() > now) return notifyAt;
  if (dueDate.getTime() > now) return dueDate;
  return null;
}
