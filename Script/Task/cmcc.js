/*
中国移动签到 — Surge 版
来源: ZenmoFeiShi/Qx（TG@ZenMoFiShi）
原重写: https://raw.githubusercontent.com/ZenmoFeiShi/Qx/main/docs/qx/cmcc-sign.snippet
适配: MartinsKing
版本: v1.1.3（2026-12-23）

用法: 装 CMCC-AutoSign 模块或签到合集（二选一），CK 抓取常开，只命中登录与签到接口；
冷启动中国移动 App 一次保存自动登录模板，再进「我的 → 签到有礼」签到页一次，
周三充值日打卡需再进一次周三充值日页面抓活动会话；
每天 08:05 自动签到、领取可领奖励并完成周三充值日打卡。
*/

// ---------- AES / Base64 / UTF-8 / MD5（原作者实现） ----------

var CM_AES = (function () {
  var S = new Uint8Array(256), I = new Uint8Array(256), d = new Uint8Array(256);
  var i, x = 0, xi = 0;
  for (i = 0; i < 256; i++) d[i] = i < 128 ? i << 1 : (i << 1) ^ 0x11b;
  for (i = 0; i < 256; i++) {
    var s = xi ^ (xi << 1) ^ (xi << 2) ^ (xi << 3) ^ (xi << 4);
    s = (s >>> 8) ^ (s & 255) ^ 0x63;
    S[x] = s;
    I[s] = x;
    var x2 = d[x], x4 = d[x2], x8 = d[x4];
    if (!x) { x = xi = 1; } else { x = x2 ^ d[d[d[x8 ^ x2]]]; xi ^= d[d[xi]]; }
  }
  var T = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  var U = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  for (i = 0; i < 256; i++) {
    var a = S[i], a2 = d[a], a3 = a2 ^ a;
    var t = ((a2 << 24) | (a << 16) | (a << 8) | a3) >>> 0;
    T[0][i] = t; T[1][i] = ((t >>> 8) | (t << 24)) >>> 0; T[2][i] = ((t >>> 16) | (t << 16)) >>> 0; T[3][i] = ((t >>> 24) | (t << 8)) >>> 0;
    var b = I[i], b2 = d[b], b4 = d[b2], b8 = d[b4];
    var m9 = b8 ^ b, mb = b8 ^ b2 ^ b, md = b8 ^ b4 ^ b, me = b8 ^ b4 ^ b2;
    var u = ((me << 24) | (m9 << 16) | (md << 8) | mb) >>> 0;
    U[0][i] = u; U[1][i] = ((u >>> 8) | (u << 24)) >>> 0; U[2][i] = ((u >>> 16) | (u << 16)) >>> 0; U[3][i] = ((u >>> 24) | (u << 8)) >>> 0;
  }
  function expand(k) {
    var w = new Uint32Array(44), r = 1;
    for (var n = 0; n < 4; n++) w[n] = ((k[n * 4] << 24) | (k[n * 4 + 1] << 16) | (k[n * 4 + 2] << 8) | k[n * 4 + 3]) >>> 0;
    for (n = 4; n < 44; n++) {
      var v = w[n - 1];
      if (n % 4 === 0) {
        v = ((S[(v >>> 16) & 255] << 24) | (S[(v >>> 8) & 255] << 16) | (S[v & 255] << 8) | S[v >>> 24]) ^ (r << 24);
        r = d[r] & 255;
      }
      w[n] = (w[n - 4] ^ v) >>> 0;
    }
    return w;
  }
  function invExpand(w) {
    var o = new Uint32Array(44);
    for (var r = 0; r <= 10; r++) {
      for (var c = 0; c < 4; c++) {
        var v = w[(10 - r) * 4 + c];
        o[r * 4 + c] = (r === 0 || r === 10) ? v : (U[0][S[v >>> 24]] ^ U[1][S[(v >>> 16) & 255]] ^ U[2][S[(v >>> 8) & 255]] ^ U[3][S[v & 255]]) >>> 0;
      }
    }
    return o;
  }
  function be(b, p) { return ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0; }
  function put(b, p, v) { b[p] = v >>> 24; b[p + 1] = (v >>> 16) & 255; b[p + 2] = (v >>> 8) & 255; b[p + 3] = v & 255; }
  function encrypt(pt, key, iv) {
    var w = expand(key), pad = 16 - (pt.length % 16), n = pt.length + pad, out = new Uint8Array(n);
    out.set(pt);
    for (var i = pt.length; i < n; i++) out[i] = pad;
    var c0 = be(iv, 0), c1 = be(iv, 4), c2 = be(iv, 8), c3 = be(iv, 12);
    var T0 = T[0], T1 = T[1], T2 = T[2], T3 = T[3];
    for (var p = 0; p < n; p += 16) {
      var a = (be(out, p) ^ c0 ^ w[0]) >>> 0, b = (be(out, p + 4) ^ c1 ^ w[1]) >>> 0, c = (be(out, p + 8) ^ c2 ^ w[2]) >>> 0, e = (be(out, p + 12) ^ c3 ^ w[3]) >>> 0;
      var k = 4;
      for (var r = 1; r < 10; r++) {
        var a1 = T0[a >>> 24] ^ T1[(b >>> 16) & 255] ^ T2[(c >>> 8) & 255] ^ T3[e & 255] ^ w[k++];
        var b1 = T0[b >>> 24] ^ T1[(c >>> 16) & 255] ^ T2[(e >>> 8) & 255] ^ T3[a & 255] ^ w[k++];
        var c1x = T0[c >>> 24] ^ T1[(e >>> 16) & 255] ^ T2[(a >>> 8) & 255] ^ T3[b & 255] ^ w[k++];
        var e1 = T0[e >>> 24] ^ T1[(a >>> 16) & 255] ^ T2[(b >>> 8) & 255] ^ T3[c & 255] ^ w[k++];
        a = a1 >>> 0; b = b1 >>> 0; c = c1x >>> 0; e = e1 >>> 0;
      }
      c0 = (((S[a >>> 24] << 24) | (S[(b >>> 16) & 255] << 16) | (S[(c >>> 8) & 255] << 8) | S[e & 255]) ^ w[k++]) >>> 0;
      c1 = (((S[b >>> 24] << 24) | (S[(c >>> 16) & 255] << 16) | (S[(e >>> 8) & 255] << 8) | S[a & 255]) ^ w[k++]) >>> 0;
      c2 = (((S[c >>> 24] << 24) | (S[(e >>> 16) & 255] << 16) | (S[(a >>> 8) & 255] << 8) | S[b & 255]) ^ w[k++]) >>> 0;
      c3 = (((S[e >>> 24] << 24) | (S[(a >>> 16) & 255] << 16) | (S[(b >>> 8) & 255] << 8) | S[c & 255]) ^ w[k++]) >>> 0;
      put(out, p, c0); put(out, p + 4, c1); put(out, p + 8, c2); put(out, p + 12, c3);
    }
    return out;
  }
  function decrypt(ct, key, iv) {
    if (!ct.length || ct.length % 16) return null;
    var w = invExpand(expand(key)), out = new Uint8Array(ct.length);
    var c0 = be(iv, 0), c1 = be(iv, 4), c2 = be(iv, 8), c3 = be(iv, 12);
    var U0 = U[0], U1 = U[1], U2 = U[2], U3 = U[3];
    for (var p = 0; p < ct.length; p += 16) {
      var n0 = be(ct, p), n1 = be(ct, p + 4), n2 = be(ct, p + 8), n3 = be(ct, p + 12);
      var a = (n0 ^ w[0]) >>> 0, b = (n1 ^ w[1]) >>> 0, c = (n2 ^ w[2]) >>> 0, e = (n3 ^ w[3]) >>> 0;
      var k = 4;
      for (var r = 1; r < 10; r++) {
        var a1 = U0[a >>> 24] ^ U1[(e >>> 16) & 255] ^ U2[(c >>> 8) & 255] ^ U3[b & 255] ^ w[k++];
        var b1 = U0[b >>> 24] ^ U1[(a >>> 16) & 255] ^ U2[(e >>> 8) & 255] ^ U3[c & 255] ^ w[k++];
        var c1x = U0[c >>> 24] ^ U1[(b >>> 16) & 255] ^ U2[(a >>> 8) & 255] ^ U3[e & 255] ^ w[k++];
        var e1 = U0[e >>> 24] ^ U1[(c >>> 16) & 255] ^ U2[(b >>> 8) & 255] ^ U3[a & 255] ^ w[k++];
        a = a1 >>> 0; b = b1 >>> 0; c = c1x >>> 0; e = e1 >>> 0;
      }
      var o0 = ((I[a >>> 24] << 24) | (I[(e >>> 16) & 255] << 16) | (I[(c >>> 8) & 255] << 8) | I[b & 255]) ^ w[k++];
      var o1 = ((I[b >>> 24] << 24) | (I[(a >>> 16) & 255] << 16) | (I[(e >>> 8) & 255] << 8) | I[c & 255]) ^ w[k++];
      var o2 = ((I[c >>> 24] << 24) | (I[(b >>> 16) & 255] << 16) | (I[(a >>> 8) & 255] << 8) | I[e & 255]) ^ w[k++];
      var o3 = ((I[e >>> 24] << 24) | (I[(c >>> 16) & 255] << 16) | (I[(b >>> 8) & 255] << 8) | I[a & 255]) ^ w[k++];
      put(out, p, (o0 ^ c0) >>> 0); put(out, p + 4, (o1 ^ c1) >>> 0); put(out, p + 8, (o2 ^ c2) >>> 0); put(out, p + 12, (o3 ^ c3) >>> 0);
      c0 = n0; c1 = n1; c2 = n2; c3 = n3;
    }
    var pad = out[out.length - 1];
    if (pad < 1 || pad > 16) return null;
    for (var q = out.length - pad; q < out.length; q++) if (out[q] !== pad) return null;
    return out.subarray(0, out.length - pad);
  }
  return { encrypt: encrypt, decrypt: decrypt };
})();

