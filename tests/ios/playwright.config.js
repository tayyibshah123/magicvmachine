import base from '../../playwright.config.js';
import { resolve } from 'node:path';

const port = 4780;
const results = resolve('test-results/ios');
const url = 'http://127.0.0.1:' + port;
export default {
    ...base, testDir: '.', outputDir: resolve(results, 'artifacts'), timeout: 210000, workers: 2,
    reporter: [['line'], ['json', {outputFile: resolve(results, 'journeys.json')}]],
    use: { ...base.use, baseURL: url, actionTimeout: 12000, screenshot: 'only-on-failure' },
    webServer: { command: 'node scripts/qa-server.mjs', cwd: resolve('.'), url,
        env: { MVM_TEST_WEB_ROOT:resolve('ios-shell/www'), MVM_TEST_PORT:String(port) } }
};
