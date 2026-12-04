export interface Month {
  readonly id: string;
  readonly start: string;
  readonly end: string;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function sameMonthLastYear(today: Date): Month {
  const year = today.getFullYear() - 1;
  const month = today.getMonth() + 1;
  const lastDay = new Date(year, month, 0).getDate();
  const id = `${year}-${pad(month)}`;
  return { id, start: `${id}-01`, end: `${id}-${pad(lastDay)}` };
}

export function averageHours(days: readonly number[]): number | null {
  if (days.length === 0) return null;
  const total = days.reduce((sum, hours) => sum + hours, 0);
  return Math.round((total / days.length) * 10) / 10;
}
