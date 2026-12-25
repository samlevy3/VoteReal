/** Alerts go out between 7am and 10pm in the city's own time. Outside that, they wait for the next run. */
export function isQuiet(timeZone: string, now = new Date()): boolean {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(now));
  return hour < 7 || hour >= 22;
}
