import base from '../../playwright.config.js';
import { resolve } from 'node:path';

const port = Number(process.env.MVM_TEST_PORT || 4780);
const results = resolve(process.env.MVM_BROWSER_OUTPUT_DIR || 'test-results/ios');
const url = 'http://127.0.0.1:' + port;
export default {
    ...base, testDir: '.', outputDir: resolve(results, 'artifacts'), timeout: 210000, workers: 2,
    reporter: [['line'], ['json', {outputFile: resolve(results, process.env.MVM_BROWSER_OUTPUT_DIR ? 'results.json' : 'journeys.json')}]],
    use: { ...base.use, baseURL: url, actionTimeout: 12000, screenshot: 'only-on-failure' },
    webServer: { command: 'node scripts/qa-server.mjs', cwd: resolve('.'), url,
        env: { MVM_TEST_WEB_ROOT:resolve('ios-shell/www'), MVM_TEST_PORT:String(port) } }
};
