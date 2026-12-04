// memberclub 共用功能
import { auth, db } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  doc, getDoc, setDoc, collection, collectionGroup, query, where, getDocs, orderBy, limit,
  onSnapshot, updateDoc, serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";
import { t, tn, applyI18n, langSwitchHTML, bindLangSwitch, settingsHTML, bindSettings, translateReason, lang, soundOn, playChime, CHIME_KEY } from "./i18n.js";
import { bellEvents as nmBellEvents, reportCardSource } from "./newmember.js";   // 🎉 新会员奖励 · 📊 新人卡来源
import { ft } from "./feed-i18n.js";

export { t, tn, applyI18n, translateReason, lang } from "./i18n.js";

// ---------- 单号格式规则（必须和 Google 表格同步脚本的 MS_PLATFORMS 一致） ----------
export const PLATFORMS = [
  { platform: "tiktok", label: "TikTok", test: /^5\d{17}$/ },
  { platform: "shopee", label: "Shopee", test: /^\d{6}[0-9A-Z]{8}$/ },
];

export function normalizeOrderNo(s) {
  return String(s || "").replace(/\s/g, "").toUpperCase();
}

export function normalizeUsername(s) {
  return String(s || "").trim().replace(/^@/, "").toLowerCase();
}

export function detectPlatform(orderNo) {
  const rule = PLATFORMS.find(p => p.test.test(orderNo));
  return rule ? rule.platform : null;
}

export function platformLabel(p) {
  const rule = PLATFORMS.find(x => x.platform === p);
  return rule ? rule.label : p;
}

export function platformTag(p) {
  return `<span class="tag tag-${esc(p)}">${esc(platformLabel(p))}</span>`;
}

// ---------- 手机号码：统一存成国际格式 +60123456789 ----------
export function normalizePhone(s) {
  let d = String(s || "").trim();
  if (d.startsWith("+")) return "+" + d.slice(1).replace(/\D/g, "");
  d = d.replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("60")) return "+" + d;     // 60123456789
  if (d.startsWith("0")) return "+60" + d.slice(1); // 0123456789
  if (d.startsWith("1")) return "+60" + d;    // 123456789
  return "+" + d;
}

export function isValidPhone(p) {
  if (p.startsWith("+60")) return /^\+601\d{8,9}$/.test(p); // 马来西亚手机
  return /^\+[1-9]\d{7,14}$/.test(p);                        // 其他国家
}

// ---------- 会员等级（必须和 Google 表格同步脚本的 MS_TIERS 一致；名称在 i18n.js） ----------
export const TIERS = [
  { id: "mochii",  icon: "",   minSpend: 0,    multiplier: 1,   birthday: 88  },  // 图标用 member.jpg，见 tierIconHTML
  { id: "silver",  icon: "🥈", minSpend: 300,  multiplier: 1.2, birthday: 128 },
  { id: "gold",    icon: "🥇", minSpend: 800,  multiplier: 1.5, birthday: 188 },
  { id: "diamond", icon: "💎", minSpend: 2000, multiplier: 2,   birthday: 288 },
  { id: "black",   icon: "♛", minSpend: null, multiplier: 2,   birthday: 888, invite: true },  // 邀请制：后台「会员详情」开通
];
// 保级规则（必须和 Google 表格同步脚本的 MS_TIER_VALID_MONTHS / MS_TIER_KEEP_RATIO 一致）
export let TIER_VALID_MONTHS = 12;
export let TIER_KEEP_RATIO = 0.5;
// ⚙️ 后台「会员等级」改过的门槛、倍数、生日积分（存在 settings/perks.tiers，跟福利设定一起读，不多花读取次数）
function applyTierCfg(cfg) {
  const tc = cfg && cfg.tiers;
  if (tc && typeof tc === "object") TIERS.forEach(tr => {
    const c = tc[tr.id];
    if (!c) return;
    if (!tr.invite && typeof c.minSpend === "number" && c.minSpend >= 0) tr.minSpend = c.minSpend;
    if (typeof c.multiplier === "number" && c.multiplier > 0) tr.multiplier = c.multiplier;
    if (typeof c.birthday === "number" && c.birthday >= 0) tr.birthday = c.birthday;
  });
  const r = cfg && cfg.tierRules;
  if (r && typeof r.validMonths === "number" && r.validMonths > 0) TIER_VALID_MONTHS = r.validMonths;
  if (r && typeof r.keepRatio === "number" && r.keepRatio > 0 && r.keepRatio <= 1) TIER_KEEP_RATIO = r.keepRatio;
}
export const TIER_REMIND_DAYS = 30;   // 到期前几天开始提醒
export const tierById = id => TIERS.find(x => x.id === id) || TIERS[0];

// 🖤 Black Elite 的黑金皇冠（SVG，跟着文字大小）
export const BLACK_CROWN = `<svg class="crown-bk" viewBox="0 0 24 24" width="1.1em" height="1.1em" aria-hidden="true"><path d="M3 8.5l4.6 4.2L12 5.5l4.4 7.2L21 8.5 19 18H5z" fill="#141414" stroke="#d4af37" stroke-width="1.6" stroke-linejoin="round"/><rect x="5" y="18.6" width="14" height="2.4" rx="1" fill="#d4af37"/><circle cx="3" cy="8" r="1.5" fill="#f3d27a"/><circle cx="12" cy="4.6" r="1.5" fill="#f3d27a"/><circle cx="21" cy="8" r="1.5" fill="#f3d27a"/><circle cx="12" cy="13.4" r="1.5" fill="#d4af37"/></svg>`;
// 等级图标：Mochii 会员用会员俱乐部 logo，Black Elite 用黑金皇冠，其他等级用 emoji
export function tierIconHTML(tier) {
  return tier.id === "mochii" ? `<img class="tier-logo" src="img/member.jpg" alt="">`
    : tier.id === "black" ? BLACK_CROWN
    : tier.icon;
}
export function tierLabel(tier) {
  return t("tier." + tier.id);
}

// 目前等级、下一级、还差多少；保级：有效期、还差多少才能保住、历史最高
export function tierProgress(member) {
  const spend = Number(member.spend12m || 0);
  const idx = Math.max(0, TIERS.findIndex(x => x.id === member.tier));
  const tier = TIERS[idx];
  const next = tier.invite ? null : (TIERS[idx + 1] && !TIERS[idx + 1].invite ? TIERS[idx + 1] : null);
  const need = next ? Math.max(0, next.minSpend - spend) : 0;
  const pct = next ? Math.min(100, Math.round(((spend - tier.minSpend) / (next.minSpend - tier.minSpend)) * 100)) : 100;
  const expires = toDate(member.tierExpires);
  const canKeep = !tier.invite && tier.id !== "mochii" && !!expires;   // 会降级的等级才有保级
  const keepAt = canKeep ? tier.minSpend * TIER_KEEP_RATIO : 0;
  const keepNeed = canKeep ? Math.max(0, keepAt - spend) : 0;
  const best = tierById(member.bestTier || tier.id);
  const bestHigher = TIERS.indexOf(best) > idx;
  return { tier, next, spend, need, pct: Math.max(0, pct), expires, canKeep, keepAt, keepNeed, best, bestHigher };
}

// ---------- 商城分类：后台「奖品管理 › 商城分类」可自订（settings/shop），没设定过就用预设 ----------
export const DEFAULT_SHOP_CATS = [
  { id: "coupon",   icon: "🎫", zh: "优惠券",   en: "Coupons",        ms: "Kupon" },
  { id: "bracelet", icon: "📿", zh: "手链",     en: "Bracelets",      ms: "Gelang" },
  { id: "blindbox", icon: "🎁", zh: "盲盒",     en: "Blind boxes",    ms: "Kotak misteri" },
  { id: "figure",   icon: "🧸", zh: "公仔玩具", en: "Figures & toys", ms: "Figura & mainan" },
  { id: "other",    icon: "✨", zh: "其他",     en: "Others",         ms: "Lain-lain" },
];
export async function loadShopCats() {
  try {
    const snap = await getDoc(doc(db, "settings", "shop"));
    const list = snap.exists() && snap.data().categories;
    if (Array.isArray(list) && list.length) return list;
  } catch (e) { console.warn("shop cats", e); }
  return DEFAULT_SHOP_CATS;
}
export function catOf(r, cats = DEFAULT_SHOP_CATS) {
  if (r.category && cats.some(c => c.id === r.category)) return r.category;
  if (r.type === "coupon" && cats.some(c => c.id === "coupon")) return "coupon";
  if (cats.some(c => c.id === "other")) return "other";
  return cats[0] ? cats[0].id : "";
}
export function catName(c) {
  return (c && (c[lang] || c.zh || c.en)) || "";
}

// 把图片缩到最长边 max 像素，转成小档案（会员上传签收照片用）
export function compressImage(file, max = 720) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      let url = c.toDataURL("image/webp", 0.8);
      if (!url.startsWith("data:image/webp")) url = c.toDataURL("image/jpeg", 0.82);
      URL.revokeObjectURL(img.src);
      resolve(url);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

// ---------- 📦 实体奖品：收货地址、运输公司、进度 ----------
// 🏆 中奖奖品（和 Apps Script prize-watch.gs、后台 prizes.html 一致）
export const PRIZE_CLAIM_DAYS = 30;          // 中奖后几天内要领取（后台没设定期限时用）
export const PRIZE_AUTO_COMPLETE_DAYS = 7;   // 发货后几天自动完成（2026-12-04：14 → 7）
export const PRIZE_REMIND_DAYS = 7;          // 期限前几天提醒
export function prizeDeadline(p) {
  const end = toDate(p.expiresAt);
  if (end) return end;
  const c = toDate(p.createdAt);
  if (!c) return null;
  const d = new Date(c); d.setDate(d.getDate() + PRIZE_CLAIM_DAYS); d.setHours(23, 59, 59, 0);
  return d;
}
export const AUTO_COMPLETE_DAYS = 7;    // 发货后几天没确认就自动完成（和后端 points.js 一致；2026-12-04：14 → 7）
export const MY_STATES = [
  "Johor", "Kedah", "Kelantan", "Melaka", "Negeri Sembilan", "Pahang", "Perak", "Perlis",
  "Pulau Pinang", "Sabah", "Sarawak", "Selangor", "Terengganu",
  "W.P. Kuala Lumpur", "W.P. Labuan", "W.P. Putrajaya",
];
export const MAX_ADDRESSES = 5;

