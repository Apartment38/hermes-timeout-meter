// HOST-AGENT FIXTURE — not the real src/ui.js.
// Minimal contract-shaped components so the bundle can load before the ui
// agent's file lands. Never read when src/ui.js exists.

const WT_UI = (() => {
  function create(deps) {
    const d = deps || {};
    const jsx = typeof d.jsx === 'function' ? d.jsx : (type, props) => ({ type, props: props || {} });
    const CORE = d.CORE || {};

    function SettingsPage(props) {
      const settings = (props && props.settings) || {};
      const setSettings = (props && props.setSettings) || (() => {});
      const slots = Array.isArray(settings.slots) ? settings.slots : [];
      const row = (label, key, value) =>
        jsx('label', {
          key: key,
          'data-setting': key,
          children: [
            jsx('span', { key: 'label', children: label }),
            jsx('input', {
              key: 'input',
              type: 'checkbox',
              checked: !!value,
              onChange: () => setSettings({ [key]: !settings[key] }),
            }),
          ],
        });
      return jsx('div', {
        className: 'wt-settings',
        children: [
          row('Chat chip', 'chatChip', settings.chatChip),
          row('Send ring', 'sendRing', settings.sendRing),
          jsx('div', {
            key: 'slots',
            className: 'wt-slots',
            children: slots.map((slot, i) => jsx('span', { key: 'slot-' + i, 'data-slot': i, children: String(slot) })),
          }),
          jsx('button', {
            key: 'preview',
            type: 'button',
            onClick: () => (props && props.preview ? props.preview(30) : null),
            children: 'Test 15s wait',
          }),
        ],
      });
    }

    function ChatChip(props) {
      const model = (props && props.model) || null;
      if (!model) return null;
      return jsx('div', {
        className: 'wt-chip',
        'data-tone': model.tone,
        children: [
          jsx('span', { key: 'title', className: 'wt-chip-title', children: model.title }),
          jsx('span', { key: 'detail', className: 'wt-chip-detail', children: model.detail }),
          jsx('span', { key: 'time', className: 'wt-chip-time', children: model.time }),
          jsx('button', {
            key: 'dismiss',
            type: 'button',
            onClick: () => model.onDismiss && model.onDismiss(),
            children: '×',
          }),
        ],
      });
    }

    function SendRing(props) {
      const model = (props && props.model) || null;
      if (!model) return null;
      return jsx('span', { className: 'wt-send-ring', 'data-fraction': String(model.fraction) });
    }

    function STYLE() {
      // Constant markup only — never user or settings data, so dangerouslySetInnerHTML is safe here.
      return jsx('style', { dangerouslySetInnerHTML: { __html: '.wt-chip{transition:stroke 600ms ease}' } });
    }

    return { SettingsPage, ChatChip, SendRing, STYLE, CORE };
  }

  return { create: create };
})();

export default WT_UI;
