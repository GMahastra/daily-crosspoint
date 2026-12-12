// A wrong access key on the reader's menus. The firmware turns a 401 into "Not signed in. Open the web Plugins page
// and sign in", which is not the cause, so the menu itself says what is wrong. Nothing private is in these answers.
// Pictures and downloads keep the plain 401 (the reader keeps its old sleep screen then).

const MENU = /^\/(busy|day|inbox|read)\/(lists|list)\/?$/;
const TITLE = 'Wrong key: check config.json';

const json = (obj) => new Response(JSON.stringify(obj), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export function wrongKeyResponse(url) {
  const m = MENU.exec(url.pathname);
  if (!m) return null;
  if (m[2] === 'lists') return json({ lists: [{ id: 'wrongkey', title: TITLE }] });
  return json({ items: [{ id: 'wrongkey', title: TITLE, author: 'Fix "key" in this plugin\'s config.json', description: 'The access key does not match the TOKEN on your Worker. Fix "key" in this plugin\'s config.json, then open this menu again.' }] });
}