// 各州属的城市（选了州属才出现；找不到可以选「其他」自己填）
export const MY_CITIES = {
  "Johor": ["Johor Bahru", "Iskandar Puteri", "Skudai", "Pasir Gudang", "Masai", "Ulu Tiram", "Senai", "Kulai", "Kota Tinggi", "Pontian", "Batu Pahat", "Muar", "Tangkak", "Kluang", "Simpang Renggam", "Yong Peng", "Segamat", "Labis", "Mersing", "Pagoh"],
  "Kedah": ["Alor Setar", "Sungai Petani", "Kulim", "Langkawi", "Jitra", "Gurun", "Baling", "Pendang", "Yan", "Kuala Kedah", "Pokok Sena", "Bandar Baharu"],
  "Kelantan": ["Kota Bharu", "Pasir Mas", "Tumpat", "Tanah Merah", "Machang", "Kuala Krai", "Gua Musang", "Pasir Puteh", "Bachok", "Jeli"],
  "Melaka": ["Melaka", "Ayer Keroh", "Batu Berendam", "Bukit Beruang", "Alor Gajah", "Masjid Tanah", "Jasin", "Merlimau"],
  "Negeri Sembilan": ["Seremban", "Nilai", "Port Dickson", "Mantin", "Rembau", "Kuala Pilah", "Tampin", "Bahau", "Gemas"],
  "Pahang": ["Kuantan", "Temerloh", "Mentakab", "Bentong", "Raub", "Jerantut", "Pekan", "Kuala Lipis", "Maran", "Rompin", "Cameron Highlands", "Genting Highlands"],
  "Perak": ["Ipoh", "Taiping", "Teluk Intan", "Sitiawan", "Lumut", "Manjung", "Kampar", "Batu Gajah", "Kuala Kangsar", "Seri Iskandar", "Tapah", "Tanjung Malim", "Slim River", "Parit Buntar", "Bagan Serai", "Gerik"],
  "Perlis": ["Kangar", "Arau", "Padang Besar", "Kuala Perlis"],
  "Pulau Pinang": ["George Town", "Air Itam", "Gelugor", "Bayan Lepas", "Balik Pulau", "Tanjung Bungah", "Butterworth", "Perai", "Seberang Jaya", "Bukit Mertajam", "Kepala Batas", "Nibong Tebal"],
  "Sabah": ["Kota Kinabalu", "Penampang", "Putatan", "Papar", "Tuaran", "Sandakan", "Tawau", "Lahad Datu", "Semporna", "Keningau", "Kudat", "Beaufort", "Ranau"],
  "Sarawak": ["Kuching", "Kota Samarahan", "Serian", "Bau", "Sri Aman", "Sibu", "Sarikei", "Kapit", "Mukah", "Bintulu", "Miri", "Limbang"],
  "Terengganu": ["Kuala Terengganu", "Kemaman", "Chukai", "Dungun", "Marang", "Kuala Berang", "Jerteh", "Besut", "Setiu"],
  "Selangor": ["Shah Alam", "Petaling Jaya", "Subang Jaya", "Puchong", "Klang", "Port Klang", "Kajang", "Bangi", "Semenyih", "Seri Kembangan", "Cyberjaya", "Sepang", "Ampang", "Cheras", "Selayang", "Batu Caves", "Rawang", "Sungai Buloh", "Kuala Selangor", "Banting", "Damansara"],
  "W.P. Kuala Lumpur": ["Kuala Lumpur"],
  "W.P. Labuan": ["Labuan"],
  "W.P. Putrajaya": ["Putrajaya"],
};

// 邮编前两位 → 州属（帮会员自动选；少数交界地区会员可以自己改）
export function stateFromPostcode(pc) {
  const n = parseInt(String(pc || "").slice(0, 2), 10);
  if (!/^\d{5}$/.test(String(pc || "")) || isNaN(n)) return "";
  if (n <= 2) return "Perlis";
  if (n <= 9) return "Kedah";
  if (n <= 14) return "Pulau Pinang";
  if (n <= 18) return "Kelantan";
  if (n <= 24) return "Terengganu";
  if (n <= 28) return "Pahang";
  if (n <= 36) return "Perak";
  if (n === 39) return "Pahang";
  if (n <= 48) return "Selangor";
  if (n <= 60) return "W.P. Kuala Lumpur";
  if (n === 62) return "W.P. Putrajaya";
  if (n <= 68) return "Selangor";
  if (n === 69) return "Pahang";
  if (n <= 73) return "Negeri Sembilan";
  if (n <= 78) return "Melaka";
  if (n <= 86) return "Johor";
  if (n === 87) return "W.P. Labuan";
  if (n <= 91) return "Sabah";
  if (n <= 98) return "Sarawak";
  return "";
}

// 检查地址；回传错误的 i18n key，没问题回传 ""
export function addressError(a) {
  if (!a.name) return "addr.errName";
  if (!isValidPhone(a.phone || "")) return "idx.phoneBad";
  if (!a.line1) return "addr.errLine";
  if (!/^\d{5}$/.test(a.postcode || "")) return "addr.errPostcode";
  if (!a.city) return "addr.errCity";
  if (!a.state) return "addr.errState";
  return "";
}
export function cleanAddress(a) {
  return {
    name: String(a.name || "").trim().slice(0, 60),
    phone: normalizePhone(a.phone),
    line1: String(a.line1 || "").trim().slice(0, 120),
    line2: String(a.line2 || "").trim().slice(0, 120),
    postcode: String(a.postcode || "").trim(),
    city: String(a.city || "").trim().slice(0, 60),
    state: String(a.state || "").trim(),
    country: "Malaysia",
  };
}
export function addressHTML(a) {
  if (!a) return "";
  return `<b>${esc(a.name)}</b> · ${esc(a.phone)}<br>${esc(a.line1)}${a.line2 ? ", " + esc(a.line2) : ""}<br>${esc(a.postcode)} ${esc(a.city)}, ${esc(a.state)}`;
}

// 兑换编号：#加上兑换 ID 前 6 码（前后台一样，方便核对）
export function redeemCode(id) {
  return "#" + String(id || "").slice(0, 6).toUpperCase();
}
export const DETAIL_COLLAPSE_DAYS = 3;   // 收货几天后，查询物流链接变灰（详情在收货后马上收起）

// 📦 实体奖品寄送方式：withOrder 随单寄送（新的预设）、separate 单独寄出（旧的兑换有地址就当单独寄出）
export function deliveryOf(r) {
  if (r.delivery === "withOrder" || r.delivery === "separate") return r.delivery;
  return r.address ? "separate" : "withOrder";
}

// 实体奖品进度：0 已申请 · 1 已通过 · 2 已发货 · 3 已签收 · 4 完成
export const GIFT_STEPS = ["pending", "approved", "shipped", "received", "completed"];
export function giftStep(r) {
  if (r.status === "completed") return 4;
  if (r.status === "shipped") return 2;
  if (r.status === "approved" || r.status === "problem") return 1;
  return 0;
}

// ---------- ⏰ 即将下架 ----------
// 回传 null（没设定）、{ ended: true }（已过时间，前台隐藏）或 { end, label }（倒数文字）
export function endState(r, now = new Date()) {
  const end = toDate(r.endAt);
  if (!end) return null;
  if (end <= now) return { ended: true, end };
  const hours = (end - now) / 3600000;
  const label = hours < 24
    ? t("shop.leftHours", { n: Math.max(1, Math.ceil(hours)) })
    : t("shop.leftDays", { n: Math.ceil(hours / 24) });
  return { ended: false, end, label };
}

// ---------- 🔒 未开放的奖品 ----------
// comingSoon=true：会员看得到但不能兑换。openAt 有填就到时间自动开放
//   openMode "date"（普通）：只显示日期；"countdown"（倒数）：24 小时内每秒倒数
// 回传 null（可以兑换）或 { label, countdown, at }
export function lockState(r, now = new Date()) {
  if (r.comingSoon !== true) return null;
  const at = toDate(r.openAt);
  if (at && at <= now) return null;
  if (!at) return { label: t("shop.lockSoon"), at: null, countdown: false };
  const p = n => String(n).padStart(2, "0");
  const day = `${at.getDate()}/${at.getMonth() + 1}`;
  if (r.openMode === "countdown") {
    const ms = at - now;
    if (ms <= 24 * 3600000) {
      const s = Math.floor(ms / 1000);
      return { label: t("shop.opensIn", { t: `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` }), at, countdown: true };
    }
    return { label: t("shop.opensOn", { d: `${day} ${p(at.getHours())}:${p(at.getMinutes())}` }), at, countdown: true };
  }
  return { label: t("shop.opensOn", { d: day }), at, countdown: false };
}
// 页面上所有 [data-lock-id] 的倒数每秒更新；时间到就叫 onOpen() 重画
let lockTimer = null;
export function startLockTicker(getReward, onOpen) {
  clearInterval(lockTimer);
  lockTimer = setInterval(() => {
    let opened = false;
    document.querySelectorAll("[data-lock-id]").forEach(el => {
      const r = getReward(el.dataset.lockId);
      if (!r) return;
      const ls = lockState(r);
      if (!ls) { opened = true; return; }
      const lb = el.querySelector(".lock-label");
      if (lb && lb.textContent !== ls.label) lb.textContent = ls.label;
    });
    if (opened) onOpen();
  }, 1000);
}
export function lockOverlayHTML(r) {
  if (offShelf(r)) return `<span class="lock-overlay"><span class="lock-label">${esc(t("shop.offShelf"))}</span></span>`;
  const ls = lockState(r);
  return ls ? `<span class="lock-overlay" data-lock-id="${esc(r.id)}"><span class="lock-label">${esc(ls.label)}</span></span>` : "";
}

// ---------- ⛔ 已下架 ----------
// 下架（或下架时间到了）之后，前台显示灰色「已下架」30 天，之后自动隐藏；隐藏的奖品前台看不到
export const OFF_SHELF_DAYS = 30;
export function offSince(r, now = new Date()) {
  if (r.active === true) { const end = toDate(r.endAt); return end && end <= now ? end : null; }
  if (r.hidden === true) return null;
  return toDate(r.delistedAt);
}
export const offShelf = (r, now = new Date()) => !!offSince(r, now);
export function showInShop(r, now = new Date()) {
  if (r.active === true && !offShelf(r, now)) return true;
  const since = offSince(r, now);
  return !!since && now - since < OFF_SHELF_DAYS * 86400000;
}

// ---------- 绑定账号：每个账号的订单统计 ----------
// 回传 { "shopee_alai": { orders, spend, points, last } }；退货的订单不算
export function accountStats(orders) {
  const out = {};
  orders.forEach(o => {
    if (!o.platform || !o.username) return;
    const k = o.platform + "_" + o.username;
    const a = out[k] = out[k] || { orders: 0, spend: 0, points: 0, last: null };
    if (o.status === "refunded") return;
    a.orders++;
    a.spend += Number(o.amount || 0);
    a.points += Number(o.points || 0);
    const at = toDate(o.orderTime);
    if (at && (!a.last || at > a.last)) a.last = at;
  });
  return out;
}

// 单号只显示最后 4 码
export function maskOrderNo(no) {
  const s = String(no || "");
  return s.length > 4 ? "••••" + s.slice(-4) : s;
}

// ---------- 工具 ----------
export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

export function toDate(v) {
  if (!v) return null;
  if (typeof v.toDate === "function") return v.toDate();
  if (v instanceof Date) return v;
  if (typeof v.seconds === "number") return new Date(v.seconds * 1000);   // 从暂存读回来的时间
  return null;
}

