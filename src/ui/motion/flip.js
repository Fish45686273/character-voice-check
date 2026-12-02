const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// FLIP：从触发元素原位展开，关闭时精确沿原路返回同一个 rect。
export function createFlipDrawer({ drawer, panel, scrim }) {
  let origin = null;
  let lastFocus = null;
  let open = false;

  function show(trigger, render) {
    lastFocus = trigger ?? document.activeElement;
    origin = trigger?.getBoundingClientRect() ?? null;
    render(panel);

    drawer.dataset.open = 'true';
    drawer.setAttribute('aria-hidden', 'false');
    scrim.dataset.open = 'true';
    open = true;

    const target = panel.getBoundingClientRect();
    if (!reduced() && origin && origin.width) {
      const sx = origin.width / target.width;
      const sy = origin.height / target.height;
      const dx = origin.left - target.left;
      const dy = origin.top - target.top;
      panel.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0.4 },
        { transform: 'translate(0,0) scale(1,1)', opacity: 1 },
      ], { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    }

    const focusable = panel.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    focusable?.focus();
  }

  function hide() {
    if (!open) return;
    open = false;
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      clearTimeout(fallback);
      drawer.dataset.open = 'false';
      drawer.setAttribute('aria-hidden', 'true');
      scrim.dataset.open = 'false';
      panel.replaceChildren();
      lastFocus?.focus?.();
    };

    const target = panel.getBoundingClientRect();
    // 页面不可见时动画会被节流，onfinish 可能永不触发；超时兜底保证一定收起
    const fallback = setTimeout(done, 420);

    if (!reduced() && origin && origin.width && target.width) {
      const sx = origin.width / target.width;
      const sy = origin.height / target.height;
      const dx = origin.left - target.left;
      const dy = origin.top - target.top;
      const a = panel.animate([
        { transform: 'translate(0,0) scale(1,1)', opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0.3 },
      ], { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
      a.onfinish = done;
      a.oncancel = done;
      scrim.dataset.open = 'false';
    } else {
      done();
    }
  }

  scrim.addEventListener('click', hide);
  drawer.addEventListener('click', (e) => { if (e.target === drawer) hide(); });
  document.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); hide(); return; }
    if (e.key !== 'Tab') return;
    const items = [...panel.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.disabled && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  return { show, hide, isOpen: () => open };
}