var CM_B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function cmB64Dec(s) {
  s = s.replace(/\s+/g, "");
  if (!s.length || s.length % 4 || !/^[A-Za-z0-9+\/]+={0,2}$/.test(s)) return null;
  var map = cmB64Dec.m;
  if (!map) { map = cmB64Dec.m = new Uint8Array(256); for (var i = 0; i < 64; i++) map[CM_B64.charCodeAt(i)] = i; }
  var pad = s.charAt(s.length - 1) === "=" ? (s.charAt(s.length - 2) === "=" ? 2 : 1) : 0;
  var n = s.length / 4 * 3 - pad, o = new Uint8Array(n), p = 0;
  for (var j = 0; j < s.length; j += 4) {
    var v = (map[s.charCodeAt(j)] << 18) | (map[s.charCodeAt(j + 1)] << 12) | (map[s.charCodeAt(j + 2)] << 6) | map[s.charCodeAt(j + 3)];
    if (p < n) o[p++] = v >>> 16;
    if (p < n) o[p++] = (v >>> 8) & 255;
    if (p < n) o[p++] = v & 255;
  }
  return o;
}
function cmB64Enc(b) {
  var parts = [], cur = [], n = b.length;
  for (var i = 0; i < n; i += 3) {
    var a = b[i], c = i + 1 < n ? b[i + 1] : 0, e = i + 2 < n ? b[i + 2] : 0;
    cur.push(CM_B64.charAt(a >>> 2), CM_B64.charAt(((a & 3) << 4) | (c >>> 4)), i + 1 < n ? CM_B64.charAt(((c & 15) << 2) | (e >>> 6)) : "=", i + 2 < n ? CM_B64.charAt(e & 63) : "=");
    if (cur.length >= 8192) { parts.push(cur.join("")); cur = []; }
  }
  parts.push(cur.join(""));
  return parts.join("");
}
function cmUtf8Dec(b) {
  var parts = [], cur = [], i = 0, n = b.length;
  while (i < n) {
    var c = b[i++], u;
    if (c < 0x80) u = c;
    else if (c < 0xe0) u = ((c & 31) << 6) | (b[i++] & 63);
    else if (c < 0xf0) u = ((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    else u = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    if (u > 0xffff) { u -= 0x10000; cur.push(0xd800 + (u >> 10), 0xdc00 + (u & 1023)); } else cur.push(u);
    if (cur.length >= 4096) { parts.push(String.fromCharCode.apply(null, cur)); cur = []; }
  }
  parts.push(String.fromCharCode.apply(null, cur));
  return parts.join("");
}
function cmUtf8Enc(s) {
  var n = s.length, o = new Uint8Array(n * 3), p = 0;
  for (var i = 0; i < n; i++) {
    var c = s.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < n) { c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00); }
    if (c < 0x80) o[p++] = c;
    else if (c < 0x800) { o[p++] = 0xc0 | (c >> 6); o[p++] = 0x80 | (c & 63); }
    else if (c < 0x10000) { o[p++] = 0xe0 | (c >> 12); o[p++] = 0x80 | ((c >> 6) & 63); o[p++] = 0x80 | (c & 63); }
    else { o[p++] = 0xf0 | (c >> 18); o[p++] = 0x80 | ((c >> 12) & 63); o[p++] = 0x80 | ((c >> 6) & 63); o[p++] = 0x80 | (c & 63); }
  }
  return o.subarray(0, p);
}
function cmMd5(str) {
  var b = cmUtf8Enc(str), n = b.length, words = ((n + 8) >>> 6) + 1, X = new Int32Array(words * 16), i;
  for (i = 0; i < n; i++) X[i >> 2] |= b[i] << ((i % 4) * 8);
  X[n >> 2] |= 0x80 << ((n % 4) * 8);
  X[words * 16 - 2] = n * 8;
  var K = cmMd5.K;
  if (!K) { K = cmMd5.K = new Int32Array(64); for (i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0; }
  var R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  var A = 0x67452301, B = 0xefcdab89 | 0, C = 0x98badcfe | 0, D = 0x10325476;
  for (var o = 0; o < X.length; o += 16) {
    var a = A, c1 = B, c = C, d = D;
    for (i = 0; i < 64; i++) {
      var f, g, q = i >> 4;
      if (q === 0) { f = (c1 & c) | (~c1 & d); g = i; }
      else if (q === 1) { f = (d & c1) | (~d & c); g = (5 * i + 1) % 16; }
      else if (q === 2) { f = c1 ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (c1 | ~d); g = (7 * i) % 16; }
      var s = R[q * 4 + (i % 4)], t = (a + f + K[i] + X[o + g]) | 0, tmp = d;
      d = c; c = c1; c1 = (c1 + ((t << s) | (t >>> (32 - s)))) | 0; a = tmp;
    }
    A = (A + a) | 0; B = (B + c1) | 0; C = (C + c) | 0; D = (D + d) | 0;
  }
  var out = "", arr = [A, B, C, D];
  for (i = 0; i < 4; i++) for (var j = 0; j < 4; j++) { var v = (arr[i] >>> (j * 8)) & 255; out += (v < 16 ? "0" : "") + v.toString(16); }
  return out;
}

// ---------- 常量与状态 ----------

const VERSION = "v1.1.3";
const STORE_KEY = "cmcc_surge_state_v1";
const BASE = "https://wx.10086.cn";
const DEFAULT_ACTIVITY = "1021122301";
const DEFAULT_CHANNEL = "P00000132551";
const H5_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.5.9/CMCCIT";
const APP_UA = "ChinaMobile/12.5.9 (iPhone; iOS 27.0.1; Scale/3.00)";
const REQ_KEY = "tVkdaRWRY0ZkV1Vr";
const REQ_IV = "VjFSQ1ZtVkQxRTlQ";
const RESP_KEY = "RYV0hCV1lV25KYVJ";
const TOK_KEY = "bAIgvwAuA4tbDr9d";
const TOK_IV = "9791027341711819";
const SALT = "Leadeon/SecurityOrganization";

function loadState() {
    try {
        const obj = JSON.parse($persistentStore.read(STORE_KEY) || "{}");
        if (!obj || typeof obj !== "object") return {};
        // 旧版存的是整串 Cookie，里面可能已有周三充值日会话，迁移出来并只保留需要的字段
        if (obj.h5Cookie) {
            const map = cookieHeaderMap(obj.h5Cookie);
            if (map.HLWHD_SESSION_TOKEN && !obj.hlwhd) obj.hlwhd = map.HLWHD_SESSION_TOKEN;
            const cleaned = h5CookieOf(map);
            if (cleaned) obj.h5Cookie = cleaned;
        }
        return obj;
    } catch (e) {
        return {};
    }
}

function saveState(st) {
    $persistentStore.write(JSON.stringify(st), STORE_KEY);
}

function log(text) {
    console.log("[中国移动签到] " + text);
}

function errText(err) {
    return (err && (err.message || err.error)) || String(err || "未知错误");
}

function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

// 签到日期以北京时间为准
function today() {
    const d = new Date(Date.now() + 8 * 3600 * 1000);
    const pad = function (n) { return String(n).padStart(2, "0"); };
    return String(d.getUTCFullYear()) + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate());
}