export function fmtDate(d, withTime = false) {
  if (!d) return "-";
  const p = n => String(n).padStart(2, "0");
  let s = `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
  if (withTime) s += ` ${p(d.getHours())}:${p(d.getMinutes())}`;
  return s;
}

export function fmtMoney(n) {
  return "RM " + Number(n || 0).toFixed(2);
}

export function authErrorText(e) {
  const map = {
    "auth/invalid-credential": "auth.invalid",
    "auth/wrong-password": "auth.invalid",
    "auth/user-not-found": "auth.notFound",
    "auth/email-already-in-use": "auth.inUse",
    "auth/weak-password": "auth.weak",
    "auth/invalid-email": "auth.badEmail",
    "auth/popup-closed-by-user": "auth.popupClosed",
    "auth/popup-blocked": "auth.popupBlocked",
    "auth/cancelled-popup-request": "auth.cancelled",
    "auth/too-many-requests": "auth.tooMany",
    "auth/network-request-failed": "auth.network",
    "auth/unauthorized-domain": "auth.domain",
  };
  const key = map[e && e.code];
  return key ? t(key) : t("common.error") + (e && e.message ? e.message : e);
}

// ---------- 积分余额 ----------
// available：已生效的积分；pending：待确认；reserved：兑换审核中暂扣；spendable：现在能用来兑换的
export async function loadBalance(uid) {
  const mine = c => getDocs(query(collection(db, c), where("uid", "==", uid)));
  const [lSnap, rSnap] = await Promise.all([mine("pointsLedger"), mine("redemptions")]);
  const now = new Date();

  const ledger = lSnap.docs.map(d => d.data())
    .map(x => ({ ...x, availableAt: toDate(x.availableAt), createdAt: toDate(x.createdAt) }))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  const redemptions = rSnap.docs.map(d => ({ id: d.id, ...d.data() }))
    .map(r => ({ ...r, createdAt: toDate(r.createdAt), decidedAt: toDate(r.decidedAt) }))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  let available = 0, pending = 0, nextUnlock = null;
  ledger.forEach(x => {
    if (x.availableAt && x.availableAt > now) {
      pending += x.delta;
      if (x.delta > 0 && (!nextUnlock || x.availableAt < nextUnlock)) nextUnlock = x.availableAt;
    } else {
      available += x.delta;
    }
  });
  const reserved = redemptions.filter(r => r.status === "pending").reduce((s, r) => s + (r.cost || 0), 0);
  const expiring = expiringSoon(pointLots(ledger, reserved), now);

  return { ledger, redemptions, available, pending, reserved, spendable: available - reserved, nextUnlock, expiring };
}

// ---------- ⏳ 积分有效期（必须和 Google 表格同步脚本的 MS_EXPIRY_MONTHS / msPointLots_ 一致） ----------
export const EXPIRY_MONTHS = 12;    // 积分入账后几个月过期
export const EXPIRY_WARN_DAYS = 30; // 过期前几天开始提醒

function addMonths(d, n) {
  const x = new Date(d);
  x.setMonth(x.getMonth() + n);
  return x;
}

// 每笔积分的起算日：入账时间与可用时间较晚者（补算的旧订单从补算那天起算）
function lotStart(x) {
  const a = toDate(x.availableAt), c = toDate(x.createdAt);
  if (!a) return c;
  if (!c) return a;
  return a > c ? a : c;
}

// 还没用掉的积分批次（先进先出：兑换、扣分、过期都先扣最旧的；审核中的兑换也算已用）
// 同一张订单的加减先合并，退货不会扣到别的订单的积分
export function pointLots(ledger, reserved = 0) {
  const credits = [];
  const byOrder = {};
  let used = reserved;
  ledger.forEach(x => {
    if (x.orderNo) { (byOrder[x.orderNo] = byOrder[x.orderNo] || []).push(x); return; }
    if (x.delta > 0) credits.push({ amount: x.delta, start: lotStart(x) });
    else used -= x.delta;
  });
  Object.values(byOrder).forEach(list => {
    const net = list.reduce((s, x) => s + x.delta, 0);
    if (net > 0) {
      const starts = list.filter(x => x.delta > 0).map(lotStart).filter(Boolean);
      credits.push({ amount: net, start: starts.length ? new Date(Math.min(...starts)) : null });
    } else if (net < 0) used -= net;
  });
  credits.sort((a, b) => (a.start || 0) - (b.start || 0));
  const lots = [];
  credits.forEach(c => {
    const take = Math.min(used, c.amount);
    used -= take;
    if (c.amount - take > 0 && c.start) {
      lots.push({ amount: c.amount - take, start: c.start, expires: addMonths(c.start, EXPIRY_MONTHS) });
    }
  });
  return lots;
}

// 未来 EXPIRY_WARN_DAYS 天内过期的积分，按日期合并：[{ date, amount }]
export function expiringSoon(lots, now = new Date()) {
  const limitAt = new Date(now.getTime() + EXPIRY_WARN_DAYS * 86400000);
  const map = {};
  lots.filter(l => l.start <= now && l.expires <= limitAt).forEach(l => {
    const key = fmtDate(l.expires);
    if (!map[key]) map[key] = { date: l.expires, amount: 0 };
    map[key].amount += l.amount;
  });
  return Object.values(map).sort((a, b) => a.date - b.date);
}

// ---------- 🎁 额外福利：新会员欢迎礼 / 完善资料奖励 ----------
// 分数、开关由后台「额外福利」设定（settings/perks）；还没设定过就用这里的预设分数
// Firestore 规则的 bonusOk 也会读同一份设定
export const BONUSES = [
  { key: "welcome",   id: "welcome",          points: 50, reason: "新会员欢迎礼" },
  { key: "birthday",  id: "profile_birthday",  points: 10, reason: "完善资料：生日" },
  { key: "whatsapp",  id: "profile_whatsapp",  points: 10, reason: "完善资料：WhatsApp 通知" },
  { key: "platform2", id: "profile_platform2", points: 20, reason: "完善资料：绑定第二个平台" },
  // 🖼️ 上传自己的头像（系统头像、名字第一个字不算）：只在保存头像时检查（onSave），平常换页不多读资料
  { key: "avatar",    id: "profile_avatar",    points: 20, reason: "完善资料：上传头像", onSave: true },
];

let perkCfg = null;
export async function loadPerks(force = false) {
  if (perkCfg && !force) return perkCfg;
  try {
    const snap = await getDoc(doc(db, "settings", "perks"));
    perkCfg = snap.exists() ? snap.data() : {};
  } catch (e) { perkCfg = perkCfg || {}; }
  applyTierCfg(perkCfg);
  return perkCfg;
}
export function bonusPoints(key) {
  const b = BONUSES.find(x => x.key === key);
  const c = perkCfg && perkCfg[key];
  return c && typeof c.points === "number" ? c.points : (b ? b.points : 0);
}
export function bonusActive(key) {
  const c = perkCfg && perkCfg[key];
  return !c || c.active !== false;
}
export function activeBonuses() {
  return BONUSES.filter(b => bonusActive(b.key));
}
// 后台自订的福利（只显示说明，由客服手动发放）
export function customPerks() {
  return ((perkCfg && perkCfg.custom) || []).filter(p => p.active !== false).map(p => {
    const loc = (p.i18n && p.i18n[lang]) || {};
    return { ...p, title: loc.title || p.title || "", desc: loc.desc || p.desc || "" };
  });
}

// 检查并领取所有符合条件的奖励；回传 { done: 已领过的 key, claimed: 这次新领的 [{key, points}] }
export async function claimBonuses(uid, opts = {}) {
  await loadPerks();
  const mine = c => getDocs(query(collection(db, c), where("uid", "==", uid)));
  const [mSnap, bSnap, lSnap] = await Promise.all([getDoc(doc(db, "members", uid)), mine("bindings"), mine("pointsLedger")]);
  const member = mSnap.exists() ? mSnap.data() : {};
  const binds = bSnap.docs.map(d => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (toDate(a.createdAt) || 0) - (toDate(b.createdAt) || 0));
  const have = new Set(lSnap.docs.map(d => d.id));
  const docId = b => b.id + "_" + uid;

  const done = BONUSES.filter(b => have.has(docId(b))).map(b => b.key);
  const claimed = [];
  const internal = isInternalMember(member);
  if (!binds.length && !internal) return { done, claimed, member, binds };

  let eligible;
  if (internal) {
    // 🏷️ 内部会员：不用绑定账号
    eligible = {
      welcome: [],
      birthday: member.birthday ? [] : null,
      whatsapp: member.waOptIn === true && member.phone ? [] : null,
      platform2: [],
      avatar: [],
    };
  } else {
    const first = binds[0];
    const other = binds.find(b => b.platform !== first.platform);
    eligible = {
      welcome: [first.id],
      birthday: member.birthday ? [first.id] : null,
      whatsapp: member.waOptIn === true && member.phone ? [first.id] : null,
      platform2: other ? [first.id, other.id] : null,
      avatar: [first.id],
    };
  }
  // 🖼️ 头像：只有 opts.withAvatar（刚保存头像）才去读 Feed 资料，确认是自己上传的照片
  if (opts.withAvatar && !have.has("profile_avatar_" + uid) && eligible.avatar) {
    try {
      const f = await getDoc(doc(db, "memberFeed", uid));
      if (!(f.exists() && /^data:image\//.test(f.data().avatar || ""))) eligible.avatar = null;
    } catch (e) { eligible.avatar = null; }
  } else eligible.avatar = null;

  for (const b of activeBonuses()) {
    const pts = bonusPoints(b.key);
    if (have.has(docId(b)) || !eligible[b.key] || !(pts > 0)) continue;
    try {
      await setDoc(doc(db, "pointsLedger", docId(b)), {
        uid,
        delta: pts,
        reason: b.reason,
        orderNo: null,
        bindingIds: eligible[b.key],
        availableAt: serverTimestamp(),
        createdAt: serverTimestamp()
      });
      claimed.push({ key: b.key, points: pts });
      done.push(b.key);
    } catch (e) {
      console.warn("bonus " + b.key, e);
    }
  }
  return { done, claimed, member, binds };
}

// ---------- 📣 关注我们（会员自己按「我已关注」领取，每个平台一次） ----------
// 分数、开关、链接在后台「额外福利 → 关注我们」设定（settings/perks 的 follow_xxx）；没填链接的平台不显示
// reason 要和 Firestore 规则 followOk 一致
// 和主页 Stay Connected 一样的线条图标
export const SOCIAL_ICONS = {
  shopee: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1 12.5H6z"/><path d="M9 8V7a3 3 0 0 1 6 0v1"/><path d="M14.2 12.2c-.4-.6-1.2-.9-2.2-.9-1.2 0-2 .5-2 1.3s.7 1.1 2 1.4 2.1.6 2.1 1.5-.9 1.4-2.1 1.4c-1 0-1.9-.4-2.3-1"/></svg>',
  tiktok: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3v11.2a3.8 3.8 0 1 1-3.8-3.8"/><path d="M14 3c.2 2.5 2 4.3 4.6 4.5"/></svg>',
  instagram: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r=".6"/></svg>',
  facebook: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3.5h-2.2A3.8 3.8 0 0 0 9 7.3V10H6.5v3.5H9V21h3.5v-7.5h2.7L16 10h-3.5V7.9c0-.8.4-1.4 1.3-1.4H15z"/></svg>',
  whatsapp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5a8.5 8.5 0 0 0-7.3 12.8l-1.2 4.2 4.3-1.2A8.5 8.5 0 1 0 12 3.5z"/><path d="M9.2 8.4c-.3.5-.3 1.3.3 2.3.9 1.6 2.4 3 4 3.6.9.3 1.5.2 1.8-.2l.5-.8-1.8-1-.8.7c-.8-.3-1.9-1.4-2.3-2.3l.7-.8-.9-1.9z"/></svg>',
};
export const FOLLOWS = [
  { key: "follow_shopee",    icon: SOCIAL_ICONS.shopee, name: "Shopee",           points: 10, reason: "关注我们：Shopee" },
  { key: "follow_tiktok",    icon: SOCIAL_ICONS.tiktok, name: "TikTok",           points: 10, reason: "关注我们：TikTok" },
  { key: "follow_instagram", icon: SOCIAL_ICONS.instagram, name: "Instagram",        points: 10, reason: "关注我们：Instagram" },
  { key: "follow_facebook",  icon: SOCIAL_ICONS.facebook, name: "Facebook",         points: 10, reason: "关注我们：Facebook" },
  { key: "follow_whatsapp",  icon: SOCIAL_ICONS.whatsapp, name: "WhatsApp", points: 10, reason: "关注我们：WhatsApp Channel" },
];
export function followList() {
  return FOLLOWS.map(f => {
    const c = (perkCfg && perkCfg[f.key]) || {};
    const link = /^https:\/\//i.test(c.link || "") ? c.link : "";
    return { ...f, link, points: typeof c.points === "number" ? c.points : f.points };
  }).filter(f => f.link && bonusActive(f.key) && f.points > 0);
}
// 领取：内部会员不用绑定；一般会员要有至少一个绑定账号（bindingIds 放第一个绑定）
export async function claimFollow(uid, key, bindingId) {
  const f = followList().find(x => x.key === key);
  if (!f) throw new Error("off");
  await setDoc(doc(db, "pointsLedger", key + "_" + uid), {
    uid,
    delta: f.points,
    reason: f.reason,
    orderNo: null,
    bindingIds: bindingId ? [bindingId] : [],
    availableAt: serverTimestamp(),
    createdAt: serverTimestamp()
  });
  return f.points;
}

// 🏷️ 内部会员（店主在后台标记，员工 / 测试用）
export function isInternalMember(m) {
  return !!(m && m.internal && m.internal.on === true);
}

// 领到奖励时跳出提示
export function toastBonuses(claimed) {
  claimed.forEach((c, i) => setTimeout(() => toast("🎉 " + t("bonus.toast", { n: c.points, what: t("bonus." + c.key) })), i * 2600));
}

export function toast(text) {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.className = "toast";
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove("show"), 2400);
}

// ---------- 登录检查：未登录或未完成资料的人会被送回首页 ----------
// ⚡ 加快换页：同一次浏览里，会员资料、俱乐部开关、福利设定先用上一页暂存的马上显示，
// 同时在背景重新读取最新的（只要一来一回），有变化下一页就会用新的
const BOOT_KEY = "mcBoot_";
// 更新暂存里的会员资料（例如铃铛已读时间），下一页不用等重新读取
export function patchMemberCache(uid, patch) {
  try {
    const key = BOOT_KEY + uid;
    const c = JSON.parse(sessionStorage.getItem(key) || "null");
    if (!c || !c.member) return;
    c.member = { ...c.member, ...patch };
    sessionStorage.setItem(key, JSON.stringify(c));
  } catch (e) {}
}
export function invalidateMemberCache() {
  try { Object.keys(sessionStorage).filter(k => k.startsWith(BOOT_KEY)).forEach(k => sessionStorage.removeItem(k)); } catch (e) {}
}

// ---------- 👁 会员视角（管理员预览，只读） ----------
// 后台「会员详情 › 用会员视角查看」→ 前台 ?viewAs=会员UID；只有管理员能用，同一个分页里切换页面都维持
// 用管理员权限读那位会员的资料；所有会改资料的按钮都挡住
const VIEW_KEY = "mochiiViewAs";
const PREVIEW_PAGES = ["home", "rewards", "prizes", "points", "shop", "account", "profile", "help"];   // Feed 另外开那位会员的 Feed 主页
export let PREVIEW = null;
function readViewAs() {
  try {
    const q = new URLSearchParams(location.search).get("viewAs");
    if (q) {
      sessionStorage.setItem(VIEW_KEY, JSON.stringify({ uid: q }));
      const u = new URL(location.href); u.searchParams.delete("viewAs");
      history.replaceState(null, "", u.pathname + u.search + u.hash);
    }
    return JSON.parse(sessionStorage.getItem(VIEW_KEY) || "null");
  } catch (e) { return null; }
}
function exitPreview() {
  try { sessionStorage.removeItem(VIEW_KEY); } catch (e) {}
  window.close();   // 从后台开的新分页：直接关掉
  setTimeout(() => location.replace("home.html"), 200);
}
const PREVIEW_BLOCK = "[data-addr],#addrAdd,#logoutBtn,a.cn-tag,[data-cancel],[data-editaddr],[data-receive],#rcvSubmit,#eaSubmit,#eaNew,[data-got],[data-claim],[data-pzaddr],#pzSubmit,#bellReadAll,[data-redeem],[data-like],[data-follow],button[type=submit]"
  + ",#fab,#cSend,#rSend,#rpSend,#eSave,#profEdit,#profEditI,[data-mact],[data-del]";   // Feed 页：发帖、回复、编辑、删除、检举
function previewBanner(name, supported) {
  const bar = document.createElement("div");
  bar.className = "preview-bar";
  bar.innerHTML = `<span>👁 <b>${esc(name)}</b> 的视角 · 只读</span><button type="button">退出</button>`;
  bar.querySelector("button").onclick = exitPreview;
  document.body.appendChild(bar);
  document.body.classList.add("preview-mode");
  // 挡住所有会改资料的操作
  const stop = e => {
    if (e.target.closest(".preview-bar")) return;
    if (e.type === "submit" || e.target.closest(PREVIEW_BLOCK)) {
      e.preventDefault(); e.stopImmediatePropagation();
      toast("👁 预览模式不能操作");
    }
  };
  document.addEventListener("click", stop, true);
  document.addEventListener("submit", stop, true);
  if (!supported) {
    const main = document.querySelector("main") || document.body;
    main.innerHTML = `<div class="card" style="text-align:center;padding:30px 16px">
      <div style="font-size:2rem">👁</div>
      <h2 style="margin:8px 0">这一页暂时不支援会员视角</h2>
      <p class="muted">可以看：首页、兑换商城、兑换记录、中奖记录、会员等级、积分明细、个人资料、帮助中心</p>
      <a class="btn btn-primary" href="home.html" style="margin-top:12px">回首页</a></div>`;
  }
}
// 👁 会员视角下打开 Feed（feed.html 用）：管理员才可以；回传 { uid, member }，不是就回传 null
//   「我的 Feed」= 那位会员的 Feed 主页；所有会改资料的按钮都挡住
export async function startFeedPreview(user) {
  const va = readViewAs();
  if (!user || !va || !va.uid) return null;
  const adm = await getDoc(doc(db, "admins", user.uid)).catch(() => null);
  if (!adm || !adm.exists()) { try { sessionStorage.removeItem(VIEW_KEY); } catch (e) {} return null; }
  const snap = await getDoc(doc(db, "members", va.uid)).catch(() => null);
  if (!snap || !snap.exists()) return null;
  const member = snap.data();
  PREVIEW = { uid: va.uid, name: member.name || "会员", adminUid: user.uid };
  previewBanner(PREVIEW.name, true);
  return { uid: va.uid, member };
}
async function startPreview(admin, va, onReady) {
  const page = (location.pathname.split("/").pop() || "home.html").replace(/\.html$/, "") || "home";
  const supported = PREVIEW_PAGES.includes(page);
  const snap = await getDoc(doc(db, "members", va.uid));
  if (!snap.exists()) { alert("找不到这位会员"); exitPreview(); return; }
  const member = snap.data();
  PREVIEW = { uid: va.uid, name: member.name || "会员", adminUid: admin.uid };
  document.body.classList.remove("loading");
  previewBanner(PREVIEW.name, supported);
  if (!supported) return;
  // 假的 user：uid 换成那位会员（只拿来读资料）
  const user = { uid: va.uid, email: member.email || "", displayName: member.name || "", isPreview: true };
  onReady(user, member);
  initBell(user, member);
}

export function requireMember(onReady, opts = {}) {
  onAuthStateChanged(auth, async user => {
    if (!user) { location.replace("index.html"); return; }
    const va = readViewAs();
    if (va && va.uid) {
      const adm = await getDoc(doc(db, "admins", user.uid)).catch(() => null);
      if (adm && adm.exists()) {
        try { await startPreview(user, va, onReady); }
        catch (e) { console.error(e); alert("会员视角载入失败：" + e.message); }
        return;
      }
      try { sessionStorage.removeItem(VIEW_KEY); } catch (e) {}   // 不是管理员：忽略
    }
    const key = BOOT_KEY + user.uid;
    let cached = null;
    if (!opts.fresh) { try { cached = JSON.parse(sessionStorage.getItem(key) || "null"); } catch (e) {} }

    // 背景读取最新资料（会员资料、俱乐部开关、福利设定一起读）
    const fresh = (async () => {
      const [snap, club] = await Promise.all([
        getDoc(doc(db, "members", user.uid)),
        getDoc(doc(db, "settings", "club")),
        loadPerks(true),
      ]);
      if (!snap.exists()) { invalidateMemberCache(); location.replace("index.html"); return null; }
      // 俱乐部维修中：非管理员送回首页
      if (!(club.exists() && club.data().open === true)) {
        const adm = await getDoc(doc(db, "admins", user.uid)).catch(() => null);
        if (!adm || !adm.exists()) { invalidateMemberCache(); location.replace("index.html"); return null; }
      }
      const member = snap.data();
      try { sessionStorage.setItem(key, JSON.stringify({ member, perks: perkCfg })); } catch (e) {}
      return member;
    })();

    const start = member => {
      document.body.classList.remove("loading");
      onReady(user, member);
      initBell(user, member);
      reportCardSource(user, member);   // 📊 从新人卡（Welcome Hub）进来的会员：记下来源（只记一次）
      // 额外福利：在背景检查（开放中的都领过了就不再检查）
      const doneKey = "mochiiBonusDone_" + user.uid;
      let doneList = [];
      try { doneList = JSON.parse(localStorage.getItem(doneKey) || "[]"); } catch (e) {}
      if (!Array.isArray(doneList)) doneList = [];
      if (!activeBonuses().filter(b => !b.onSave).every(b => doneList.includes(b.key))) {
        claimBonuses(user.uid).then(r => {
          try { localStorage.setItem(doneKey, JSON.stringify(r.done)); } catch (e) {}
          if (r.claimed.length) invalidateMemberCache();
          toastBonuses(r.claimed);
        }).catch(e => console.warn("claimBonuses", e));
      }
    };

    try {
      if (cached && cached.member) {
        perkCfg = cached.perks || {};
        applyTierCfg(perkCfg);
        start(cached.member);
        fresh.catch(e => console.warn("refresh", e));
      } else {
        const member = await fresh;
        if (member) start(member);
      }
    } catch (e) {
      console.error(e);
      const el = document.getElementById("pageError");
      if (el) { el.textContent = t("common.loadFail") + e.message; el.classList.remove("hidden"); }
    }
  });
}

export function logout() {
  signOut(auth).then(() => location.replace("index.html"));
}

// ---------- 顶部导航：会员俱乐部 logo、铃铛、语言、三大分类 + 子分页 ----------
const NAV = [
  { key: "home",   icon: "🏠", label: "nav.home",   href: "home.html",    pages: ["home"] },
  { key: "shop",   icon: "🛍️", label: "nav.shop",   href: "shop.html",    pages: ["shop", "rewards", "prizes"],
    sub: [["shop", "shop.html", "nav.mall"], ["rewards", "rewards.html", "nav.rewards"], ["prizes", "prizes.html", "nav.prizes"]] },
  { key: "member", icon: "💎", label: "nav.points", href: "account.html", pages: ["account", "points"],
    sub: [["account", "account.html", "nav.account"], ["points", "points.html", "nav.pointsDetail"]] },
  { key: "me",     icon: "👤", label: "nav.me",     href: "profile.html", pages: ["profile", "myfeed", "help"],
    sub: [["profile", "profile.html", "nav.profile"], ["myfeed", "feed.html#me", "fd:navMyFeed"], ["help", "help.html", "nav.help"]] },
];

export function renderNav(active) {
  applyI18n();
  const el = document.getElementById("topbar");
  if (!el) return;
  const group = NAV.find(g => g.pages.includes(active));
  el.className = "topbar";
  el.innerHTML = `
    <div class="topbar-inner">
      <a class="brand" href="home.html"><img class="brand-logo" src="img/member.jpg" alt=""><span>Mochii <b>Club</b></span></a>
      <div class="topbar-tools">
        <a href="feed.html" id="feedBtn" class="bell feed-btn" aria-label="Mochii Feed" title="Mochii Feed">✨<span id="feedDot" class="bell-badge feed-dot" hidden></span></a>
        <button type="button" id="bellBtn" class="bell" aria-label="${t("notif.title")}">🔔<span id="bellBadge" class="bell-badge" hidden></span></button>
        ${settingsHTML()}
      </div>
      <div id="bellPanel" class="bell-panel hidden">
        <div class="bell-head">
          <span class="bell-h-l"><span class="bh-t">🔔 ${t("notif.title")}</span><span id="bellLive" class="bell-live-pills"></span></span>
          <button type="button" id="bellReadAll" class="bell-readall">${t("notif.readAll")}</button>
        </div>
        <div id="bellTabs" class="bell-tabs"></div>
        <ul id="bellList" class="bell-list"></ul>
      </div>
    </div>
    <div class="topbar-inner topbar-nav">
      <nav class="main-nav">
        ${NAV.map(g => `<a href="${g.href}" data-k="${g.key}" class="${g === group ? "active" : ""}" title="${t(g.label)}"><span class="ni">${g.icon}</span><span class="nl">${t(g.label)}</span></a>`).join("")}
      </nav>
    </div>
    ${group && group.sub ? `
    <div class="topbar-inner sub-nav-row">
      <nav class="sub-nav">
        ${group.sub.map(([k, href, key]) => `<a href="${k === "myfeed" && PREVIEW ? "feed.html?viewAs=" + encodeURIComponent(PREVIEW.uid) + "#me" : href}" ${k === "myfeed" && PREVIEW ? 'title="这位会员的 Feed 主页（只读）"' : ""} data-k="${k}" class="${k === active ? "active" : ""}">${key.startsWith("fd:") ? ft(key.slice(3)) : t(key)}</a>`).join("")}
      </nav>
    </div>` : ""}`;
  bindSettings(el);
  fillContacts(el);
  speedUpNav(el);
  initCompactNav();
}

// ---------- 💬 设定面板的「联系」：Club 客服 + 商店客服（后台「商店帮助 › 联系我们按钮」的号码）----------
// 读 settings/help 一次，存在这个分页（sessionStorage），换页不用再读
export async function fillContacts(root = document) {
  const box = root.querySelector(".set-dd [data-contacts]");
  if (!box) return;
  let c = null;
  try { c = JSON.parse(sessionStorage.getItem("mochii_contacts2") || "null"); } catch (e) {}
  if (!c) {
    try {
      const s = await getDoc(doc(db, "settings", "help"));
      const d = s.exists() ? s.data() : {};
      c = { club: d.waClub || "", store: d.waStore ?? d.whatsapp ?? "", clubNote: d.waClubNote || null, storeNote: d.waStoreNote || null };
      try { sessionStorage.setItem("mochii_contacts2", JSON.stringify(c)); } catch (e) {}
    } catch (e) { console.warn("contacts", e); return; }
  }
  const num = v => String(v || "").replace(/\D/g, "");
  // 问题标签：后台「商店帮助 › 联系我们按钮」的「负责处理」（和帮助中心一样，没有当前语言就用中文）
  const tagsOf = obj => String((obj && (obj[lang] || obj.zh)) || "").split(/[,，、;；]+/).map(x => x.trim()).filter(Boolean);
  const tagText = x => lang === "zh" ? `【${x}】\n你好，我想问关于${x}的问题 🙏`
    : lang === "ms" ? `[${x}]\nHai, saya ada soalan tentang ${x} 🙏`
    : `[${x}]\nHi, I have a question about ${x} 🙏`;
  const item = (n, title, ic, sub, note) => {
    if (!n) return "";
    const head = `<span class="ic" aria-hidden="true">${ic}</span><span class="tx"><b>${esc(title)}</b><small>${esc(sub)}</small></span>`;
    const tags = tagsOf(note);
    if (!tags.length) return `<a class="set-wa" href="https://wa.me/${esc(n)}" target="_blank" rel="noopener">${head}</a>`;
    // 有问题标签：做成下拉选单，预设收起；点标签 = 跳出小视窗先写问题（bindWaTags），没登录就直接开 WhatsApp
    return `<div class="set-wa-item">
      <button type="button" class="set-wa" data-wa-toggle aria-expanded="false">${head}<span class="chev" aria-hidden="true">▾</span></button>
      <div class="set-wa-tags hidden">
        ${tags.map(x => `<a class="cn-tag" data-tag="${esc(x)}" data-num="${esc(n)}" href="https://wa.me/${esc(n)}?text=${encodeURIComponent(tagText(x))}" target="_blank" rel="noopener">${esc(x)}</a>`).join("")}
        <a class="set-wa-direct" href="https://wa.me/${esc(n)}" target="_blank" rel="noopener">${esc(t("set.chat"))}</a>
      </div></div>`;
  };
  const html = [item(num(c.club), "Club Tech Support", "🛠️", t("set.clubSub"), c.clubNote),
    item(num(c.store), "Mochii Shop Support", "🛍️", t("set.shopSub"), c.storeNote)].filter(Boolean);
  box.innerHTML = html.join("");
  box.closest(".set-contact").classList.toggle("hidden", !html.length);
  if (!box.dataset.dd) {
    box.dataset.dd = "1";
    const closeAll = except => box.querySelectorAll(".set-wa-item.open").forEach(it => {
      if (it === except) return;
      it.classList.remove("open");
      it.querySelector(".set-wa-tags").classList.add("hidden");
      it.querySelector("[data-wa-toggle]").setAttribute("aria-expanded", "false");
    });
    box.addEventListener("click", e => {
      const tg = e.target.closest("[data-wa-toggle]");
      if (!tg) return;
      const it = tg.closest(".set-wa-item"), open = !it.classList.contains("open");
      closeAll(it);
      it.classList.toggle("open", open);
      it.querySelector(".set-wa-tags").classList.toggle("hidden", !open);
      tg.setAttribute("aria-expanded", String(open));
    });
    // 点标签区域以外的地方 → 收起
    document.addEventListener("click", e => { if (!e.target.closest(".set-wa-item")) closeAll(null); }, true);
  }
  // 已登录：点标签先跳出小视窗写问题（和帮助中心一样）
  if (navUser) root.querySelectorAll(".set-panel").forEach(p => bindWaTags(p, navUser.user, navUser.member));
}
let navUser = null;   // initBell 时记下来，设定面板的问题标签要用

// ---------- 📱 手机：往下捲时，主分类只留图标（节省空间）；捲回顶部再显示文字 ----------
let compactNavInit = false;
function initCompactNav() {
  if (compactNavInit) return;
  compactNavInit = true;
  const mq = window.matchMedia("(max-width: 480px)");
  let on = false, ticking = false;
  const update = () => {
    ticking = false;
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    // 进入 / 离开的位置不同（80 / 20），避免在边界来回闪
    const next = mq.matches && (on ? y > 20 : y > 80);
    if (next !== on) { on = next; document.body.classList.toggle("nav-compact", on); }
  };
  window.addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
  if (mq.addEventListener) mq.addEventListener("change", update);
  update();
}

// ---------- ⚡ 换页更顺：预先下载、按下马上有反应 ----------
let navSpeedInit = false;
function speedUpNav(el) {
  // 按下时马上显示「换页中」，不用等网络
  el.querySelectorAll("a[href$='.html']").forEach(a => {
    a.addEventListener("click", e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || a.target) return;
      el.querySelectorAll(".main-nav a, .sub-nav a").forEach(x => x.classList.remove("active"));
      a.classList.add("active");
      document.body.classList.add("navigating");
    });
  });
  if (navSpeedInit) return;
  navSpeedInit = true;
  // 浏览器支持的话：用 Speculation Rules 预先下载会员页（手指按住或滑鼠移过去时）
  try {
    if (HTMLScriptElement.supports && HTMLScriptElement.supports("speculationrules")) {
      const sr = document.createElement("script");
      sr.type = "speculationrules";
      sr.textContent = JSON.stringify({ prefetch: [{ source: "document", where: { href_matches: "*.html" }, eagerness: "moderate" }] });
      document.head.appendChild(sr);
      return;
    }
  } catch (e) {}
  // 不支持的话：闲下来时预先下载主要页面
  const pages = ["home.html", "shop.html", "rewards.html", "prizes.html", "account.html", "points.html", "profile.html", "feed.html"];
  const idle = window.requestIdleCallback || (f => setTimeout(f, 1200));
  idle(() => pages.filter(p => !location.pathname.endsWith(p)).forEach(p => {
    const l = document.createElement("link");
    l.rel = "prefetch"; l.href = p;
    document.head.appendChild(l);
  }));
}
// 从别页按「上一页」回来时，取消换页中的状态
window.addEventListener("pageshow", () => document.body.classList.remove("navigating"));

