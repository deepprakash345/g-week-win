export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([k, v]) => {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== false && v !== undefined) node.setAttribute(k, v === true ? '' : v);
  });
  children.flat().forEach((c) => {
    if (c !== null && c !== undefined && c !== false) {
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
  });
  return node;
}

export function errorMessage(e) {
  if (e?.status === 401) return 'Your session expired. Reload and sign in again.';
  if (e?.status === 403) return 'You do not have write access to this site.';
  if (e?.status === 404) return e.message || 'Not found.';
  return e?.message || 'Something went wrong.';
}
