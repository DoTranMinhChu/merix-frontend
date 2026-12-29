import { alertsBytes } from './alerts';
import { runBytes } from './run';
import { scanBytes } from './scan';
import { serve } from './serve';

// Mỗi việc chỉ nhận thân của nó: không có gì của việc trước được giữ lại ở cấp module.
serve({ run: runBytes, scan: scanBytes, alerts: alertsBytes });