// ---------- 🔔 通知铃铛：积分进账、积分可用、兑换批准/拒绝 ----------
const bell = { cat: "all", live: [], soundReady: false, liveChecked: false, ledger: [], redemptions: [], announcements: [], messages: [], bindLogs: [], prizes: [], feed: [], replies: [], likes: [], reports: [], uid: "", member: null, seenAt: null, highlightSince: null };
const ANNOUNCE_DAYS = 60; // 公告在铃铛里显示多少天

function buildEvents() {
  const now = new Date();
  const ev = [];
  // 🎉 新会员奖励：活动提醒（关闭弹窗后）/ 迎新礼状态（只看会员资料上的摘要，不另外读资料）
  try { ev.push(...nmBellEvents(bell.member)); } catch (e) { console.warn("nm bell", e); }
  bell.ledger.forEach(x => {
    if (x.redemptionId) return; // 兑换扣分不另外通知，「兑换已批准」已经说明了
    const at = toDate(x.createdAt), avail = toDate(x.availableAt);
    if (!at) return;
    const stillPending = avail && avail > now;
    ev.push({
      time: at,
      icon: x.reason === "积分过期" ? "⌛" : x.delta >= 0 ? "🎉" : "↩️",
      title: translateReason(x.reason),
      detail: (x.delta >= 0 ? t("notif.plus", { n: x.delta }) : t("notif.minus", { n: x.delta }))
        + (stillPending && x.delta > 0 ? " · " + t("notif.pendingUntil", { d: fmtDate(avail) }) : ""),
    });
    // 待确认积分到期转为可用
    if (x.delta > 0 && avail && avail <= now && avail - at > 12 * 3600 * 1000) {
      ev.push({ time: avail, icon: "✅", title: t("notif.nowAvailable", { n: x.delta }), detail: translateReason(x.reason) });
    }
  });
  bell.redemptions.forEach(r => {
    const at = toDate(r.decidedAt);
    const v = { name: r.rewardName };
    if (at && r.status === "rejected") {
      ev.push({ time: at, icon: "❌", title: t("notif.rejected", v), detail: tn(r.note, r.noteI18n), link: "rewards.html" });
    } else if (at && r.status !== "pending") {
      ev.push({ time: at, icon: "🎁", title: r.gift ? t("notif.perkGift", { ...v, why: r.giftReason || "" }) : t(r.kind === "gift" ? "notif.approvedGift" : "notif.approved", v),
        detail: r.couponCode ? t("notif.code", { code: r.couponCode }) : tn(r.note, r.noteI18n), link: "rewards.html" });
    }
    // 📦 实体奖品：发货、配送异常、取消、完成、快自动完成
    const sh = toDate(r.shippedAt);
    if (sh) ev.push({ time: sh, icon: "🚚", title: t("notif.shipped", v),
      detail: r.shipping ? [r.shipping.carrierName, r.shipping.trackingNo].filter(Boolean).join(" · ") : "", link: "rewards.html" });
    // 📍 管理员改成单独寄出，等会员填地址
    const ar = toDate(r.addrRequestedAt);
    if (ar && r.addrPending === true && ["approved", "problem"].includes(r.status))
      ev.push({ time: ar, icon: "📍", title: t("notif.needAddr", v), detail: t("gift.needAddr"), link: "rewards.html#r-" + r.id });
    const pr = toDate(r.problemAt);
    if (pr && r.status === "problem") ev.push({ time: pr, icon: "⚠️", title: t("notif.problem", v), detail: r.problemNote || "", link: "rewards.html" });
    const cc = toDate(r.cancelledAt);
    if (cc && r.adminCancelled) ev.push({ time: cc, icon: "↩️", title: t("notif.adminCancelled", v), detail: r.cancelNote || t("notif.refunded", { n: r.cost }), link: "rewards.html" });
    const done = toDate(r.completedAt);
    if (done && r.autoCompleted) ev.push({ time: done, icon: "✅", title: t("notif.autoCompleted", v), detail: "", link: "rewards.html" });
    if (sh && r.status === "shipped") {
      const remind = new Date(sh.getTime() + (AUTO_COMPLETE_DAYS - 2) * 86400000);
      ev.push({ time: remind, icon: "📦", title: t("notif.confirmSoon", v), detail: t("notif.confirmSoonDetail"), link: "rewards.html" });
    }
  });
  // 🏆 每月抽奖中奖：中奖、发货、取消
  bell.prizes.forEach(p => {
    if (p.legacy) return;   // 后台补上的旧记录（之前已经寄出）：不通知
    const v = { name: p.prizeName };
    const won = toDate(p.createdAt);
    if (won) ev.push({ time: won, icon: "🏆", title: t("notif.prizeWon", v),
      detail: p.status === "unclaimed" ? t("notif.prizeWonDetail") : "", link: "prizes.html" });
    const ap = toDate(p.approvedAt), sh = toDate(p.shippedAt);
    // 审核通过（如果是「通过并标记已发货」同一刻完成，只显示发货通知）
    if (ap && (!sh || sh - ap > 60000)) ev.push({ time: ap, icon: "✅", title: t("notif.prizeApproved", v),
      detail: t(p.delivery === "separate" ? "notif.prizeApprovedSep" : "notif.prizeApprovedOrder"), link: "prizes.html" });
    if (sh) ev.push({ time: sh, icon: "🚚", title: t("notif.prizeShipped", v),
      detail: p.shipping ? [p.shipping.carrierName, p.shipping.trackingNo].filter(Boolean).join(" · ") : "", link: "prizes.html" });
    const cc = toDate(p.cancelledAt);
    if (cc && p.status === "cancelled") ev.push({ time: cc, icon: p.autoExpired ? "⌛" : "↩️",
      title: t(p.autoExpired ? "notif.prizeExpired" : "notif.prizeCancelled", v),
      detail: p.autoExpired ? "" : tn(p.cancelNote, p.cancelNoteI18n), link: "prizes.html" });
    const end = p.status === "unclaimed" ? prizeDeadline(p) : null;
    if (end && end > now) ev.push({ time: new Date(end.getTime() - PRIZE_REMIND_DAYS * 86400000), icon: "⏰",
      title: t("notif.prizeExpiring", v), detail: t("pz.deadline", { d: fmtDate(end) }), link: "prizes.html" });
    // 🔔 店主按「再通知一次」/「改发给另一位会员」：再出现一则新的提醒（2026-12-04）
    const rm = toDate(p.remindedAt);
    if (rm && p.status === "unclaimed") ev.push({ time: rm, icon: "🔔", title: t("notif.prizeRemind", v),
      detail: (() => { const e2 = prizeDeadline(p); return e2 ? t("pz.deadline", { d: fmtDate(e2) }) : t("notif.prizeWonDetail"); })(), link: "prizes.html" });
    if (rm && p.status === "shipped" && (!sh || rm - sh > 60000)) ev.push({ time: rm, icon: "🚚", title: t("notif.prizeShipped", v),
      detail: p.shipping ? [p.shipping.carrierName, p.shipping.trackingNo].filter(Boolean).join(" · ") : "", link: "prizes.html" });
    const done = toDate(p.completedAt);
    if (done && p.autoCompleted) ev.push({ time: done, icon: "✅", title: t("notif.prizeAutoDone", v), detail: "", link: "prizes.html" });
  });
  // ⏳ 积分快过期：过期前 EXPIRY_WARN_DAYS 天提醒
  const reserved = bell.redemptions.filter(r => r.status === "pending").reduce((s, r) => s + (r.cost || 0), 0);
  expiringSoon(pointLots(bell.ledger, reserved), now).forEach(x => {
    ev.push({
      time: new Date(x.date.getTime() - EXPIRY_WARN_DAYS * 86400000),
      icon: "⏳",
      title: t("notif.expiring", { n: x.amount, d: fmtDate(x.date) }),
      detail: t("notif.expiringDetail"),
      link: "shop.html",
    });
  });
  // 🔗 客服代为绑定 / 解除绑定
  bell.bindLogs.forEach(l => {
    const at = toDate(l.at);
    if (!at) return;
    const v = { platform: platformLabel(l.platform), user: l.username };
    if (l.action === "bind") ev.push({ time: at, icon: "🔗", title: t("notif.linkedByAdmin", v), detail: "", link: "profile.html#bind" });
    if (l.action === "unbind") ev.push({ time: at, icon: "✂️", title: t("notif.unlinked", v), detail: t("notif.unlinkedDetail"), link: "profile.html#bind" });
  });
  // 📢 管理员公告（有当前语言的版本就用那个）
  // 🎯 只发给我的公告（memberMessages）也一起显示，同样只显示 60 天
  const annSince = Date.now() - ANNOUNCE_DAYS * 86400000;
  [...bell.announcements, ...bell.messages].forEach(a => {
    const at = toDate(a.createdAt);
    if (!at || at.getTime() < annSince) return;
    const loc = (a.i18n && a.i18n[lang]) || {};
    ev.push({
      time: at,
      icon: "📢",
      title: loc.title || a.title || "",
      detail: loc.body || a.body || "",
      // 旧的小礼物通知连到兑换记录（错）：改连「中奖记录」的小礼物
      link: a.link === "rewards.html" && /little gift/i.test((a.i18n && a.i18n.en && a.i18n.en.title) || "") ? "prizes.html#sgCard" : (a.link || ""),
      announce: true,
    });
  });
  // 📰 Feed 投稿：审核通过、未通过
  bell.feed.forEach(p => {
    const at = toDate(p.reviewedAt);
    if (!at) return;
    if (p.status === "published") ev.push({ time: at, icon: "✨", title: ft("notifApproved"), detail: "", link: "feed.html" });
    if (p.status === "rejected") ev.push({ time: at, icon: "↩️", title: ft("notifRejected"),
      detail: p.rejectReason ? ft("reason", { r: p.rejectReason }) : "", link: "feed.html" });
  });
  // 💎 会员等级：升级、保级成功、降级（同步脚本写在 members.tierEvent），以及到期前提醒
  const mem = bell.member;
  if (mem) {
    const tp = tierProgress(mem);
    const ev2 = mem.tierEvent;
    const at = ev2 && toDate(ev2.at);
    if (at) {
      const to = tierById(ev2.to);
      const v = { label: tierLabel(to), m: to.multiplier, d: tp.expires ? fmtDate(tp.expires) : "-" };
      if (ev2.type === "up") ev.push({ time: at, icon: "⬆️", title: t("notif.tierUp", v), detail: to.invite ? t("tier.blackNote") : t("notif.tierUpDetail", v), link: "account.html#tiers" });
      if (ev2.type === "keep") ev.push({ time: at, icon: "✅", title: t("notif.tierKeep", v), detail: t("notif.tierKeepDetail", v), link: "account.html#tiers" });
      if (ev2.type === "down") ev.push({ time: at, icon: "⬇️", title: t("notif.tierDown", v), detail: t("notif.tierDownDetail"), link: "account.html#tiers" });
    }
    if (tp.canKeep) {
      const remind = new Date(tp.expires.getTime() - TIER_REMIND_DAYS * 86400000);
      if (remind <= now && now < tp.expires) ev.push({
        time: remind, icon: "⏰", title: t("notif.tierExpiring", { label: tierLabel(tp.tier), d: fmtDate(tp.expires) }),
        detail: tp.keepNeed > 0 ? t("notif.tierExpiringDetail", { need: fmtMoney(tp.keepNeed) }) : t("notif.tierExpiringOk"),
        link: "account.html#tiers",
      });
    }
  }
  // 🚩 我检举的内容处理好了（被检举的人不通知）
  bell.reports.forEach(r => {
    const at = toDate(r.decidedAt);
    if (!at || (r.status !== "approved" && r.status !== "dismissed")) return;
    ev.push({ time: at, icon: "🚩", title: ft(r.status === "approved" ? "notifReportOk" : "notifReportNo"),
      detail: String(r.text || "").slice(0, 60), link: "" });
  });
  // ❤️ 有人赞了我的帖子：同一篇合并成一则（时间 = 最新一个赞）
  const byPost = new Map();
  bell.likes.forEach(l => {
    const at = toDate(l.at);
    if (!at) return;
    if (!byPost.has(l.postId)) byPost.set(l.postId, []);
    byPost.get(l.postId).push({ uid: l.uid, at });
  });
  byPost.forEach((arr, pid) => {
    arr.sort((a, b) => b.at - a.at);
    const name = likeInfo.names[arr[0].uid] || ft("someone");
    ev.push({ time: arr[0].at, icon: "❤️", title: arr.length > 1 ? ft("notifLikeMany", { name, n: arr.length - 1 }) : ft("notifLike", { name }),
      detail: likeInfo.posts[pid] || "", link: "feed.html#p-" + pid });
  });
  // 💬 有人回复我的帖子、或回复我（自己的回复不通知）
  bell.replies.forEach(c => {
    const at = toDate(c.createdAt);
    if (!at || c.authorUid === bell.uid) return;
    ev.push({ time: at, icon: "💬", title: ft(c.replyToUid === bell.uid ? "notifReplyYou" : "notifReplyPost", { name: c.authorName || "" }),
      detail: String(c.text || "").slice(0, 80), link: "feed.html#p-" + c.postId + "~" + c.id });   // ~回复ID：打开后跳到那条回复
  });
  return ev.filter(e => e.time <= now).sort((a, b) => b.time - a.time).slice(0, 50).map(e => ({ ...e, cat: bellCatOf(e) }));
}

