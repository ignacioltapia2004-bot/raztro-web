export const SOCIAL = {
  instagram: { label: 'Instagram', host: 'instagram.com' },
  tiktok: { label: 'TikTok', host: 'tiktok.com' },
  website: { label: 'Sitio web' },
};

export function profileLink(kind, raw) {
  if (!Object.hasOwn(SOCIAL,kind) || typeof raw !== 'string') return '';
  const value = raw.trim();
  if (!value || value.length > 200) return '';
  const social = SOCIAL[kind];
  const handle = value.match(/^@([a-z0-9._]{1,30})$/i);
  if (handle && social.host) {
    return 'https://www.' + social.host + '/' + (kind === 'tiktok' ? '@' : '') + handle[1];
  }
  const withScheme = /^[\w.-]+\.[a-z]{2,}(?:[/?#]|$)/i.test(value) ? 'https://' + value : value;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'https:' || !url.hostname.includes('.') || url.username || url.password) return '';
    if (social.host && ![social.host,'www.' + social.host,'m.' + social.host,'vm.' + social.host,'vt.' + social.host].includes(url.hostname)) return '';
    return url.href;
  } catch {
    return '';
  }
}

export function readAvatar(value) {
  return typeof value === 'string' && value.length < 160_000
    && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value) ? value : '';
}

export async function prepareAvatar(file) {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml' || file.size > 15 * 1024 ** 2) {
    throw new Error('Elige una foto de hasta 15 MB.');
  }
  // Safari supplies an image file from the system picker. Decode locally and flatten to JPEG.
  const src = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = src;
    await image.decode();
    const size = Math.min(image.naturalWidth,image.naturalHeight);
    if (!size) throw new Error('La foto no se pudo abrir.');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 224;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1e211c';
    ctx.fillRect(0,0,224,224);
    ctx.drawImage(image,(image.naturalWidth-size)/2,(image.naturalHeight-size)/2,size,size,0,0,224,224);
    const photo = readAvatar(canvas.toDataURL('image/jpeg',.82));
    if (!photo) throw new Error('La foto es demasiado grande.');
    return photo;
  } finally {
    URL.revokeObjectURL(src);
  }
}

export function authFeedback(error) {
  const message=String(error?.message ?? error ?? '').toLowerCase();
  if (/rate.?limit|too many requests|email rate limit/.test(message)) {
    return 'Llegaron demasiados intentos seguidos. Espera unos minutos antes de volver a probar.';
  }
  if (/invalid login credentials|invalid credentials/.test(message)) {
    return 'El correo o la contraseña no coinciden. Revísalos o recupera tu contraseña.';
  }
  if (/email not confirmed/.test(message)) {
    return 'Confirma tu correo desde el mensaje que te enviamos y luego inicia sesión.';
  }
  if (/user already registered/.test(message)) {
    return 'Ese correo ya tiene una cuenta. Inicia sesión o recupera la contraseña.';
  }
  if (/invalid jwt|jwt expired|session.*expired/.test(message)) {
    return 'Tu sesión caducó. Vuelve a iniciar sesión para sincronizar.';
  }
  return error?.message || 'No se pudo completar la solicitud. Inténtalo de nuevo.';
}

export function passwordValidation(password,confirmation) {
  if (typeof password!=='string' || password.length<6) return 'La contraseña debe tener al menos 6 caracteres.';
  if (confirmation!==undefined && password!==confirmation) return 'Las contraseñas no coinciden.';
  return '';
}
