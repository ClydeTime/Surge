/*
高德打车签到 — Surge 版
来源: 灰佬（苍井灰灰）
参考: https://raw.githubusercontent.com/wf021325/qx/master/task/ampDache.js
适配: MartinsKing
版本: v1.7.0（2026-12-21）

用法: 开启 GetCookie，进高德打车福利中心抓 CK 后关闭；
每天 00:01 自动签到，09:01 兜底。
*/

const VERSION = 'v1.7.0';
const CK_KEY = 'GD_Val';
// 只签旧渠道。会员中心带设备字段后真机仍返回 202（2026-12-20 18:25 实测），
// 差异未定位前不上线，避免每天误报；设备字段抓取保留，供后续定位。
// 会员中心参数来自 2026-12-20 页面抓包：活动「【2026】福利中心签到活动」，
// channel=h5_common（页面 JS getCommonParams），node=amap。
// 此前查询返回 202 的差异：真实请求体带设备字段 cifa（约 200 字符）/div/dibv，
// 脚本没带，请求体短约 360 字节。cifa 等字段在抓 CK 的响应里就有，顺带存下。
const MEMBER_END = { name: '会员中心', host: 'm5-zb.amap.com', node: 'amap', channel: 'h5_common',
  actID: '5Xb6fVEpEXs', playID: '5Xb6fVQMzVS', signPath: '/ws/car-place/activity/daily_sign/do_sign',
  needsDevice: true };
const ENDS = [
  { name: '旧渠道', host: 'm5.amap.com', node: 'Amap', channel: 'amap',
    actID: '5DRBxfzndQq', playID: '5DRBxfFiaXN', signPath: '/ws/alice/activity/daily_sign/do_sign' },
];
const SIGN_SALT = '@oEEln6dQJK7lRfGxQjlyGthZ4loXcRHR';
// H5 network module channel key (PL-...chunk-vendors.js, 10.10.16).
const H5_COMMON_SIGN_KEY = 'oEEln6dQJK7lRfGxQjlyGthZ4loXcRHR';
const RSA_MODULUS = 'bef300cfa40f68ae05c916b6595e36c44d5a5d688955dba02eab8ebe577a254a29b2401a537ca10a2942dc680f9c679a1750167ba35683563ec811a74128e1f67820d4c9d7c9f4f00180b76e5baebcb3c8eb6ea415336bf330ee85dac5bfdb759ce2f6acd117b3f7d3825a0aa712722f9b142e33896b28ed3072f5f4dba89cd9';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_6_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 amap/12.13.1.2034 AliApp(amap/12.13.1.2034) NetType/WiFi';
// 会员中心是新版 H5，UA 版本与页面抓包对齐（不带设备标识串）
const UA_MEMBER = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 amap/17.06.1.2019 AliApp(amap/17.06.1.2019) NetType/WiFi';

function notify(title, body) {
  $notification.post(title, '', body || '');
}

