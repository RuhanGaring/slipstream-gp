// Which graphics chip the browser draws with, and the word to a player whose fast one lies idle.
// A page cannot see a card the browser does not use: on Windows every request, whatever power it asks for, is answered by
// the chip the browser runs on (tried on a laptop with both, Chrome 159). So the notice is certain only when graphics
// acceleration is off, or when this browser has drawn with a card before. On built-in graphics it can only ask.
(function (G) {
  'use strict';
  const F1 = G.F1;

  const SOFTWARE = /swiftshader|llvmpipe|microsoft basic/i;
  const CARD = /nvidia|geforce|quadro|radeon (rx|pro)|\barc\b.* [ab]\d{3}/i;
  const BUILT_IN = /intel|\buhd\b|\biris\b|radeon(\(tm\))? graphics|vega \d|radeon \d{3}m/i;
  const WINDOWS_PAGE = 'ms-settings:display-advancedgraphics'; // (a page may link to it: the browser asks, then Windows opens it)
  // The browsers with an address of their own for the two switches. (a page may not open these: they can only be copied)
  const BROWSERS = [
    { name: 'Edge', is: /Edg\//, scheme: 'edge', system: 'settings/system/manageSystem' },
    { name: 'Opera', is: /OPR\//, scheme: 'opera', system: 'settings/system' },
    { name: 'Vivaldi', is: /Vivaldi\//, scheme: 'vivaldi', system: 'settings/system' },
    { name: 'Brave', is: /Brave\//, scheme: 'brave', system: 'settings/system' },
    { name: 'Firefox', is: /Firefox\// },
    { name: 'Chrome', is: /Chrome\//, scheme: 'chrome', system: 'settings/system' },
  ];
  const OTHER = { name: 'your browser' };
  const SEEN = 'slip_card', QUIET = 'slip_card_quiet'; // (kept in the browser: the card it has drawn with, and "do not show again")

  const kept = {
    get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch (e) { /* storage unavailable */ } },
  };

  // ANGLE (Intel, Intel(R) UHD Graphics (0x00009BC4) Direct3D11 vs_5_0 ps_5_0, D3D11) is Intel UHD Graphics
  function shortName(renderer) {
    const inner = /^ANGLE \([^,]*, (.*)\)$/.exec(renderer);
    return (inner ? inner[1] : renderer).split(/ \(0x| Direct3D|, or similar/)[0].replace(/\((R|TM)\)/gi, '').replace(/\s+/g, ' ').trim();
  }

  // software, card, builtin or unknown (a phone's, an Apple chip, or a browser that does not say)
  function kindOf(renderer) {
    if (SOFTWARE.test(renderer)) return 'software';
    if (CARD.test(renderer)) return 'card';
    return BUILT_IN.test(renderer) ? 'builtin' : 'unknown';
  }

  const named = renderer => ({ name: shortName(renderer), kind: kindOf(renderer) });

  function ask() {
    let gl = null;
    try { gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' }); } catch (e) { /* none */ }
    if (!gl) return { name: '', kind: 'software' };
    const says = gl.getExtension('WEBGL_debug_renderer_info'), loses = gl.getExtension('WEBGL_lose_context');
    const renderer = String(gl.getParameter(says ? says.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    if (loses) loses.loseContext();
    return named(renderer);
  }
  let known = null;
  const chip = () => known || (known = ask());

  // (Brave calls itself Chrome in its name, and says who it is here)
  const agentName = () => navigator.userAgent + (navigator.brave ? ' Brave/' : '');

  // What there is to tell this player: null, or { title, text, steps, copy: an address of the browser's, windows: true
  // with a way into the settings of Windows }
  // (renderer: another chip than this computer's, for the tests)
  function notice(agent = agentName(), renderer = null) {
    const { name, kind } = renderer == null ? chip() : named(renderer);
    const browser = BROWSERS.find(b => b.is.test(agent)) || OTHER;
    if (kind === 'card') kept.set(SEEN, name);
    if (kept.get(QUIET) || /Android|iPhone|iPad|Mobile/.test(agent)) return null;
    if (kind === 'software') return accelerationOff(browser);
    return kind === 'builtin' && /Windows/.test(agent) ? cardIdle(name, kept.get(SEEN), browser) : null;
  }

  function accelerationOff({ name, scheme, system }) {
    const address = scheme && `${scheme}://${system}`;
    return {
      title: 'Graphics acceleration is off',
      text: 'The browser draws the game with the processor alone, which is far too slow to race. Switch acceleration on:',
      steps: [
        address ? `Open <code>${address}</code> in a new tab.` : `Open the settings of ${name} and search for <b>acceleration</b>.`,
        'Turn on <b>graphics acceleration</b>. Some browsers call it hardware acceleration.',
        'Restart the browser. If this comes back, update the graphics driver.',
      ],
      copy: address,
    };
  }

  function cardIdle(chipName, card, { name, scheme }) {
    const address = scheme && `${scheme}://flags/#force-high-performance-gpu`;
    const builtIn = `The game runs on ${chipName}, the chip built into the processor.`;
    const byFlag = [
      `Open <code>${address}</code> in a new tab.`,
      'Set <b>Force High Performance GPU</b> to <b>Enabled</b> and restart the browser.',
    ];
    const byWindows = `Open the Windows settings <b>System, Display, Graphics</b>, choose ${name} in the list, or add it, `
      + 'and set it to <b>High performance</b>. Then restart the browser.';
    const last = 'When the game runs on the card, raise the graphics in its settings.';
    return {
      title: card ? 'Your fast graphics card is not in use' : 'Do you have a graphics card?',
      text: card ? `${builtIn} This browser has used your ${card} before, which is much faster. To use it again:`
        : `${builtIn} If this computer also has an NVIDIA or AMD graphics card, tell the browser to use it:`,
      steps: address ? [...byFlag, `Still no change? ${byWindows}`, last] : [byWindows, last],
      copy: address,
      windows: true,
    };
  }

  // A notice as a screen of js/ui.js, on the way from the title to the menu. next: goes on to where the player was going
  // (its classes are its own: it looks the same in every theme)
  function screen({ h, foot }, { title, text, steps, copy, windows }, next) {
    const el = h('div'), card = h('div', 'gpc'), row = h('div', 'gpc-row'), items = [];
    card.innerHTML = `<h1>${title}</h1><p>${text}</p><ol>${steps.map(step => `<li>${step}</li>`).join('')}</ol>`;
    const button = (label, activate) => {
      const b = h('div', 'gpc-b', label);
      row.appendChild(b);
      items.push({ el: b, activate: () => activate(b) });
    };
    if (copy) button('Copy the address', b => copyTo(copy, b));
    if (windows) button('Open Windows settings', openWindows);
    button('Continue', next);
    button('Don’t show again', () => {
      kept.set(QUIET, '1');
      next();
    });
    card.appendChild(row);
    el.appendChild(card);
    el.appendChild(foot([['&#8592;&#8594;', 'Select'], ['ENTER', 'Confirm']]));
    return { el, items, nav: 'h', focus: 0, back: next };
  }
  function openWindows() {
    const link = document.createElement('a');
    link.href = WINDOWS_PAGE;
    link.click();
  }
  async function copyTo(address, button) {
    button.textContent = await F1.U.copyText(address) ? 'Copied' : 'Type it in instead';
  }

  F1.GpuCard = { chip, kindOf, shortName, notice, screen };
})(typeof window !== 'undefined' ? window : globalThis);
