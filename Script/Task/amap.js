/*
高德打车签到 — Surge 版
来源: 灰佬（苍井灰灰）
参考: https://raw.githubusercontent.com/wf021325/qx/master/task/ampDache.js
适配: MartinsKing
版本: v1.2.3（2026-12-20）

用法: 开启 GetCookie，进高德打车福利中心抓 CK 后关闭；
每天 00:01 自动签到，09:01 兜底。
*/

const VERSION = 'v1.2.3';
const CK_KEY = 'GD_Val';
// 两条签到渠道各得一份里程（2026-12-20 实测同日各 +3），都自动签、逐条汇报：
// 旧渠道走 alice 活动，新渠道是会员福利中心的 car-place 活动。
// 微信/支付宝旧活动已下线，三端状态与会员中心统一，不再单独签。
const ENDS = [
  { name: '旧渠道', host: 'm5.amap.com', node: 'Amap', channel: 'amap',
    actID: '5DRBxfzndQq', playID: '5DRBxfFiaXN', signPath: '/ws/alice/activity/daily_sign/do_sign' },
  { name: '会员中心', host: 'm5-zb.amap.com', node: 'amap', channel: 'amap',
    actID: '5DRBxfzndQq', playID: '5DRBxfFiaXN', signPath: '/ws/car-place/activity/daily_sign/do_sign', directSign: true },
];
const SIGN_SALT = '@oEEln6dQJK7lRfGxQjlyGthZ4loXcRHR';
const RSA_MODULUS = 'bef300cfa40f68ae05c916b6595e36c44d5a5d688955dba02eab8ebe577a254a29b2401a537ca10a2942dc680f9c679a1750167ba35683563ec811a74128e1f67820d4c9d7c9f4f00180b76e5baebcb3c8eb6ea415336bf330ee85dac5bfdb759ce2f6acd117b3f7d3825a0aa712722f9b142e33896b28ed3072f5f4dba89cd9';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_6_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 amap/12.13.1.2034 AliApp(amap/12.13.1.2034) NetType/WiFi';

function notify(title, body) {
  $notification.post(title, '', body || '');
}

function todayLabel() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}月${p(d.getDate())}日`;
}

// ---------- 抓 CK ----------
function captureCredential() {
  const req = $request || {};
  if (!req.url || req.method === 'OPTIONS') return;
  let ck = null;
  let from = '';
  if (/\/common\/(alipaymini|wxmini)\?_ENCRYPT=/.test(req.url)) {
    // 小程序端：_ENCRYPT 为 base64 的 userId/deviceId/sessionId 串
    let raw = req.url.split('_ENCRYPT=')[1].split('&')[0];
    try { raw = decodeURIComponent(raw); } catch (e) { /* 已是明文 base64 */ }
    const obj = {};
    base64Decode(raw).split('&').forEach((item) => {
      const i = item.indexOf('=');
      if (i > 0) obj[item.slice(0, i)] = item.slice(i + 1);
    });
    ck = { userId: obj.userId, adiu: obj.deviceId, sessionid: obj.sessionId };
    from = '小程序';
  } else if (typeof $response !== 'undefined' && $response.body) {
    // 响应体带 uid/adiu，sessionid 在请求头或 Cookie 里
    let content = {};
    try { content = (JSON.parse($response.body) || {}).content || {}; } catch (e) { return; }
    const headers = {};
    Object.keys(req.headers || {}).forEach((k) => { headers[k.toLowerCase()] = req.headers[k]; });
    let sessionid = headers.sessionid || '';
    if (!sessionid && headers.cookie) {
      const m = headers.cookie.match(/(?:^|;\s*)sessionid=([^;]+)/);
      if (m) sessionid = m[1];
    }
    ck = { userId: content.uid, adiu: content.adiu, sessionid };
    from = '高德地图';
  }
  if (!ck || !ck.userId || !ck.adiu || !ck.sessionid || String(ck.sessionid).length <= 30) {
    console.log('本次请求未带完整登录信息，未抓取');
    return;
  }
  const value = JSON.stringify(ck);
  if ($persistentStore.read(CK_KEY) === value) {
    console.log('登录信息已是最新，无需更新');
    return;
  }
  $persistentStore.write(value, CK_KEY);
  console.log(`CK 获取成功，来源：${from}`);
  notify('高德打车签到', `✅ CK 获取成功（来源：${from}），可关闭 GetCookie`);
}

// ---------- 请求构造 ----------
function form(obj) {
  return Object.keys(obj).sort().map((k) => `${k}=${obj[k]}`).join('&');
}

function randomKey() {
  const chars = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678';
  let key = '';
  for (let i = 0; i < 16; i++) key += chars.charAt(Math.floor(Math.random() * chars.length));
  return key;
}

function buildRequest(path, extra, ck, end, channelOverride) {
  const key = randomKey();
  const channel = channelOverride || end.channel;
  const sign = md5(channel + SIGN_SALT).toUpperCase();
  const query = form({
    adiu: ck.adiu,
    node: end.node,
    env: 'prod',
    xck_channel: 'default',
    xck: encodeURIComponent(rsaEncrypt(key)),
    in: encodeURIComponent(xxteaEncrypt(form({ channel, sign }), key)),
  });
  const bodyObj = Object.assign({
    bizVersion: '080700',
    h5version: '8.87.10',
    platform: 'ios',
    tid: ck.adiu,
    eId: '',
    adiu: ck.adiu,
    diu: ck.adiu,
    imei: ck.adiu,
    idfa: ck.adiu,
    enterprise: '0',
    ts: Date.now(),
    uid: ck.userId,
    userId: ck.userId,
    channel,
    dip: '20020',
    adCode: '',
    actID: end.actID,
    node: end.node,
    sign,
  }, extra);
  return {
    url: `https://${end.host}${path}?${query}`,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': UA,
      sessionid: ck.sessionid,
    },
    body: `in=${encodeURIComponent(xxteaEncrypt(form(bodyObj), key))}`,
  };
}