function todayLabel() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}月${p(d.getDate())}日`;
}

// ---------- 抓 CK ----------
const MEMBER_SHOW_TEMPLATE = {"url": "https://m5-zb.amap.com/ws/car-place/show?adiu=r9acbi43cf331c217514a234476b5d&node=amap&env=prod&xck_channel=default&xck=RYIvmcKsPq0GbBQb5VY8pwxfMvGjwON2Trt%2BPNw9HieyyOqRIk90CJ5OYP3EKvYyhxloklY3MmXcds%2FNBnrvrqpiNtldUk3PR%2BsSHhuNf1RoV%2BCiI9OC6ahIeZoOPElfM7FpF0ZqjymNpxrZ8xfyFBOcB0uwcpKM%2FomD0wPrILE%3D&in=ktwhvAfc8QVaIV12Y2ffpUG2qq59XDL4OVkjYf4TiGCgYT3XUJkHcLtFqXpqJoqn43LP3SnN562fclz9", "headers": {"content-type": "application/x-www-form-urlencoded", "accept": "application/json, text/plain, */*", "sec-fetch-site": "same-site", "priority": "u=3, i", "accept-language": "zh-CN,zh-Hans;q=0.9", "sec-fetch-mode": "cors", "origin": "https://dache.amap.com", "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 amap/17.06.1.2019 AliApp(amap/17.06.1.2019) NetType/4G Mac=JbZQ4iuf+19vsuztVT8NFhN7/XfLBqMlGi9zzGQ8coFsB6YLiWXkYEshcn2TfQRr8WmpixUcsd/4nUfSosTUsvO03TFjB9MEvrHKFqlq5wo9627IzVZgsVvOVpwllPh9PSlPJIWWCFprttI3MaXOH/cRqNoVzPEY2s+FDElzU+NQvQ0FCcXjLl97jMU06ZiSWY5MrUVQuoq2y0gcMoptRwKDTvptq853O03te5OOpFOx1afkGrbQZipU2VmEXXl5g+/+r3EG+qlJqBwk9XRojR0ul0xzt8/3MPUVWA==", "referer": "https://dache.amap.com/", "sec-fetch-dest": "empty"}, "body": "in=3HuyFtQJ66XTW8hXVOwgzMNgbzNkgmxLopoT%2BceBnShnpzHRfoRM8DJwRQdJsaqmC1ea8XwjK1TFuIpFt2P3%2Bs%2Bzh6XunLVwshLowoj7tRJ7Z7xdw1ojxQpSqhvIfBeU5pDtphl28bGPHsyYIrL5w3Nj2%2FVCAdCcXacZlOmx19tQ2%2FnOoXzDU6IjZML196cCooCz42k9pP%2BGE1evjSJMIH2fiw2OeuRA7sUyR%2F0fqKe41aUJk8IIJ28vXQsVFyHImpZPajp4FaFyefx7oU%2Bgcl%2FvNlmAHlsRRTO1QPiCItJb4jQMnSCNJoLhGHn%2FByqPKQlgixJ6Qj2wWEm%2B8XM3ACnk9YvMDbLU0hUB0vj2CckTPs6UZgsesQ2YacyzebpEYkV9G7duRAoCEEET955nNHHINg0I0RS97ZpaNrAZfH8XH33Ln2SAEq3ORQRRxzUZCHasPULdtho5Uel0sEwGIkKW0Exf7nbepbChVKv5%2BQnTw%2BCGTV7%2B5r30WdNJV5wgGZg0mqL0kj5YAMFOwJirp3D5cNhHVmBEYZPgqFFt0TkNmzRWZ%2BVsWnc6k5EFF16rFMSvhwv0PPEKWnQCxu3ejWtMYi5cbHuE8Ryl%2FfKImQypdhwW3eb%2FIyr%2FjkqLh%2FSE41%2Fvrakv6y%2BS3TdOi5hNynL%2FXTfWQzK041dlKZ2%2BiLss%2BUjv%2BQbt338v7i6hoHGNcydkQzoqL0UZthBOKGXMptdiySv4NfqkpKrzHEO9AqyZiR7gYkbvmv2lDKEbXCrLJFy%2FmP4mrafmq3ZOjhVe0FcR83UeBcVT680gZJ58TYzrQoxrs7H2SQ51LvlS%2B1WYVXK8tP75OuGKQ8oPWLpEZy1%2F4NA0YY14rXGA8gDSJP1B3XF9VpojGB308qZyTGRLLvgmxD6YYVthmOyQQOC1RBYFYzq9bX6ZtWZMk%2BAreii5xzdqrh9NavGzP6byllXolv4mCijAEDiQ03PSbfPN3iIhcO2PsSIF%2FxLsSWMpyQnc7RtSRxnXCg%3D%3D"};
const MEMBER_SHOW_KEY = 'GD_member_show';
const MEMBER_SIGN_KEY = 'GD_member_sign';

function captureMemberRequest(req) {
  const isShow = /m5-zb\.amap\.com\/ws\/car-place\/show/.test(req.url);
  const isSign = /m5-zb\.amap\.com\/ws\/car-place\/activity\/daily_sign\/do_sign/.test(req.url);
  if (!isShow && !isSign) return false;
  const headers = {};
  Object.keys(req.headers || {}).forEach((k) => {
    if (!/^(host|content-length|connection|accept-encoding)$/i.test(k)) headers[k] = req.headers[k];
  });
  const saved = JSON.stringify({ url: req.url, headers, body: req.body || '' });
  const key = isShow ? MEMBER_SHOW_KEY : MEMBER_SIGN_KEY;
  if ($persistentStore.read(key) !== saved) {
    $persistentStore.write(saved, key);
    console.log(isShow ? '会员中心查询请求已存' : '会员中心签到请求已存');
    notify('高德打车签到', isShow
      ? '✅ 会员中心查询请求已存，可关闭 GetCookie 后手动跑验证'
      : '✅ 会员中心签到请求已存');
  }
  return true;
}

function captureCredential() {
  const req = $request || {};
  if (!req.url || req.method === 'OPTIONS') return;
  if (captureMemberRequest(req)) return;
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
    // 会员中心要的设备字段就在这个响应里，顺带存（cifa/div/dibv/adcode）
    ['cifa', 'div', 'dibv'].forEach((k) => { if (content[k]) ck[k] = content[k]; });
    if (content.adcode) ck.adcode = String(content.adcode);
    from = '高德地图';
  }
  if (!ck || !ck.userId || !ck.adiu || !ck.sessionid || String(ck.sessionid).length <= 30) {
    console.log('本次请求未带完整登录信息，未抓取');
    return;
  }
  // 与已存的合并：本次没抓到的字段（如设备字段）保留旧值，不冲掉
  let old = {};
  try { old = JSON.parse($persistentStore.read(CK_KEY) || '{}') || {}; } catch (e) { old = {}; }
  const merged = Object.assign({}, old, ck);
  const value = JSON.stringify(merged);
  if ($persistentStore.read(CK_KEY) === value) {
    console.log(`登录信息已是最新${merged.cifa ? '，设备字段已存' : ''}`);
    return;
  }
  $persistentStore.write(value, CK_KEY);
  console.log(`CK 获取成功，来源：${from}${merged.cifa ? '，设备字段已存' : ''}`);
  notify('高德打车签到', merged.cifa
    ? `✅ CK 获取成功（来源：${from}），设备字段已存，可关闭 GetCookie`
    : `⚠️ CK 获取成功（来源：${from}），设备字段还没存上，先别关 GetCookie，在福利中心停几秒`);
}

// ---------- 请求构造 ----------
function form(obj) {
  return Object.keys(obj).sort().map((k) => `${k}=${obj[k]}`).join('&');
}

function encodedForm(obj) {
  const values = {};
  Object.keys(obj).forEach((key) => { values[key] = encodeURIComponent(obj[key]); });
  return form(values);
}

function requestSign(channel, signValues, order) {
  if (channel === 'h5_common') {
    return md5(order.map((key) => signValues[key]).join('')
      + `@${H5_COMMON_SIGN_KEY}`).toUpperCase();
  }
  return md5(channel + SIGN_SALT).toUpperCase();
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
  const signFields = {};
  if (channel === 'h5_common') {
    Object.keys(extra || {}).forEach((name) => {
      if (name === 'channel' || name === 'playID' || name === 'signTerm' || name === 'ts') {
        signFields[name] = extra[name];
      }
    });
    signFields.channel = channel;
  }
  const signOrder = path.includes('do_sign')
    ? ['channel', 'signTerm', 'ts'] : ['channel', 'playID', 'ts'];
  const sign = requestSign(channel, signFields,
    signOrder.filter((name) => signFields[name] != null));
  const signedQuery = channel === 'h5_common'
    ? Object.assign({}, signFields, { sign })
    : { channel, sign };
  const query = form({
    adiu: ck.adiu,
    node: end.node,
    env: 'prod',
    xck_channel: 'default',
    xck: encodeURIComponent(rsaEncrypt(key)),
    in: encodeURIComponent(xxteaEncrypt(channel === 'h5_common'
      ? encodedForm(signedQuery) : form(signedQuery), key)),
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
  }, end.needsDevice ? {
    // 会员中心公共参数按页面 JS getCommonParams 对齐，设备字段用抓 CK 时存的
    bizVersion: '100100',
    h5version: '10.10.16',
    adcode: ck.adcode || '',
    adCode: ck.adcode || '',
    app_lang: 'zh-Hans',
    biz_lang: 'zh-Hans',
    i18n_tz_offset: '28800000',
    i18n_zone: '156',
    cifa: ck.cifa || '',
    div: ck.div || '',
    dibv: ck.dibv || '',
  } : {}, extra);
  if (end.needsDevice) { delete bodyObj.dip; }
  const encryptedBody = channel === 'h5_common' ? encodedForm(bodyObj) : form(bodyObj);
  return {
    url: `https://${end.host}${path}?${query}`,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': end.needsDevice ? UA_MEMBER : UA,
      sessionid: ck.sessionid,
      ...(end.host === 'm5-zb.amap.com'
        ? { Origin: 'https://dache.amap.com', Referer: 'https://dache.amap.com/',
            Accept: 'application/json, text/plain, */*',
            'Accept-Language': 'zh-CN,zh-Hans;q=0.9',
            Cookie: `sessionid=${ck.sessionid}` } : {}),
    },
    body: `in=${encodeURIComponent(xxteaEncrypt(encryptedBody, key))}`,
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
    // New H5 welfare code calls getLaunchNewTerm with singular playID and a
    // fresh timestamp. Keep playIDs for the legacy endpoint compatibility.
    playID: end.playID,
    playTypes: 'dailySign',
    playIDs: end.playID,
    ts: Date.now(),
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
  if (end.needsDevice && !ck.cifa) {
    return `⚠️ ${end.name}：还没抓到设备字段，开启 GetCookie 进福利中心一次即可`;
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
    // 旧渠道原参数 div 为空；会员中心必须保留抓到的设备 div，不能被这里覆盖
    div: end.needsDevice ? (ck.div || '') : '',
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

async function signMember(ck) {
  let showReq = null;
  try { showReq = JSON.parse($persistentStore.read(MEMBER_SHOW_KEY) || 'null'); } catch (e) { showReq = null; }
  if (!showReq) {
    // 内置 2026-12-20 抓包的查询请求模板（已去掉会话头，运行时注入当前 sessionid；
    // 本地重放实测 code=1）。抓到更新的请求时优先用新的。
    showReq = JSON.parse(JSON.stringify(MEMBER_SHOW_TEMPLATE));
    showReq.headers.sessionid = ck.sessionid || '';
    showReq.headers.Cookie = `sessionid=${ck.sessionid || ''}`;
  }
  const query = async () => {
    const r = await post(showReq);
    if (r.error) return { error: r.error };
    const daily = r.obj.data && r.obj.data.playMap && r.obj.data.playMap.dailySign;
    if (String(r.obj.code) !== '1' || !daily || !Array.isArray(daily.signList)) {
      return { error: r.obj.message || `code=${r.obj.code}` };
    }
    const today = daily.signList.find((t) => t && t.date === todayLabel());
    return today ? { today, daily } : { error: '未找到今日签到数据' };
  };
  let q = await query();
  if (q.error) return `❌ 会员中心：查询失败：${q.error}`;
  const award = q.today.award && q.today.award.amount != null ? `，奖励 ${q.today.award.amount} 里程` : '';
  if (Number(q.today.isSign) === 1) return `✅ 会员中心：今日已签到（${q.today.date}${award}）`;
  const done = await post(buildRequest(MEMBER_END.signPath, {
    playID: MEMBER_END.playID,
    signTerm: q.daily.signTerm,
    signType: '1',
    signDay: q.today.day,
    ts: Math.floor(Date.now() / 1000),
    miniApp: '1',
    div: ck.div || '',
  }, ck, MEMBER_END));
  if (done.error) return `❌ 会员中心：签到请求失败：${done.error}`;
  q = await query();
  if (q.today && Number(q.today.isSign) === 1) {
    return `✅ 会员中心：签到成功（${q.today.date}${award}）`;
  }
  return `❌ 会员中心：签到未生效（${done.obj.message || `code=${done.obj.code}`}），需在 App 里手动签`;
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
  const memberLine = await signMember(ck);
  console.log(memberLine.replace(/^\S+ /, ''));
  lines.push(memberLine);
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
