export interface DurationBreakdown {
  totalMilliseconds: number;
  totalHours: number;
  totalDays: number;
  years: number;
  months: number;
  days: number;
  formatted: string;
}

export function calculateDuration(start: Date | string, end?: Date | string | null): DurationBreakdown {
  const startDate = typeof start === 'string' ? new Date(start) : start;
  const endDate = end ? (typeof end === 'string' ? new Date(end) : end) : new Date();
  const totalMilliseconds = Math.max(0, endDate.getTime() - startDate.getTime());
  const totalHours = Math.floor(totalMilliseconds / (1000 * 60 * 60));
  const totalDays = Math.floor(totalMilliseconds / (1000 * 60 * 60 * 24));

  // Calendar-accurate years, months, days calculation
  let years = endDate.getUTCFullYear() - startDate.getUTCFullYear();
  let months = endDate.getUTCMonth() - startDate.getUTCMonth();
  let days = endDate.getUTCDate() - startDate.getUTCDate();

  if (days < 0) {
    months -= 1;
    const prevMonthEnd = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), 0));
    days += prevMonthEnd.getUTCDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) {
    years = 0;
    months = 0;
    days = 0;
  }

  const parts: string[] = [];
  if (years > 0) parts.push(`${years} yr${years !== 1 ? 's' : ''}`);
  if (months > 0) parts.push(`${months} mo${months !== 1 ? 's' : ''}`);
  if (days > 0 || parts.length === 0) {
    if (totalDays === 0 && totalHours > 0) {
      parts.push(`${totalHours} hr${totalHours !== 1 ? 's' : ''}`);
    } else if (totalDays === 0) {
      parts.push('< 1 hr');
    } else {
      parts.push(`${days} day${days !== 1 ? 's' : ''}`);
    }
  }

  return {
    totalMilliseconds,
    totalHours,
    totalDays,
    years,
    months,
    days,
    formatted: parts.join(' '),
  };
}