// ❤️ 点赞通知要的名字（memberFeed 公开）、帖子开头（读不到就不显示）：读过就记住
const likeInfo = { names: {}, posts: {}, asked: new Set() };
async function likeExtras() {
  const want = [];
  const latest = new Map();
  bell.likes.forEach(l => { const at = toDate(l.at); const cur = latest.get(l.postId); if (at && (!cur || at > cur.at)) latest.set(l.postId, { uid: l.uid, at }); });
  latest.forEach((v, pid) => {
    if (!likeInfo.asked.has("u" + v.uid)) { likeInfo.asked.add("u" + v.uid); want.push(getDoc(doc(db, "memberFeed", v.uid)).then(s => { if (s.exists()) likeInfo.names[v.uid] = s.data().name || ""; }).catch(() => {})); }
    if (!likeInfo.asked.has("p" + pid)) { likeInfo.asked.add("p" + pid); want.push(getDoc(doc(db, "feedPosts", pid, "content", "main")).then(s => {
      if (s.exists()) likeInfo.posts[pid] = String(s.data().text || "").replace(/\s+/g, " ").trim().slice(0, 60); }).catch(() => {})); }
  });
  if (want.length) { await Promise.all(want); renderBell(); }
}

// 🗂️ 通知分类：积分（含等级）｜兑换（兑换、中奖、运输）｜Feed｜公告；其他（例如绑定）只在「全部」
const BELL_CATS = ["all", "points", "redeem", "feed", "notice"];
function bellCatOf(e) {
  const l = String(e.link || "");
  if (e.announce) return "notice";
  if (/^(rewards|prizes)\.html/.test(l)) return "redeem";
  if (/^feed\.html/.test(l) || e.icon === "🚩") return "feed";
  if (!l || /^(account|points)\.html/.test(l)) return "points";
  return "other";
}

