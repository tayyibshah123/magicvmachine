// The iPhone build uses its private save directory even before any module
// can read settings. Never fall through to the WebView's browser profile.
import { installIOSStorage } from './src/services/ios-storage.js';

document.documentElement.classList.add('ios-app');
await installIOSStorage();
await import('./main.js');
