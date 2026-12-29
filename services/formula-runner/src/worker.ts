import { parentPort } from 'node:worker_threads';
import { compileSource } from './compile';

const port = parentPort!;
port.on('message', (source: string) => port.postMessage(compileSource(source)));
port.postMessage('ready');