// 🔴 正在直播：读 Mochii Hub 写的直播状态（首页也读同一份，公开资料）。每分钟一次，页面在背景时暂停
const LIVE_DB = "https://admin-status-c3bdb-default-rtdb.asia-southeast1.firebasedatabase.app/homepage/config";
const LIVE_PLATS = { shopee: "Shopee", tiktok: "TikTok", facebook: "Facebook" };
const LIVE_LOGO = { shopee: "/assets/images/logo-shopee.png", tiktok: "/assets/images/tiktok.png", facebook: "/assets/images/Facebook_logo.png" };
// 直播连结的顺序和网站首页一样：Hub 这场贴的链接 → 网站设定的平台连结 → 预设连结
const LIVE_META = {
  shopee:   { key: "liveShopee", def: "https://my.shp.ee/k4VoTpQc" },
  tiktok:   { key: "tiktok",     def: "https://www.tiktok.com/@themochiishoptt" },
  facebook: { key: "facebook",   def: "https://www.facebook.com/profile.php?id=61583702212449" },
};
async function checkLive() {
  try {
    const get = async k => { const r = await fetch(`${LIVE_DB}/${k}.json`, { cache: "no-store" }); return r.ok ? r.json() : null; };
    const [plats, until, urls] = await Promise.all([get("livePlatforms"), get("liveUntil"), get("liveUrls")]);
    const end = Number(until) || 0;
    const list = end && Date.now() >= end ? [] : String(plats || "").split(",").filter(k => LIVE_PLATS[k]);
    const u = urls && typeof urls === "object" ? urls : {};
    const ok = x => /^https:\/\//i.test(String(x || ""));
    // Hub 没贴这个平台的链接时，才去读网站设定的平台连结（直播中才读，平常不多读）
    const need = list.filter(k => !ok(u[k]));
    const site = {};
    await Promise.all(need.map(async k => { site[k] = await get(LIVE_META[k].key).catch(() => null); }));
    bell.live = list.map(k => ({ k, name: LIVE_PLATS[k], url: ok(u[k]) ? String(u[k]) : ok(site[k]) ? String(site[k]) : LIVE_META[k].def }));
  } catch (e) { bell.live = []; }
  bell.liveChecked = true;
  renderBell();
}
function startLiveWatch() {
  if (startLiveWatch.on) return;
  startLiveWatch.on = true;
  let tm = 0;
  const tick = () => { clearTimeout(tm); if (document.visibilityState === "visible") { checkLive(); tm = setTimeout(tick, 60000); } };
  document.addEventListener("visibilitychange", tick);
  tick();
}