function post(req) {
  return new Promise((resolve) => {
    $httpClient.post(req, (err, resp, data) => {
      if (err) return resolve({ error: String(err && err.message ? err.message : err) });
      let obj = null;
      try { obj = JSON.parse(data); } catch (e) { /* 非 JSON 按网络异常处理 */ }
      if (!obj) return resolve({ error: `响应异常（HTTP ${resp && resp.status ? resp.status : '?'}）` });
      resolve({ obj });
    });
  });
}

function isAuthFail(message) {
  return /not\s*login|login|登录|登陆|会话|session|过期|失效|未授权|unauthor/i.test(String(message || ''));
}

// ---------- 签到 ----------
async function queryToday(end, ck) {
  const show = await post(buildRequest('/ws/car-place/show', {
    playTypes: 'dailySign',
    playIDs: end.playID,
  }, ck, end));
  if (show.error) return { error: `查询失败：${show.error}` };
  const obj = show.obj;
  if (String(obj.code) !== '1') {
    return { error: isAuthFail(obj.message) ? 'CK 已失效' : `查询失败：${obj.message || `code=${obj.code}`}` };
  }
  const daily = obj.data && obj.data.playMap && obj.data.playMap.dailySign;
  if (!obj.data || !obj.data.actID || !daily || !Array.isArray(daily.signList)) {
    return { error: '活动数据异常，活动可能已变更' };
  }
  const today = daily.signList.find((t) => t && t.date === todayLabel());
  if (!today) return { error: '未找到今日签到数据，活动可能已变更' };
  return { daily, today };
}