function statePhone(st) {
    if (st.base && st.base.userCheckId) {
        const n = parseInt(String(st.base.userCheckId), 16);
        if (n && String(n).length === 11) return String(n);
    }
    return st.phone ? String(st.phone) : "";
}

function notify(st, body) {
    const phone = statePhone(st);
    const sub = /^1\d{10}$/.test(phone) ? phone.slice(0, 3) + "****" + phone.slice(7) : "";
    $notification.post("中国移动签到", sub, body || "");
}

// ---------- 加密小工具（原作者实现） ----------

function bytesOf(s) {
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 255;
    return out;
}

function aesEncStr(text, key, iv) {
    return cmB64Enc(CM_AES.encrypt(cmUtf8Enc(text), bytesOf(key), bytesOf(iv)));
}

function aesDecStr(body, key, iv) {
    if (typeof body !== "string") return null;
    const ct = cmB64Dec(body);
    if (!ct || !ct.length) return null;
    const pt = CM_AES.decrypt(ct, bytesOf(key), bytesOf(iv));
    return pt ? cmUtf8Dec(pt) : null;
}

function uuid() {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
        const r = Math.floor(Math.random() * 16);
        return (c === "x" ? r : ((r & 3) | 8)).toString(16);
    });
}

// ---------- 请求头与 Cookie ----------

