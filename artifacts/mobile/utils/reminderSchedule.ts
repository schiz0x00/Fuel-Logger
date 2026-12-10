import { formatNumber } from "@/utils/localeNumber";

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

export interface FillUpReminderBodyInput {
  vehicleName: string;
  reminderDaysBefore: number;
  /** The lead already passed, so the notification fires on the due date. */
  clampedToDue: boolean;
  /** `` when no cost is known, else " About <formatted amount>." */
  costSuffix: string;
}

/**
 * The scheduled reminder's body text.
 *
 * The lead days go through formatNumber like every number in a message:
 * a raw interpolation stamps "1234 days" in en-US and ASCII digits in a
 * locale whose neighbouring figures are localized. A lead already
 * clamped to the due date fires on the due day, so it reads "today"
 * however many days the lead nominally was.
 */
export function buildFillUpReminderBody(input: FillUpReminderBodyInput): string {
  const when = input.clampedToDue
    ? "today"
    : input.reminderDaysBefore <= 0
      ? "today"
      : input.reminderDaysBefore === 1
        ? "tomorrow"
        : `in ${formatNumber(input.reminderDaysBefore)} days`;
  return `${input.vehicleName} is due for a fill-up ${when}.${input.costSuffix}`;
}
