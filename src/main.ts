import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { markAppBooted } from './app/core/runtime/code-source';

// Test build for the update fallback (#121, PR #138): this version fails to start on purpose, so the
// loader marks it failed and the next start runs the kept previous version. Never merged.
if (globalThis) throw new Error('0.9.0-test.1 fails to start on purpose (update fallback test)');

bootstrapApplication(App, appConfig)
  .then(() => markAppBooted())
  .catch((err) => console.error(err));