function headerOf(headers, name) {
    const keys = Object.keys(headers || {});
    for (let i = 0; i < keys.length; i++) {
        if (keys[i].toLowerCase() === name) {
            const v = headers[keys[i]];
            return v == null ? "" : String(v);
        }
    }
    return "";
}

function cookieMap(raw) {
    const list = !raw ? [] : (Array.isArray(raw) ? raw : String(raw).split(/,(?=\s*[A-Za-z][A-Za-z0-9_\-]*=)/));
    const map = {};
    list.forEach(function (line) {
        const seg = String(line || "").trim().split(";")[0];
        const eq = seg.indexOf("=");
        if (eq >= 1) map[seg.slice(0, eq).trim()] = seg.slice(eq + 1).trim();
    });
    return map;
}

// 请求头里的 Cookie 串每个分号段都是一个 Cookie，与 Set-Cookie 的属性段不同
function cookieHeaderMap(raw) {
    const map = {};
    String(raw || "").split(";").forEach(function (seg) {
        const eq = seg.indexOf("=");
        if (eq >= 1) map[seg.slice(0, eq).trim()] = seg.slice(eq + 1).trim();
    });
    return map;
}

// autoLogin 响应下发的 App 会话是整条 Set-Cookie，登录时原样回传
function appTokenOf(headers) {
    const raw = headerOf(headers, "set-cookie");
    const list = Array.isArray(raw) ? raw : String(raw).split(/,(?=\s*[A-Za-z][A-Za-z0-9_\-]*=)/);
    for (let i = 0; i < list.length; i++) {
        const sc = String(list[i] || "").trim();
        if (/(?:^|;\s*)JSESSIONID=/.test(sc)) return sc;
    }
    return "";
}

function h5CookieOf(map) {
    const parts = [];
    if (map.qwhd_center_router) parts.push("qwhd_center_router=" + map.qwhd_center_router);
    if (map.yx) parts.push("yx=" + map.yx);
    if (map.HLWHD_SESSION_TOKEN) parts.push("HLWHD_SESSION_TOKEN=" + map.HLWHD_SESSION_TOKEN);
    if (map.QWHD_SESSION_TOKEN) parts.push("QWHD_SESSION_TOKEN=" + map.QWHD_SESSION_TOKEN);
    return parts.join("; ");
}

// 只保留活动会话需要的 Cookie，增量合并轮换下发的新值，不存整串请求头
const SESSION_COOKIES = ["qwhd_center_router", "yx", "QWHD_SESSION_TOKEN", "HLWHD_SESSION_TOKEN"];
function mergeSessionCookies(st, map) {
    const cur = cookieHeaderMap(st.h5Cookie);
    let changed = false;
    SESSION_COOKIES.forEach(function (k) {
        if (map[k] && cur[k] !== map[k]) {
            cur[k] = map[k];
            changed = true;
        }
    });
    if (cur.HLWHD_SESSION_TOKEN) st.hlwhd = cur.HLWHD_SESSION_TOKEN;
    if (changed) st.h5Cookie = h5CookieOf(cur);
    return changed;
}