async function signOneEnd(end, ck) {
  if (end.directSign) {
    // 会员中心查询接口参数与旧渠道不同（实测返回 202），直接签到；
    // 签名随 channel 变，逐个候选试，签名不对就换下一个
    const channels = [end.channel, 'vip', 'member', 'amap_vip', 'dache', 'car', 'h5'];
    let lastMessage = '';
    for (const channel of channels) {
      const done = await post(buildRequest(end.signPath, {
        playID: end.playID, signType: '1', div: '',
      }, ck, end, channel));
      if (done.error) return `❌ ${end.name}：签到请求失败：${done.error}`;
      const obj = done.obj;
      const data = obj.data || {};
      if (String(obj.code) === '1' && Number(data.signResult) === 1) {
        const amount = data.award && data.award.amount;
        return `✅ ${end.name}：签到成功（${todayLabel()}${amount != null ? `，奖励 ${amount} 里程` : ''}）`;
      }
      if (/已签|重复/.test(String(obj.message || ''))) {
        return `✅ ${end.name}：今日已签到（${todayLabel()}）`;
      }
      if (isAuthFail(obj.message)) return `❌ ${end.name}：CK 已失效`;
      lastMessage = obj.message || `code=${obj.code}`;
      if (!/signature/i.test(lastMessage)) break;
    }
    return `❌ ${end.name}：签到失败：${lastMessage}`;
  }
  const { daily, today, error } = await queryToday(end, ck);
  if (error) return `❌ ${end.name}：${error}`;
  const award = today.award && today.award.amount != null ? `，奖励 ${today.award.amount} 里程` : '';
  if (Number(today.isSign) === 1) return `✅ ${end.name}：今日已签到（${today.date}${award}）`;

  const done = await post(buildRequest(end.signPath, {
    playID: end.playID,
    signTerm: daily.signTerm,
    signType: '1',
    signDay: today.day,
    div: '',
  }, ck, end));
  if (done.error) return `❌ ${end.name}：签到请求失败：${done.error}`;
  const obj = done.obj;
  if (String(obj.code) === '1') {
    // 复查服务器确认真签上，防止接口报成功但 App 没生效
    const verify = await queryToday(end, ck);
    if (verify.today && Number(verify.today.isSign) === 1) {
      return `✅ ${end.name}：签到成功（${today.date}${award}）`;
    }
    return `❌ ${end.name}：签到未生效，服务器仍显示今日未签到`;
  }
  if (/已签|重复/.test(String(obj.message || ''))) {
    return `✅ ${end.name}：今日已签到（${today.date}${award}）`;
  }
  if (isAuthFail(obj.message)) return `❌ ${end.name}：CK 已失效`;
  return `❌ ${end.name}：签到失败：${obj.message || `code=${obj.code}`}`;
}

async function runSignIn() {
  let ck = null;
  try { ck = JSON.parse($persistentStore.read(CK_KEY) || 'null'); } catch (e) { ck = null; }
  if (!ck || !ck.sessionid || String(ck.sessionid).length <= 30) {
    console.log('未获取 CK，请开启 GetCookie 进打车福利中心抓取');
    notify('高德打车签到', '❌ 未获取 CK，请开启 GetCookie 进打车福利中心抓取');
    return;
  }
  const lines = [];
  for (const end of ENDS) {
    const line = await signOneEnd(end, ck);
    console.log(line.replace(/^\S+ /, ''));
    lines.push(line);
  }
  if (lines.every((line) => line.includes('CK 已失效'))) {
    notify('高德打车签到', '❌ CK 已失效，请开启 GetCookie 进打车福利中心重新抓取');
  } else {
    notify('高德打车签到', lines.join('\n'));
  }
}

// ---------- 加密（XXTEA / RSA PKCS#1 v1.5 / MD5 / Base64） ----------
function utf8Bytes(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const c2 = str.charCodeAt(++i);
      c = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff);
      bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    } else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return bytes;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64Encode(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? B64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? B64[c & 63] : '=';
  }
  return out;
}

function base64Decode(str) {
  const clean = String(str).replace(/[^A-Za-z0-9+/=]/g, '');
  let out = '';
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64.indexOf(clean[i]);
    const b = B64.indexOf(clean[i + 1]);
    const c = clean[i + 2] === '=' ? -1 : B64.indexOf(clean[i + 2]);
    const d = clean[i + 3] === '=' ? -1 : B64.indexOf(clean[i + 3]);
    if (a < 0 || b < 0) break;
    out += String.fromCharCode((a << 2) | (b >> 4));
    if (c >= 0) out += String.fromCharCode(((b & 15) << 4) | (c >> 2));
    if (d >= 0) out += String.fromCharCode(((c & 3) << 6) | d);
  }
  return out;
}

