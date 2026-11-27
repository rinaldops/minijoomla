const MAX_DECODE_PASSES = 8;

function decodePath(value) {
  let decoded = value;
  for (let pass = 0; pass < MAX_DECODE_PASSES; pass += 1) {
    let next;
    try { next = decodeURIComponent(decoded); } catch { return null; }
    if (next === decoded) return decoded;
    decoded = next;
  }
  return /%[\da-f]{2}/i.test(decoded) ? null : decoded;
}

/** Return a canonical same-web server-relative URL, or null if unsafe/outside web. */
export function canonicalServerRelativeUrl(value, webUrl = '/') {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return null;
  const decoded = decodePath(value);
  const decodedWeb = decodePath(typeof webUrl === 'string' ? webUrl : '');
  if (!decoded || !decodedWeb || !decodedWeb.startsWith('/') || decodedWeb.startsWith('//')) return null;
  if (/[\\?#\u0000-\u0020\u007f]/.test(decoded) || /[\\?#\u0000-\u0020\u007f]/.test(decodedWeb)) return null;
  // Barras e barras invertidas codificadas (%2F, %5C, em qualquer camada de
  // codificação) não são normalizadas para separadores: são recusadas, para a
  // URL canônica representar exatamente o pathname que o navegador usaria.
  for (const initial of [value, decoded]) {
    let pass = initial;
    for (;;) {
      if (/%(?:2f|5c)/i.test(pass)) return null;
      let next;
      try { next = decodeURIComponent(pass); } catch { break; }
      if (next === pass) break;
      pass = next;
    }
  }
  if (decoded.includes('//') || decodedWeb.includes('//')) return null;
  if (decoded.split('/').some((part) => part === '.' || part === '..') || decodedWeb.split('/').some((part) => part === '.' || part === '..')) return null;
  const normalizedPath = new URL(decoded, 'https://minijoomla.invalid').pathname;
  const normalizedWeb = new URL(decodedWeb, 'https://minijoomla.invalid').pathname.replace(/\/$/, '') || '/';
  if (normalizedPath !== decoded || normalizedWeb !== decodedWeb.replace(/\/$/, '') && normalizedWeb !== '/') return null;
  if (normalizedWeb !== '/' && normalizedPath !== normalizedWeb && !normalizedPath.startsWith(`${normalizedWeb}/`)) return null;
  return normalizedPath;
}
