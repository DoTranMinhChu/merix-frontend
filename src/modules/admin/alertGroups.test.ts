import { expect, test } from 'vitest';
import type { Alert } from '@core/api/admin';
import { groupAlerts } from './alertGroups';

const alert = (alertId: number, code: string, severity: string, day: number) =>
    ({ alertId, code, severity, createdAt: `2026-12-${day}T00:00:00Z` }) as Alert;

test('one group per code, errors first, then by newest', () => {
    const groups = groupAlerts([
        alert(1, 'A', 'WARNING', 30),
        alert(2, 'B', 'WARNING', 29),
        alert(3, 'C', 'ERROR', 20),
        alert(4, 'B', 'WARNING', 31),
    ]);
    expect(groups.map((g) => [g.code, g.severity, g.alerts.map((a) => a.alertId)])).toEqual([
        ['C', 'ERROR', [3]],
        ['B', 'WARNING', [4, 2]],
        ['A', 'WARNING', [1]],
    ]);
});
