/** Milliseconds left, or null once the bar has closed. */
export function countdownTo(now: number, closesAt: number): number | null {
    const left = closesAt - now;
    // Never negative: a countdown that runs past zero is a clock a reader stops
    // trusting, and "-00:04" means nothing.
    return left > 0 ? left : null;
}

function pad(value: number): string {
    return String(value).padStart(2, '0');
}

/**
 * Formats remaining time at decreasing precision: days+hours past a day,
 * otherwise minutes:seconds (or hours:minutes:seconds), zero-padded.
 */
export function formatCountdown(remainingMs: number): string {
    const total = Math.max(0, Math.floor(remainingMs / 1_000));

    const days = Math.floor(total / 86_400);
    if (days >= 1) return `${days}d ${Math.floor((total % 86_400) / 3_600)}h`;

    const hours = Math.floor(total / 3_600);
    const minutes = Math.floor((total % 3_600) / 60);
    const seconds = total % 60;

    return hours >= 1 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}
