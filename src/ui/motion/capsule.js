const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// 用 offset 度量而非 getBoundingClientRect：后者会被祖先的 FLIP 缩放污染，
// 抽屉入场动画期间量到的标签尺寸是错的。
function offsetIn(el, container) {
  let x = 0;
  let y = 0;
  let node = el;
  while (node && node !== container) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

function liveTransform(el) {
  const t = getComputedStyle(el).transform;
  const m = t && t !== 'none' && t.match(/matrix\(([^)]+)\)/);
  if (!m) return { tx: 0, ty: 0, sx: 1, sy: 1 };
  const [a, , , d, e, f] = m[1].split(',').map(Number);
  return { tx: e, ty: f, sx: a || 1, sy: d || 1 };
}

export function createCapsule(indicator, container) {
  let current = null;
  let anim = null;
  let settle = null;

  const setT = (x, y, sx, sy) => {
    indicator.style.transform = `translate(${x}px, ${y}px) scale(${sx}, ${sy})`;
  };

  // fill:forwards 的动画会持续覆盖内联 transform，必须摘掉 handler 再 cancel，
  // 否则动画既不释放、又把兜底写好的落位值压住。
  function stopAnim() {
    if (!anim) return;
    const a = anim;
    anim = null;
    a.onfinish = null;
    a.oncancel = null;
    a.cancel();
  }

  function place(target, animate = true) {
    if (!target || !container.contains(target)) return;
    const live = liveTransform(indicator);
    const to = offsetIn(target, container);
    const prev = current;

    clearTimeout(settle);
    stopAnim();

    // 尺寸立即落定，形变全部交给 transform，不动 layout
    indicator.style.width = `${to.w}px`;
    indicator.style.height = `${to.h}px`;

    if (!animate || reduced() || !prev) {
      setT(to.x, to.y, 1, 1);
      current = to;
      return;
    }

    // 宽度已换成新值，用 scale 补偿回旧的视觉宽度，保证续接不跳变
    const sx0 = (live.sx * prev.w) / (to.w || 1);
    const sy0 = (live.sy * prev.h) / (to.h || 1);
    const dx = to.x - live.tx;
    const dy = to.y - live.ty;

    const land = () => {
      clearTimeout(settle);
      setT(to.x, to.y, 1, 1);
      stopAnim();
    };

    setT(live.tx, live.ty, sx0, sy0);
    anim = indicator.animate([
      { transform: `translate(${live.tx}px, ${live.ty}px) scale(${sx0}, ${sy0})` },
      { transform: `translate(${live.tx + dx * 0.55}px, ${live.ty + dy * 0.55}px) scale(1.18, 0.92)`, offset: 0.55 },
      { transform: `translate(${to.x}px, ${to.y}px) scale(1, 1)` },
    ], { duration: 420, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)', fill: 'forwards' });

    anim.onfinish = land;
    // 页面不可见时动画不推进，onfinish 可能永不触发；兜底保证指示器与选中项同步
    settle = setTimeout(land, 480);
    current = to;
  }

  return { place };
}