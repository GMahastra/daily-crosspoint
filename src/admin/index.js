// Worker-side entry for /admin: loads the two browser scripts as text and hands them to the handler.
import coreSource from '../wallpaper-core.browser.js';
import appSource from './app.browser.js';
import { handleAdmin as handle } from './handler.js';

export const handleAdmin = (request, env, url) => handle(request, env, url, { coreSource, appSource });