function xxteaEncrypt(text, keyText) {
  const data = utf8Bytes(text);
  data.push(0); // 与原实现一致：明文带尾随零字节
  const keyBytes = utf8Bytes(keyText);
  while (keyBytes.length < 16) keyBytes.push(0);
  const k = [0, 1, 2, 3].map((i) =>
    (keyBytes[i * 4] | (keyBytes[i * 4 + 1] << 8) | (keyBytes[i * 4 + 2] << 16) | (keyBytes[i * 4 + 3] << 24)) | 0);
  const n = Math.floor(data.length / 4) + 1;
  const pad = 4 - (data.length % 4);
  const v = new Array(n).fill((pad | (pad << 8) | (pad << 16) | (pad << 24)) | 0);
  data.forEach((byte, i) => {
    v[i >> 2] = (v[i >> 2] & ~(0xff << ((i & 3) << 3))) | (byte << ((i & 3) << 3));
  });
  const mx = (sum, y, z, p, e) =>
    ((((z >>> 5) ^ (y << 2)) + ((y >>> 3) ^ (z << 4))) ^ ((sum ^ y) + (k[(p & 3) ^ e] ^ z))) | 0;
  let rounds = Math.floor(6 + 52 / n);
  let sum = 0;
  let z = v[n - 1];
  while (rounds-- > 0) {
    sum = (sum + 0x9e3779b9) | 0;
    const e = (sum >>> 2) & 3;
    for (let p = 0; p < n - 1; p++) {
      const y = v[p + 1];
      v[p] = (v[p] + mx(sum, y, z, p, e)) | 0;
      z = v[p];
    }
    const y = v[0];
    v[n - 1] = (v[n - 1] + mx(sum, y, z, n - 1, e)) | 0;
    z = v[n - 1];
  }
  const bytes = [];
  v.forEach((word) => {
    bytes.push(word & 0xff, (word >> 8) & 0xff, (word >> 16) & 0xff, (word >> 24) & 0xff);
  });
  return base64Encode(bytes);
}

function rsaEncrypt(text) {
  const msg = utf8Bytes(text);
  const size = 128; // 1024 位公钥
  const psLen = size - msg.length - 3;
  const bytes = [0, 2];
  for (let i = 0; i < psLen; i++) bytes.push(1 + Math.floor(Math.random() * 255));
  bytes.push(0, ...msg);
  let m = 0n;
  bytes.forEach((b) => { m = (m << 8n) | BigInt(b); });
  const modulus = BigInt(`0x${RSA_MODULUS}`);
  let result = 1n;
  let base = m % modulus;
  let exp = 65537n;
  while (exp > 0n) {
    if (exp & 1n) result = (result * base) % modulus;
    base = (base * base) % modulus;
    exp >>= 1n;
  }
  const out = new Array(size).fill(0);
  for (let i = size - 1; i >= 0 && result > 0n; i--) {
    out[i] = Number(result & 0xffn);
    result >>= 8n;
  }
  return base64Encode(out);
}

function md5(input) {
  const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
  const K = [];
  for (let i = 0; i < 64; i++) K.push(Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0);
  const bytes = utf8Bytes(input);
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 0; i < 8; i++) bytes.push(Math.floor(bitLen / Math.pow(2, 8 * i)) & 0xff);
  let a0 = 0x67452301 | 0;
  let b0 = 0xefcdab89 | 0;
  let c0 = 0x98badcfe | 0;
  let d0 = 0x10325476 | 0;
  const rotl = (x, c) => (x << c) | (x >>> (32 - c));
  for (let chunk = 0; chunk < bytes.length; chunk += 64) {
    const M = [];
    for (let i = 0; i < 16; i++) {
      const j = chunk + i * 4;
      M.push((bytes[j] | (bytes[j + 1] << 8) | (bytes[j + 2] << 16) | (bytes[j + 3] << 24)) | 0);
    }
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;
    for (let i = 0; i < 64; i++) {
      let F;
      let g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + M[g]) | 0;
      A = D;
      D = C;
      C = B;
      B = (B + rotl(F, S[i])) | 0;
    }
    a0 = (a0 + A) | 0;
    b0 = (b0 + B) | 0;
    c0 = (c0 + C) | 0;
    d0 = (d0 + D) | 0;
  }
  return [a0, b0, c0, d0].map((word) =>
    [0, 8, 16, 24].map((shift) => ((word >> shift) & 0xff).toString(16).padStart(2, '0')).join('')).join('');
}

// ---------- 入口 ----------
(async () => {
  try {
    if (typeof $request !== 'undefined') {
      console.log(`版本 ${VERSION}，获取高德打车 CK`);
      captureCredential();
    } else {
      console.log(`版本 ${VERSION}，开始执行高德打车签到`);
      await runSignIn();
    }
  } catch (e) {
    console.log(`高德打车签到异常：${e && e.message ? e.message : e}`);
    if (typeof $request === 'undefined') notify('高德打车签到', '❌ 脚本异常，请查看日志');
  } finally {
    $done({});
  }
})();
