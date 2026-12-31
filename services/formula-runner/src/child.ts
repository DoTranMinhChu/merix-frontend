import { alertsBytes } from './alerts';
import { runBytes } from './run';
import { scanBytes } from './scan';
import { serve } from './serve';

serve({ run: runBytes, scan: scanBytes, alerts: alertsBytes });
