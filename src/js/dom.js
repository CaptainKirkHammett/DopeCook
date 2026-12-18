// Tiny DOM helper: el('p', { class: 'x' }, 'text', childEl)
// Builds elements without innerHTML, so user text is always safe.

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, value);
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** Replaces a container's content. Skips false/null/undefined/'' so `cond && el(...)` is safe. */
export function render(container, ...nodes) {
  container.replaceChildren(...nodes.flat().filter((n) => n !== false && n !== null && n !== undefined && n !== ''));
}
