// Small safe Markdown renderer: all input is escaped before any tag is added.
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const KEYWORDS = 'const|let|var|function|return|if|else|for|while|class|extends|new|import|from|export|default|async|await|try|catch|throw|def|self|None|True|False|true|false|null|undefined|public|private|static|void|int|type|interface|select|insert|update|delete|where|create|table';
const TOKENS = new RegExp(`(\\/\\*[\\s\\S]*?\\*\\/|<!--[\\s\\S]*?-->|(?<![:\\\\])\\/\\/[^\\n]*|(?<=^|\\s)#\\s[^\\n]*)|("(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|\\b(${KEYWORDS})\\b|\\b(\\d+(?:\\.\\d+)?)\\b`, 'gm');
export function highlight(code) {
  let out = '', last = 0;
  for (const m of code.matchAll(TOKENS)) {
    const cls = m[1] ? 'c' : m[2] ? 's' : m[3] ? 'k' : 'n';
    out += esc(code.slice(last, m.index)) + `<span class="tok-${cls}">${esc(m[0])}</span>`;
    last = m.index + m[0].length;
  }
  return out + esc(code.slice(last));
}

function inline(s) {
  const codes = [];
  s = esc(s).replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
}

export function markdown(src) {
  const lines = String(src).replace(/\u0000/g, '').split('\n');
  let html = '', list = null;
  const close = () => { if (list) { html += `</${list}>`; list = null; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s*(```+)\s*(.*)$/);
    if (fence) {
      close();
      const code = [];
      while (++i < lines.length && lines[i].trim() !== fence[1]) code.push(lines[i]);
      html += `<div class="codebox"><header><span>${esc(fence[2] || 'code')}</span><button type="button" class="btn small" data-copy>Copy</button></header><pre><code>${highlight(code.join('\n'))}</code></pre></div>`;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      close();
      const rows = [];
      for (; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) if (!/^[\s|:-]+$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split('|'));
      i--;
      html += '<table>' + rows.map((r) => '<tr>' + r.map((c) => `<td>${inline(c.trim())}</td>`).join('') + '</tr>').join('') + '</table>';
      continue;
    }
    const li = line.match(/^\s*(?:([-*])|\d+\.)\s+(.*)$/);
    const hd = line.match(/^(#{1,4})\s+(.*)$/);
    if (li) {
      const kind = li[1] ? 'ul' : 'ol';
      if (list !== kind) { close(); list = kind; html += `<${kind}>`; }
      html += `<li>${inline(li[2])}</li>`;
    } else if (hd) { close(); html += `<h3>${inline(hd[2])}</h3>`; }
    else if (line.trim()) { close(); html += `<p>${inline(line)}</p>`; }
    else close();
  }
  close();
  return html;
}

export function mdNode(text) {
  const el = document.createElement('div');
  el.className = 'md';
  el.innerHTML = markdown(text);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy]');
    if (b) navigator.clipboard.writeText(b.closest('.codebox').querySelector('code').textContent).then(() => { b.textContent = 'Copied'; });
  });
  return el;
}