// 🔔 通知声音：最新一则「还没看过」的通知比上次响过的新 → 响一声；开始直播也响一声
// 记录存在这台设备（localStorage），所以换页、重新整理时：还没响过的新通知会补响，响过的不会再响
const LIVE_CHIME_KEY = "mochii_lastLiveChime";
function maybeChime(events) {
  if (!bell.soundReady || !soundOn()) return;
  let ring = false;
  try {
    const unseen = events.find(e => !bell.seenAt || e.time > bell.seenAt);
    const last = Number(localStorage.getItem(CHIME_KEY) || 0);
    if (unseen && unseen.time.getTime() > last) {
      ring = true;
      localStorage.setItem(CHIME_KEY, String(unseen.time.getTime()));
    }
    if (bell.liveChecked) {
      const liveKey = bell.live.map(x => x.k).join(",");
      if (liveKey !== (localStorage.getItem(LIVE_CHIME_KEY) || "")) {
        if (liveKey) ring = true;
        localStorage.setItem(LIVE_CHIME_KEY, liveKey);
      }
    }
  } catch (e) {}
  if (ring) playChime();
}

// 只允许站内页面或 https 链接
function safeLink(u) {
  u = String(u || "").trim();
  if (!u) return "";
  if (/^https:\/\//i.test(u)) return u;
  if (/^[a-z0-9_-]+\.html(#[\w~-]*)?$/i.test(u)) return u;   // ~ 用在「帖子~回复」
  return "";
}

// 每种通知的颜色
const BELL_TONE = { "⬆️": "green", "⬇️": "orange", "💬": "blue", "✨": "green", "🎉": "green", "✅": "green", "↩️": "red", "⌛": "orange", "⏳": "orange",
  "🎁": "pink", "❌": "red", "🔗": "blue", "✂️": "red", "📢": "purple", "🏆": "pink", "⏰": "orange", "🚚": "blue", "⚠️": "orange", "📦": "orange" };

function renderBell() {
  // 🏆 有待领取的中奖奖品：「兑换商城」和「中奖记录」旁边显示红点
  const prizeTodo = bell.prizes.some(p => p.status === "unclaimed");
  document.querySelectorAll('.main-nav a[data-k="shop"], .sub-nav a[data-k="prizes"]').forEach(a => a.classList.toggle("has-dot", prizeTodo));
  const badge = document.getElementById("bellBadge");
  const list = document.getElementById("bellList");
  if (!badge || !list) return;
  const events = buildEvents();
  const unread = events.filter(e => !bell.seenAt || e.time > bell.seenAt).length;
  badge.hidden = !unread;
  badge.textContent = unread > 9 ? "9+" : unread;
  document.getElementById("bellBtn").classList.toggle("has-new", !!unread);
  const hl = bell.highlightSince;
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  let group = "";
  // 🔴 直播中：铃铛加红点，面板最上面固定一条
  document.getElementById("bellBtn").classList.toggle("is-live", bell.live.length > 0);
  // 「🔔 通知」标题后面的小标签：LIVE on Shopee（按了直接去直播间）
  const lv = document.getElementById("bellLive");
  // 只写「● LIVE」+ 平台小图标（三种语言都一样短，标题列不会被挤成两行）；两个平台就两个图标，按哪个去哪个直播间
  if (lv) lv.innerHTML = bell.live.length ? `<span class="live-pill"><i aria-hidden="true"></i>LIVE${bell.live.map(x =>
    `<a href="${esc(x.url)}" target="_blank" rel="noopener" title="${esc(t("notif.live", { p: x.name }))}" aria-label="${esc(t("notif.live", { p: x.name }))}"><img src="${LIVE_LOGO[x.k]}" alt="${esc(x.name)}"></a>`).join("")}</span>` : "";
  maybeChime(events);
  const liveHTML = "";
  // 🗂️ 分类标签：每类显示未读数字
  const tabs = document.getElementById("bellTabs");
  if (tabs) tabs.innerHTML = BELL_CATS.map(c => {
    const n = events.filter(e => (c === "all" || e.cat === c) && (!hl || e.time > hl)).length;
    return `<button type="button" data-bcat="${c}" class="${bell.cat === c ? "on" : ""}">${esc(t("notif.cat." + c))}${n ? `<span class="n">${n > 9 ? "9+" : n}</span>` : ""}</button>`;
  }).join("");
  const shown = bell.cat === "all" ? events : events.filter(e => e.cat === bell.cat);
  list.innerHTML = liveHTML + (shown.length ? shown.map(e => {
    const g = e.time >= todayStart ? "today" : "earlier";
    const head = g !== group ? `<li class="bell-group">${t("notif." + g)}</li>` : "";
    group = g;
    const isNew = !hl || e.time > hl;
    return head + `
    <li class="bell-item${isNew ? " unread" : ""}${e.announce ? " announce" : ""}">
      <span class="bell-icon tone-${BELL_TONE[e.icon] || "pink"}">${e.icon}</span>
      <div class="bell-body">
        <div class="bell-title">${esc(e.title)}</div>
        ${e.detail ? `<div class="bell-detail">${esc(e.detail)}</div>` : ""}
        <div class="bell-foot">
          <span class="bell-time">${g === "today" ? fmtTime(e.time) : fmtDate(e.time, true)}</span>
          ${safeLink(e.link) ? `<a class="bell-link" href="${esc(safeLink(e.link))}">${t("notif.open")}</a>` : ""}
        </div>
      </div>
      ${isNew ? '<span class="bell-dot" aria-hidden="true"></span>' : ""}
    </li>`;
  }).join("") : `<li class="bell-empty">🔕<br>${t("notif.empty")}</li>`);
}

function fmtTime(d) {
  const p = n => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function initBell(user, member) {
  const btn = document.getElementById("bellBtn");
  const panel = document.getElementById("bellPanel");
  if (!btn || !panel) return;
  bell.seenAt = toDate(member.notifSeenAt);
  bell.member = member;
  bell.highlightSince = bell.seenAt;

  const mine = c => query(collection(db, c), where("uid", "==", user.uid));
  onSnapshot(mine("pointsLedger"), s => { bell.ledger = s.docs.map(d => d.data()); renderBell(); });
  onSnapshot(mine("redemptions"), s => { bell.redemptions = s.docs.map(d => ({ id: d.id, ...d.data() })); renderBell(); });
  onSnapshot(mine("prizeWins"), s => { bell.prizes = s.docs.map(d => ({ id: d.id, ...d.data() })); renderBell(); },
    err => console.warn("prizeWins", err));
  // 💬 回复通知：最近 30 天、回复我的帖子或 @我 的回复
  bell.uid = user.uid;
  navUser = { user, member };
  document.querySelectorAll(".set-panel").forEach(p => bindWaTags(p, user, member));
  startLiveWatch();
  // 资料载入后才开始判断要不要响（2.5 秒）；之后有新通知随时会响
  setTimeout(() => { bell.soundReady = true; renderBell(); }, 2500);
  panel.addEventListener("click", e => {
    const b = e.target.closest("[data-bcat]");
    if (!b) return;
    e.stopPropagation();
    bell.cat = b.dataset.bcat;
    renderBell();
  });
  const replySince = new Date(Date.now() - 30 * 86400000);
  const rep = { a: [], b: [] };
  const onRep = k => s => {
    rep[k] = s.docs.map(d => ({ id: d.id, postId: d.ref.parent.parent.id, ...d.data() }));
    const m = new Map();
    [...rep.a, ...rep.b].forEach(x => m.set(x.id, x));
    bell.replies = [...m.values()];
    renderBell();
  };
  ["postAuthorUid", "replyToUid"].forEach((f, i) => onSnapshot(
    query(collectionGroup(db, "comments"), where(f, "==", user.uid), where("createdAt", ">=", replySince), orderBy("createdAt", "desc"), limit(20)),
    onRep(i ? "b" : "a"), err => console.warn("replies", err)));
  // ❤️ 有人赞了我的帖子（2026-11-13）：最近 30 天的赞（按赞的时间算，旧帖子有新的赞也会通知）
  //   管理员也收店铺帖子的赞（店铺帖子的赞记成 postAuthorUid = "shop"）；要 Firestore 索引 likes（集合群组）：postAuthorUid ↑、at ↓
  (async () => {
    const owners = [user.uid];
    if (!PREVIEW) { const adm = await getDoc(doc(db, "admins", user.uid)).catch(() => null); if (adm && adm.exists()) owners.push("shop"); }
    onSnapshot(query(collectionGroup(db, "likes"), where("postAuthorUid", "in", owners),
      where("at", ">=", new Date(Date.now() - 30 * 86400000)), orderBy("at", "desc"), limit(100)),
      s => {
        bell.likes = s.docs.filter(d => d.id !== user.uid && d.ref.parent.parent)
          .map(d => ({ uid: d.id, postId: d.ref.parent.parent.id, at: d.data().at }));
        renderBell(); likeExtras();
      }, err => console.warn("likes", err));
  })();
  initFeedDot(user);
  onSnapshot(query(collection(db, "feedReports"), where("reporterUid", "==", user.uid)),
    s => { bell.reports = s.docs.map(d => d.data()); renderBell(); },
    err => console.warn("feedReports", err));
  onSnapshot(query(collection(db, "feedPosts"), where("authorUid", "==", user.uid)),
    s => { bell.feed = s.docs.map(d => d.data()); renderBell(); },
    err => console.warn("feedPosts", err));
  onSnapshot(mine("bindingLogs"), s => { bell.bindLogs = s.docs.map(d => d.data()); renderBell(); },
    err => console.warn("bindingLogs", err));
  // 🎯 指定会员的公告：只读得到发给自己的（规则：uid 在 uids 里）
  onSnapshot(query(collection(db, "memberMessages"), where("uids", "array-contains", user.uid)),
    s => { bell.messages = s.docs.map(d => ({ id: d.id, ...d.data() })); renderBell(); },
    err => console.warn("memberMessages", err));
  const since = new Date(Date.now() - ANNOUNCE_DAYS * 86400000);
  onSnapshot(
    query(collection(db, "announcements"), where("createdAt", ">=", since), orderBy("createdAt", "desc"), limit(20)),
    s => { bell.announcements = s.docs.map(d => ({ id: d.id, ...d.data() })); renderBell(); },
    err => console.warn("announcements", err)
  );

  btn.addEventListener("click", async e => {
    e.stopPropagation();
    document.querySelectorAll(".set-panel").forEach(p => p.classList.add("hidden"));   // 和设定面板不同时打开
    const opening = panel.classList.contains("hidden");
    panel.classList.toggle("hidden");
    if (!opening) return;
    // 打开时：新通知保持高亮，同时把「已读时间」存起来（换手机也同步）
    bell.highlightSince = bell.seenAt;
    // 打开时自动切到「最新一则未读通知」那一类；没有未读就维持上次的分类
    const newest = buildEvents().find(x => !bell.highlightSince || x.time > bell.highlightSince);
    if (newest) bell.cat = newest.cat === "other" ? "all" : newest.cat;
    bell.seenAt = new Date();
    renderBell();
    if (PREVIEW) return;   // 👁 会员视角：不帮会员标已读
    patchMemberCache(user.uid, { notifSeenAt: { seconds: Math.floor(Date.now() / 1000) } });
    try { await updateDoc(doc(db, "members", user.uid), { notifSeenAt: serverTimestamp() }); }
    catch (err) { console.warn("notifSeenAt", err); }
  });
  // 全部已读：清除高亮
  const readAll = document.getElementById("bellReadAll");
  if (readAll) readAll.addEventListener("click", async e => {
    e.stopPropagation();
    bell.seenAt = bell.highlightSince = new Date();
    renderBell();
    patchMemberCache(user.uid, { notifSeenAt: { seconds: Math.floor(Date.now() / 1000) } });
    try { await updateDoc(doc(db, "members", user.uid), { notifSeenAt: serverTimestamp() }); }
    catch (err) { console.warn("notifSeenAt", err); }
  });
  document.addEventListener("click", e => {
    if (!e.target.closest("#bellPanel, #bellBtn")) panel.classList.add("hidden");
  });
  // 点「查看」：关掉通知面板（同一页的链接不会换页，面板会挡住内容）
  panel.addEventListener("click", e => { if (e.target.closest(".bell-link")) panel.classList.add("hidden"); });
}

// ---------- ✨ Feed 按钮的小红点：上次打开 Feed 之后有新帖子就亮 ----------
const FEED_SEEN = "mochiiFeedSeen_";
function initFeedDot(user) {
  const dot = document.getElementById("feedDot");
  const key = FEED_SEEN + user.uid;
  if (/\/feed(\.html)?$/.test(location.pathname)) {   // 正在看 Feed：记下现在，红点消失
    try { localStorage.setItem(key, String(Date.now())); } catch (e) {}
    if (dot) dot.hidden = true;
    return;
  }
  if (!dot) return;
  let seen = 0;
  try { seen = Number(localStorage.getItem(key)) || 0; } catch (e) {}
  // 置顶、一般帖子各查最新一篇（用 Feed 列表同一个索引）
  const newest = pinned => getDocs(query(collection(db, "feedPosts"), where("status", "==", "published"),
    where("pinned", "==", pinned), orderBy("createdAt", "desc"), limit(1)));
  Promise.all([newest(false), newest(true)]).then(([a, b]) => {
    const latest = Math.max(0, ...[...a.docs, ...b.docs].map(d => +(toDate(d.data().createdAt) || 0)));
    dot.hidden = !(latest > seen);
  }).catch(e => console.warn("feedDot", e));
}

// ---------- 💬 WhatsApp 标签：先在网站打问题，再打开 WhatsApp ----------
// 手机 WhatsApp 会把光标放在最前面，所以由网站排好整段讯息：标签在第一行，再附会员名字和绑定账号
// 用法：标签 <a class="cn-tag" data-tag="中奖领奖" data-num="60123…">，然后 bindWaTags(容器, user, member)
let waAskEl = null, waAskCtx = null;
const waAccounts = {};   // uid → 「Shopee alai_88 · TikTok alai.my」
async function waAccountsLine(uid) {
  if (waAccounts[uid] !== undefined) return waAccounts[uid];
  try {
    const snap = await getDocs(query(collection(db, "bindings"), where("uid", "==", uid)));
    const list = snap.docs.map(d => d.data()).filter(b => b.username)
      .map(b => `${platformLabel(b.platform)} ${b.username}`);
    waAccounts[uid] = list.length > 3 ? list.slice(0, 3).join(" · ") + ` +${list.length - 3}` : list.join(" · ");
  } catch (e) { waAccounts[uid] = ""; }
  return waAccounts[uid];
}
function waAskModal() {
  if (waAskEl) return waAskEl;
  waAskEl = document.createElement("div");
  waAskEl.className = "modal hidden";
  waAskEl.setAttribute("role", "dialog");
  waAskEl.setAttribute("aria-modal", "true");
  waAskEl.innerHTML = `
    <div class="modal-card wa-ask">
      <button type="button" class="modal-x" data-close aria-label="close">✕</button>
      <h2 id="waAskTitle"></h2>
      <label><span>${esc(t("wa.askLabel"))}</span>
        <textarea id="waAskText" rows="3" maxlength="500" placeholder="${esc(t("wa.askPh"))}"></textarea>
      </label>
      <p class="muted wa-ask-note">${esc(t("wa.askNote"))}</p>
      <button type="button" class="btn btn-primary" id="waAskSend">${esc(t("wa.askSend"))}</button>
    </div>`;
  document.body.appendChild(waAskEl);
  waAskEl.addEventListener("click", e => {
    if (e.target === waAskEl || e.target.closest("[data-close]")) waAskEl.classList.add("hidden");
  });
  waAskEl.querySelector("#waAskSend").addEventListener("click", async () => {
    const c = waAskCtx;
    if (!c) return;
    const zh = lang === "zh", ms = lang === "ms";
    const L = zh ? { m: "会员", a: "账号", none: "未绑定" } : ms ? { m: "Ahli", a: "Akaun", none: "Belum dipautkan" } : { m: "Member", a: "Accounts", none: "Not linked" };
    const accts = await waAccountsLine(c.uid);
    const q = waAskEl.querySelector("#waAskText").value.trim();
    const text = [zh ? `【${c.tag}】` : `[${c.tag}]`,
      `${L.m}${zh ? "：" : ": "}${c.name}`,
      `${L.a}${zh ? "：" : ": "}${accts || L.none}`,
      q ? "──────────────\n" + q : ""].filter(Boolean).join("\n");   // 有问题时，资料和问题之间加一条横线
    window.open(`https://wa.me/${c.num}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    waAskEl.classList.add("hidden");
  });
  return waAskEl;
}
export function bindWaTags(root, user, member) {
  if (!root || root.dataset.waBound) return;
  root.dataset.waBound = "1";
  root.addEventListener("click", e => {
    const a = e.target.closest("a.cn-tag[data-tag]");
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    const m = waAskModal();
    waAskCtx = { tag: a.dataset.tag, num: String(a.dataset.num || "").replace(/\D/g, ""), uid: user.uid,
      name: (member && member.name) || user.email || "" };
    m.querySelector("#waAskTitle").textContent = t("wa.askTitle", { tag: a.dataset.tag });
    m.querySelector("#waAskText").value = "";
    m.classList.remove("hidden");
    waAccountsLine(user.uid);   // 先在背景读绑定账号
    setTimeout(() => m.querySelector("#waAskText").focus(), 50);
  });
}
