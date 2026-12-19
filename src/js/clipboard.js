// Copy text to the clipboard.

const escapeHtml = (s) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

/**
 * Copies a list exactly the way a browser copies a selected list on a web page:
 * a real <ul><li> list is built off-screen, selected and copied. Apps like Google Keep
 * then paste each item as its own checklist item.
 * Must be called straight from a tap (no await before it), or browsers refuse to copy.
 */
export async function copyLines(lines) {
  if (copyAsSelection(lines)) return true;
  // Fallback: put the same list on the clipboard through the Clipboard API.
  const text = lines.join('\n');
  const html = `<ul>${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>`;
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' })
      })]);
      return true;
    }
  } catch { /* fall back to plain text */ }
  return copyText(text);
}

/** Selects an off-screen <ul> of the lines and runs the browser's own copy. */
function copyAsSelection(lines) {
  let wrap = null;
  try {
    // The wrapper is moved off-screen; the list itself stays plain so no positioning gets copied.
    wrap = document.createElement('div');
    wrap.className = 'copy-source';
    const list = document.createElement('ul');
    for (const line of lines) {
      const li = document.createElement('li');
      li.textContent = line;
      list.append(li);
    }
    wrap.append(list);
    document.body.append(wrap);
    const range = document.createRange();
    range.selectNodeContents(list);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const ok = document.execCommand('copy');
    selection.removeAllRanges();
    return ok;
  } catch {
    return false;
  } finally {
    wrap?.remove();
  }
}

export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall back below */ }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.className = 'visually-hidden';
    document.body.append(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
