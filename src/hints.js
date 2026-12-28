import { isCritical } from './domain.js';

/** Подсказка бухгалтеру. Только предложение: привязывает человек. */
const HINTS = [
  ['PROXY SELLER', 'Proxy-Seller', 'proxy'], ['RUNWAY', 'Runway', 'ai'], ['DIGITALOCEAN', 'DigitalOcean', 'hosting'], ['NOTION', 'Notion', 'office'],
  ['MULTILOGIN', 'Multilogin', 'tracker'], ['ADSPY', 'AdSpy', 'spy'], ['ADHEART', 'AdHeart', 'spy'], ['MIDJOURNEY', 'Midjourney', 'ai'],
  ['FREEPIK', 'Freepik', 'design'], ['ENVATO', 'Envato', 'design'], ['CAPCUT', 'CapCut Pro', 'design'],
  ['OCTOBROWSER', 'Octo Browser', 'tracker'], ['ADSPOWER', 'AdsPower', 'tracker'], ['PROXYLINE', 'Proxyline', 'proxy'],
  ['SMSPVA', 'SMSPVA', 'proxy'], ['NAMECHEAP', 'Namecheap', 'hosting'], ['GODADDY', 'GoDaddy', 'hosting'], ['VULTR', 'Vultr', 'hosting'],
  ['OVH', 'OVH', 'hosting'], ['ONESIGNAL', 'OneSignal', 'dev'], ['ANSTREX', 'Anstrex', 'spy'],
  ['SPYPUSH', 'SpyPush', 'spy'], ['CANVA', 'Canva', 'design'], ['KLING', 'Kling', 'ai'], ['CLAUDE', 'Claude', 'ai'], ['MIRO', 'Miro', 'office'],
  ['LOOM', 'Loom', 'office'], ['CALENDLY', 'Calendly', 'office'], ['TELEGRAM', 'Telegram Premium', 'office'], ['HH EMPLOYER', 'hh.ru', 'office'],
  ['MAILGUN', 'Mailgun', 'hosting'], ['SUNO', 'Suno', 'ai'],
];
export const hint = key => {
  const h = HINTS.find(([word]) => ` ${key} `.includes(` ${word} `));
  return h ? { name: h[1], critical: isCritical(h[2], 'team') } : null;
};
