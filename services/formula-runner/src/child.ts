import { alertsBytes } from './alerts';
import { compileSource } from './compile';
import { runBytes } from './run';
import { scanBytes } from './scan';
import { serve } from './serve';

serve({ compile: compileSource, run: runBytes, scan: scanBytes, alerts: alertsBytes });