// 从活动页地址里学习 activityId / channelId，学不到就用默认值
function learnParams(st) {
    for (let i = 1; i < arguments.length; i++) {
        let s = arguments[i] ? String(arguments[i]) : "";
        for (let round = 0; round < 3 && s; round++) {
            const m = /\/qwhdmark\/(\d+)/.exec(s);
            if (m) st.activityId = m[1];
            const c = /[?&]channelId=([A-Za-z0-9]+)/.exec(s);
            if (c) st.channelId = c[1];
            const au = /[?&]actUrl=([^&#]+)/.exec(s);
            let next = "";
            try { next = decodeURIComponent(au ? au[1] : s); } catch (e) { break; }
            if (next === s) break;
            s = next;
        }
    }
}

// 换号时清掉旧账号的全部凭证，避免新旧混用
function resetIfNewAccount(st, phone) {
    if (!/^1\d{10}$/.test(String(phone || ""))) return;
    const known = statePhone(st);
    if (known && known !== String(phone)) {
        ["jwt", "appToken", "h5Cookie", "h5At", "hlwhd", "hlwhdAt", "referer", "tpl", "xk", "tplUrl", "tplUa",
         "base", "notifiedCk", "notifiedTpl", "notifiedWed", "blockedUntil", "mintAt"].forEach(function (k) { delete st[k]; });
        log(VERSION + " 检测到账号切换，已清除旧账号凭证");
    }
    st.phone = String(phone);
}

// 抓取收尾：保存状态，只在首次拿到可用 CK / 自动登录模板时通知
function finishCapture(st, labels) {
    const hasCk = !!(st.jwt || st.appToken);
    const hasTpl = !!st.tpl;
    const msgs = [];
    if (hasCk && !st.notifiedCk) {
        st.notifiedCk = true;
        if (hasTpl) st.notifiedTpl = true;
        msgs.push("✅ CK 已获取，之后会自动签到，也可先手动运行「中国移动签到」");
        if (!hasTpl) msgs.push("⚠️ 自动登录模板未保存，冷启动中国移动 App 一次可自动刷新 CK");
    } else if (hasTpl && !st.notifiedTpl) {
        st.notifiedTpl = true;
        msgs.push("✅ 自动登录模板已保存，CK 可自动刷新");
    }
    if (st.hlwhd && !st.notifiedWed) {
        st.notifiedWed = true;
        msgs.push("✅ 周三充值日会话已获取，之后会自动打卡");
    }
    saveState(st);
    if (labels.length) log(VERSION + " CK 已更新：" + labels.join("、"));
    if (msgs.length) notify(st, msgs.join("\n"));
}

// ---------- CK 抓取 ----------

function captureRequest() {
    const url = $request.url || "";
    const headers = $request.headers || {};
    const body = $request.body || "";
    const st = loadState();
    const labels = [];

    if (/\/qwhdsso\/appTokenLogin/i.test(url)) {
        let obj = null;
        try { obj = JSON.parse(body); } catch (e) { return; }
        if (!obj) return;
        if (obj.userCheckId) resetIfNewAccount(st, String(parseInt(String(obj.userCheckId), 16)));
        if (obj.token && /JSESSIONID=/.test(String(obj.token)) && st.appToken !== String(obj.token)) {
            st.appToken = String(obj.token);
            labels.push("App 会话");
        }
        if (obj.jwtToken && st.jwt !== String(obj.jwtToken)) {
            st.jwt = String(obj.jwtToken);
            labels.push("登录凭证");
        }
        const base = st.base || {};
        ["provinceCode", "cityCode", "userCheckId", "carrierOperator", "appVersionCode"].forEach(function (k) {
            if (obj[k]) base[k] = String(obj[k]);
        });
        if (Object.keys(base).length) st.base = base;
        const ua = headerOf(headers, "user-agent");
        if (ua) st.h5Ua = ua;
        learnParams(st, url, headerOf(headers, "referer"));
    } else if (/\/biz-orange\/LN\/[^/]+\/autoLogin/i.test(url)) {
        const plain = aesDecStr(body, REQ_KEY, REQ_IV);
        if (!plain) return;
        let tpl = null;
        try { tpl = JSON.parse(plain); } catch (e) { return; }
        if (!tpl || !tpl.xk) return;
        resetIfNewAccount(st, tpl.tel);
        if (st.tpl !== plain) labels.push("自动登录模板");
        st.tpl = plain;
        st.xk = String(tpl.xk);
        st.tplUrl = url;
        const ua = headerOf(headers, "user-agent");
        if (ua) st.tplUa = ua;
    } else {
        return;
    }
    finishCapture(st, labels);
}

function captureResponse() {
    const url = ($request && $request.url) || "";
    const headers = $response.headers || {};
    const body = typeof $response.body === "string" ? $response.body : "";
    const st = loadState();
    const labels = [];
    let dirty = false;

    const map = cookieMap(headerOf(headers, "set-cookie"));
    if (map.QWHD_SESSION_TOKEN || map.HLWHD_SESSION_TOKEN) {
        const hadHlwhd = st.hlwhd;
        if (mergeSessionCookies(st, map)) {
            if (map.QWHD_SESSION_TOKEN) labels.push("活动会话");
            if (map.HLWHD_SESSION_TOKEN && hadHlwhd !== st.hlwhd) labels.push("周三充值日会话");
        }
        if (map.QWHD_SESSION_TOKEN) {
            st.h5At = Date.now();
            if (/\/qwhdmark\//.test(url)) st.referer = url;
            learnParams(st, url);
        }
        if (map.HLWHD_SESSION_TOKEN) st.hlwhdAt = Date.now();
    }

    if (/\/qwhdsso\/appTokenLogin/i.test(url) && body) {
        let obj = null;
        try { obj = JSON.parse(body); } catch (e) { obj = null; }
        if (obj && obj.code === "SUCCESS" && obj.data && obj.data.jwt) {
            dirty = true;
            if (st.jwt !== String(obj.data.jwt)) labels.push("登录凭证");
            st.jwt = String(obj.data.jwt);
            if (obj.data.url) learnParams(st, obj.data.url);
        }
    } else if (/\/biz-orange\/LN\/[^/]+\/autoLogin/i.test(url) && body &&
               body.length <= 200000 && /^[A-Za-z0-9+/=\s]+$/.test(body)) {
        const dec = aesDecStr(body, RESP_KEY, REQ_IV);
        let d = null;
        try { d = JSON.parse(dec || ""); } catch (e) { d = null; }
        if (d && String(d.retCode) === "000000") {
            const at = appTokenOf(headers);
            if (at) {
                dirty = true;
                if (d.rspBody) resetIfNewAccount(st, d.rspBody.userName);
                if (st.appToken !== at) labels.push("App 会话");
                st.appToken = at;
            }
        }
    }

    if (labels.length || dirty || map.QWHD_SESSION_TOKEN || map.HLWHD_SESSION_TOKEN) finishCapture(st, labels);
}

// ---------- HTTP ----------

// auto-cookie 关掉，Cookie 头完全按脚本给的发；活动页要自己跟跳转收集 Set-Cookie
function http(method, url, headers, body, followRedirect) {
    const options = {
        url: url,
        headers: headers,
        timeout: 15,
        "auto-cookie": false,
        "auto-redirect": followRedirect !== false
    };
    if (body != null) options.body = body;
    return new Promise(function (resolve, reject) {
        $httpClient[method](options, function (error, response, data) {
            if (error) return reject(new Error(errText(error)));
            resolve({
                status: response && response.status,
                headers: (response && response.headers) || {},
                body: data || ""
            });
        });
    });
}

function ensureBase(st) {
    let tpl = null;
    try { tpl = JSON.parse(st.tpl || "{}"); } catch (e) { tpl = null; }
    const b = st.base || {};
    if (!b.provinceCode && tpl && tpl.prov) b.provinceCode = String(tpl.prov);
    if (!b.cityCode && tpl && tpl.city) b.cityCode = String(tpl.city);
    if (!b.userCheckId && /^1\d{10}$/.test(String(st.phone || (tpl && tpl.tel) || ""))) {
        b.userCheckId = parseInt(String(st.phone || tpl.tel), 10).toString(16);
    }
    if (!b.appVersionCode && tpl && tpl.cv) b.appVersionCode = String(tpl.cv);
    if (!b.provinceCode) b.provinceCode = "571";
    if (!b.cityCode) b.cityCode = "0579";
    if (!b.carrierOperator) b.carrierOperator = "002";
    if (!b.appVersionCode) b.appVersionCode = "12.5.9";
    st.base = b;
    return b;
}

async function getLoginPage(st, actUrlOverride, preloginUrl) {
    const actUrl = actUrlOverride || BASE + "/qwhdhub/qwhdmark/" + (st.activityId || DEFAULT_ACTIVITY) +
        "?channelId=" + (st.channelId || DEFAULT_CHANNEL);
    const loginUrl = BASE + "/qwhdsso/login?dlwmh=true&actUrl=" + encodeURIComponent(actUrl) +
        (preloginUrl ? "&preloginUrl=" + encodeURIComponent(preloginUrl) : "");
    const res = await http("get", loginUrl, {
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh-Hans;q=0.9",
        "User-Agent": st.h5Ua || H5_UA
    });
    if (res.status < 200 || res.status >= 300) throw new Error("登录页 HTTP " + res.status);
    const html = String(res.body || "");
    const m = /loginPath\s*=\s*['"]([^'"]+)['"]/.exec(html) || /(\/appTokenLogin\?sid=[A-Za-z0-9]+)/.exec(html);
    if (!m) throw new Error("登录页未返回 sid");
    let p = m[1];
    if (p.charAt(0) !== "/") p = "/" + p;
    if (p.indexOf("/qwhdsso/") !== 0) p = "/qwhdsso" + p;
    return { url: BASE + p, loginUrl: loginUrl };
}

async function postLogin(st, lp, kind, value) {
    const base = ensureBase(st);
    const res = await http("post", lp.url, {
        "Accept": "*/*",
        "Content-Type": "application/json;charset=UTF-8",
        "Origin": BASE,
        "Referer": lp.loginUrl,
        "Accept-Language": "zh-CN,zh-Hans;q=0.9",
        "User-Agent": st.h5Ua || H5_UA
    }, JSON.stringify({
        jwtToken: kind === "jwt" ? value : null,
        token: kind === "jwt" ? "" : value,
        provinceCode: base.provinceCode,
        cityCode: base.cityCode,
        userCheckId: base.userCheckId,
        carrierOperator: base.carrierOperator,
        appVersionCode: base.appVersionCode,
        took: 60 + Math.floor(Math.random() * 300)
    }));
    let json = null;
    try { json = JSON.parse(res.body || ""); } catch (e) { json = null; }
    if (!json) throw new Error("登录返回无法解析（HTTP " + res.status + "）");
    return json;
}

// 用抓到的自动登录模板换一份新的 App 会话；风控码出现时静默一段时间不再试
async function mintAppToken(st) {
    let tpl = null;
    try { tpl = JSON.parse(st.tpl || "{}"); } catch (e) { tpl = null; }
    if (!tpl || !st.xk || (tpl.tel && statePhone(st) && String(tpl.tel) !== statePhone(st))) {
        throw new Error("缺少可用的自动登录模板，请冷启动中国移动 App 一次");
    }
    const now = Date.now();
    if (st.blockedUntil && Number(st.blockedUntil) > now) throw new Error("登录风控静默中，暂不自动刷新 CK");
    if (st.mintAt && now - Number(st.mintAt) < 10 * 60 * 1000) throw new Error("距上次自动刷新不足 10 分钟");

    const url = st.tplUrl || "https://client.app.coc.10086.cn/biz-orange/LN/uamrandcodelogin/autoLogin";
    const plain = String(st.tpl);
    const ts = String(now);
    const nonce = String(10000000 + Math.floor(Math.random() * 90000000));
    const jsid = uuid();
    const path = url.replace(/^https?:\/\/[^/]+/, "");
    const tok = aesEncStr(String(st.xk) + "_" + path + "_" + ts + "_" + nonce, TOK_KEY, TOK_IV);
    st.mintAt = now;
    saveState(st);
    const res = await http("post", url, {
        "Accept": "*/*",
        "xs": cmMd5(url + "_" + plain + "_" + SALT),
        "x-sign": cmMd5(tok + "_" + ts + "_" + nonce + "_" + jsid),
        "x-nonce": nonce,
        "x-token": tok,
        "x-qen": "14",
        "x-time": ts,
        "Accept-Encoding": "deflate",
        "Accept-Language": "zh-Hans-CN;q=1",
        "Content-Type": "application/Json",
        "User-Agent": st.tplUa || APP_UA,
        "Cookie": "JSESSIONID=" + jsid + "; UID=placeholder"
    }, aesEncStr(plain, REQ_KEY, REQ_IV));

    let obj = null;
    try { obj = JSON.parse(aesDecStr(res.body, RESP_KEY, REQ_IV) || ""); } catch (e) { obj = null; }
    if (!obj) throw new Error("自动登录返回无法解密（HTTP " + res.status + "）");
    const code = String(obj.retCode || "");
    if (code !== "000000") {
        const block = { "214100": 2, "214103": 24, "213245": 2, "233031": 1 / 6, "420000": 2 }[code];
        if (block) {
            st.blockedUntil = Date.now() + block * 3600 * 1000;
            saveState(st);
        }
        throw new Error("自动登录失败：" + code + " " + (obj.retDesc || ""));
    }
    const at = appTokenOf(res.headers);
    if (!at) throw new Error("自动登录未返回新的 App 会话");
    st.appToken = at;
    st.blockedUntil = 0;
    saveState(st);
    log(VERSION + " 已自动刷新 App CK");
    return at;
}

// 拿到活动会话：20 分钟内抓到的直接用，否则 jwt → App 会话 → 自动登录模板依次登录
async function establish(st, force) {
    if (!force && st.h5Cookie && st.referer && Date.now() - Number(st.h5At || 0) < 20 * 60 * 1000) {
        return { cookie: st.h5Cookie, referer: st.referer };
    }
    const lp = await getLoginPage(st);
    let resp = null;
    if (st.jwt) {
        resp = await postLogin(st, lp, "jwt", st.jwt);
        if (resp.code !== "SUCCESS") resp = null;
    }
    if (!resp && st.appToken) {
        resp = await postLogin(st, lp, "token", st.appToken);
        if (resp.code !== "SUCCESS") resp = null;
    }
    if (!resp) {
        resp = await postLogin(st, lp, "token", await mintAppToken(st));
        if (resp.code !== "SUCCESS") throw new Error("App 登录失败：" + (resp.code || "") + " " + (resp.msg || ""));
    }
    const data = resp.data || {};
    if (!data.url) throw new Error("登录响应缺少活动页地址");
    if (data.jwt) st.jwt = String(data.jwt);

    // 自己跟跳转，逐跳收集 Set-Cookie，避免活动会话在重定向里丢掉
    let url = data.url;
    const map = {};
    for (let hop = 0; hop < 6; hop++) {
        const res = await http("get", url, {
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh-Hans;q=0.9",
            "User-Agent": st.h5Ua || H5_UA
        }, null, false);
        Object.assign(map, cookieMap(headerOf(res.headers, "set-cookie")));
        const loc = headerOf(res.headers, "location");
        if (res.status >= 300 && res.status < 400 && loc) {
            url = /^https?:\/\//.test(loc) ? loc : BASE + (loc.charAt(0) === "/" ? loc : "/" + loc);
            continue;
        }
        if (res.status >= 400) throw new Error("活动页 HTTP " + res.status);
        break;
    }
    if (!map.QWHD_SESSION_TOKEN) throw new Error("活动会话未下发 QWHD_SESSION_TOKEN");
    mergeSessionCookies(st, map);
    st.h5At = Date.now();
    st.referer = data.url;
    learnParams(st, data.url);
    saveState(st);
    log(VERSION + " 活动 CK 已刷新");
    return { cookie: st.h5Cookie, referer: data.url };
}

async function markApi(st, session, path, body) {
    const res = await http("post", BASE + "/qwhdhub/api/mark/mark31/" + path, {
        "Accept": "*/*",
        "Content-Type": "application/json;charset=UTF-8",
        "Origin": BASE,
        "Referer": session.referer,
        "login-check": "1",
        "x-requested-with": "XMLHttpRequest",
        "Accept-Language": "zh-CN,zh-Hans;q=0.9",
        "User-Agent": st.h5Ua || H5_UA,
        "Cookie": session.cookie
    }, JSON.stringify(body || {}));
    if (mergeSessionCookies(st, cookieMap(headerOf(res.headers, "set-cookie")))) saveState(st);
    if (res.status < 200 || res.status >= 300) throw new Error("接口 HTTP " + res.status);
    let json = null;
    try { json = JSON.parse(res.body || ""); } catch (e) { json = null; }
    if (!json) throw new Error("接口返回无法解析");
    return json;
}

// 周三充值日认 HLWHD 会话，与签到页的 QWHD 会话不是一回事；每次响应都会轮换下发
async function wedApi(st, path, body) {
    const res = await http("post", BASE + "/hlwyxhdhub/api/wedrecharge/" + path, {
        "Accept": "*/*",
        "Content-Type": "application/json;charset=UTF-8",
        "Origin": BASE,
        "Referer": BASE + "/hlwyxhdhub/act-wedrecharge/index.html",
        "login-check": "1",
        "Accept-Language": "zh-CN,zh-Hans;q=0.9",
        "User-Agent": st.h5Ua || H5_UA,
        "Cookie": st.hlwhd ? "HLWHD_SESSION_TOKEN=" + st.hlwhd : st.h5Cookie
    }, JSON.stringify(body || {}));
    if (mergeSessionCookies(st, cookieMap(headerOf(res.headers, "set-cookie")))) {
        st.hlwhdAt = Date.now();
        saveState(st);
    }
    if (res.status < 200 || res.status >= 300) throw new Error("接口 HTTP " + res.status);
    let json = null;
    try { json = JSON.parse(res.body || ""); } catch (e) { json = null; }
    if (!json) throw new Error("接口返回无法解析");
    return json;
}

async function runWedTask(st) {
    // 没有 HLWHD 时走 SSO 登录跳到活动页，逐跳收集 Set-Cookie 自举
    const hadHlwhd = !!st.hlwhd;
    if (!hadHlwhd) {
        try {
            const wedAct = BASE + "/hlwyxhdhub/act-wedrecharge/1024101716?pageId=1849008675699650560&channelId=P00000151539";
            const lp = await getLoginPage(st, wedAct, BASE + "/hlwyxhdhub/act-wedrecharge/index.html");
            let resp = null;
            if (st.jwt) {
                resp = await postLogin(st, lp, "jwt", st.jwt);
                if (resp.code !== "SUCCESS") resp = null;
            }
            if (!resp && st.appToken) {
                resp = await postLogin(st, lp, "token", st.appToken);
                if (resp.code !== "SUCCESS") resp = null;
            }
            const data = (resp && resp.data) || {};
            if (data.jwt) st.jwt = String(data.jwt);
            if (data.url) {
                let url = data.url;
                const map = {};
                for (let hop = 0; hop < 6; hop++) {
                    const res = await http("get", url, {
                        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                        "Accept-Language": "zh-CN,zh-Hans;q=0.9",
                        "User-Agent": st.h5Ua || H5_UA,
                        "Cookie": st.h5Cookie
                    }, null, false);
                    Object.assign(map, cookieMap(headerOf(res.headers, "set-cookie")));
                    const loc = headerOf(res.headers, "location");
                    if (res.status >= 300 && res.status < 400 && loc) {
                        url = /^https?:\/\//.test(loc) ? loc : BASE + (loc.charAt(0) === "/" ? loc : "/" + loc);
                        continue;
                    }
                    break;
                }
                if (mergeSessionCookies(st, map)) {
                    st.hlwhdAt = Date.now();
                    saveState(st);
                }
            }
        } catch (e) { /* 自举失败继续走查询判定 */ }
    }
    let info = await wedApi(st, "querySignActInfo", {});
    if (info.code === "GOTO_LOGIN" && !hadHlwhd && st.hlwhd) {
        info = await wedApi(st, "querySignActInfo", {});
    }
    if (info.code === "GOTO_LOGIN" && !hadHlwhd && !st.hlwhd) {
        return "⚠️ 周三充值日打卡：未获取活动会话，进一次周三充值日页面自动抓取";
    }
    if (info.code === "GOTO_LOGIN") {
        delete st.hlwhd;
        delete st.notifiedWed;
        const cur = cookieHeaderMap(st.h5Cookie);
        delete cur.HLWHD_SESSION_TOKEN;
        st.h5Cookie = h5CookieOf(cur);
        saveState(st);
        return "❌ 周三充值日打卡：活动会话已失效，进一次周三充值日页面重新抓取";
    }
    if (info.code !== "0") return "❌ 周三充值日打卡：查询失败 " + info.code + " " + (info.msg || "");
    let data = info.data || {};
    const progress = function (d) {
        return d.signTimes != null ? "，打卡进度 " + d.signTimes + "/7 天" : "";
    };
    if (String(data.isTodaySign) === "1") return "✅ 周三充值日今日已打卡" + progress(data);
    const tasks = Array.isArray(data.taskList) ? data.taskList : [];
    const task = tasks.filter(function (t) { return t && t.taskId === "llym"; })[0];
    if (!task) return "⚠️ 周三充值日打卡：任务列表里没有浏览打卡任务";
    if (String(task.status) === "2") return "⚠️ 周三充值日打卡：任务已完成但今日未显示打卡，请进页面确认";
    const fin = await wedApi(st, "signFinishTask", { taskId: "llym" });
    info = await wedApi(st, "querySignActInfo", {});
    data = (info && info.data) || {};
    if (String(data.isTodaySign) === "1") return "✅ 周三充值日打卡成功" + progress(data);
    return "❌ 周三充值日打卡失败：" + ((fin && fin.code) || "") + " " + ((fin && fin.msg) || "复查未显示已打卡");
}

async function wedLine(st) {
    try {
        return await runWedTask(st);
    } catch (e) {
        return "❌ 周三充值日打卡：" + errText(e);
    }
}

function signedToday(data, day) {
    const list = data && Array.isArray(data.markstatus) ? data.markstatus : [];
    for (let i = 0; i < list.length; i++) {
        if (String(list[i].date) === day) return String(list[i].status) === "1" || String(list[i].status) === "2";
    }
    return false;
}

function accumulate(data) {
    return data && data.userinfo && data.userinfo.accumulateTimes != null ? data.userinfo.accumulateTimes : "?";
}

// ---------- 定时签到 ----------

async function runTask() {
    log(VERSION + " 开始签到");
    const st = loadState();
    ensureBase(st);
    if (!st.jwt && !st.appToken && !st.tpl && !st.h5Cookie) {
        notify(st, "❌ 尚未获取 CK\n请冷启动中国移动 App 一次，再进「我的 → 签到有礼」签到页一次\n" + await wedLine(st));
        return;
    }
    try {
        const day = today();
        let session = await establish(st, false);
        let status = await markApi(st, session, "markstatus", {});
        if (!status || status.code !== "SUCCESS") {
            session = await establish(st, true);
            status = await markApi(st, session, "markstatus", {});
        }
        if (!status || status.code !== "SUCCESS") {
            throw new Error("查询签到状态失败：" + ((status && ((status.code || "") + " " + (status.msg || ""))) || "无返回"));
        }
        let data = status.data || {};
        const lines = [];

        if (signedToday(data, day)) {
            lines.push("✅ 今日已签到，累计 " + accumulate(data) + " 天");
        } else {
            const mark = await markApi(st, session, "domark", { date: day });
            const mcode = mark && mark.code;
            const mstatus = (mark && mark.status) || "";
            const mmsg = (mark && mark.msg) || "";
            if (!(mcode === "SUCCESS" || mstatus === "HAVE_MARKED" || /已签/.test(mmsg))) {
                throw new Error("签到失败：" + (mcode || "") + " " + mstatus + " " + mmsg);
            }
            const again = await markApi(st, session, "markstatus", {});
            if (again && again.code === "SUCCESS") data = again.data || data;
            else if (mark.data && Array.isArray(mark.data.taskAwardChance)) data.taskAwardChance = mark.data.taskAwardChance;

            if (mstatus === "HAVE_MARKED" || /已签/.test(mmsg)) {
                lines.push("✅ 今日已签到，累计 " + accumulate(data) + " 天");
            } else if (signedToday(data, day)) {
                const prize = mark.data && mark.data.markPrize && mark.data.markPrize.name;
                lines.push("✅ 签到成功，累计 " + accumulate(data) + " 天" + (prize ? "，获得：" + prize : ""));
            } else {
                lines.push("⚠️ 签到接口返回成功，复查暂未显示已签到，请进签到页确认");
            }
        }

        const chances = (Array.isArray(data.taskAwardChance) ? data.taskAwardChance : [])
            .filter(function (t) { return t && t.id; });
        if (!chances.length) lines.push("➖ 可领奖励：无");
        for (let i = 0; i < chances.length; i++) {
            const r = await markApi(st, session, "taskAward/" + encodeURIComponent(String(chances[i].id)), {});
            const pn = r && r.data && r.data.prizeName;
            if (r && r.code === "SUCCESS" && pn) lines.push("✅ 领奖：" + pn);
            else lines.push("❌ 领奖 " + chances[i].id + "：" + ((r && (r.msg || r.status || r.code)) || "失败"));
            if (i < chances.length - 1) await sleep(1200);
        }

        lines.push(await wedLine(st));
        if (!st.tpl) lines.push("⚠️ 未保存自动登录模板，冷启动 App 一次可自动刷新 CK");
        log(VERSION + " " + lines.join(" | "));
        notify(st, lines.join("\n"));
    } catch (e) {
        const msg = errText(e);
        log(VERSION + " 任务失败：" + msg);
        const wed = await wedLine(st);
        if (/CK|登录|会话|sid|风控|模板|App/.test(msg)) {
            // 失效后重新抓到 CK 时再通知一次确认
            delete st.notifiedCk;
            delete st.notifiedTpl;
            saveState(st);
            notify(st, "❌ CK 已失效，请重新获取\n" + msg + "\n请冷启动中国移动 App 一次，再进「我的 → 签到有礼」签到页一次\n" + wed);
        } else {
            notify(st, "❌ 签到失败\n" + msg.slice(0, 160) + "\n" + wed);
        }
    }
}

// ---------- 入口 ----------

let doneCalled = false;
function done() {
    if (doneCalled) return;
    doneCalled = true;
    $done({});
}

if (typeof $response !== "undefined" && $response !== null) {
    try { captureResponse(); } catch (e) { log(VERSION + " CK 抓取失败：" + errText(e)); }
    done();
} else if (typeof $request !== "undefined" && $request !== null) {
    try { captureRequest(); } catch (e) { log(VERSION + " CK 抓取失败：" + errText(e)); }
    done();
} else {
    runTask().then(done, done);
}
