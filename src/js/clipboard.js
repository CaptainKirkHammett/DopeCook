// Copy text to the clipboard. Uses the modern API, with a fallback for older phones.

const escapeHtml = (s) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

/**
 * Copies a list, one item per line. Puts both plain text (CRLF line endings, which more apps
 * split on) and HTML (one <div> per item) on the clipboard, so apps like Google Keep
 * keep the lines apart.
 */
export async function copyLines(lines) {
  const text = lines.join('\r\n');
  const html = lines.map((l) => `<div>${escapeHtml(l)}</div>`).join('');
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
