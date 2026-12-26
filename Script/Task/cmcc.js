/*
中国移动签到 — Surge 版
来源: ZenmoFeiShi/Qx（TG@ZenMoFiShi）
原重写: https://raw.githubusercontent.com/ZenmoFeiShi/Qx/main/docs/qx/cmcc-sign.snippet
适配: MartinsKing
版本: v1.1.8（2026-12-26）

用法: 装 CMCC-AutoSign 模块或签到合集（二选一），CK 抓取常开，只命中登录与签到接口；
冷启动中国移动 App 一次保存自动登录模板，再进「我的 → 签到有礼」签到页一次，
周三充值日打卡需再进一次周三充值日页面抓活动会话；
每天 08:05 自动签到、领取可领奖励并完成周三充值日打卡。
*/

// ---------- AES / Base64 / UTF-8 / MD5（原作者实现） ----------
var CM_AES=function(){var r,n=new Uint8Array(256),t=new Uint8Array(256),a=new Uint8Array(256),e=0,o=0;for(r=0;r<256;r++)a[r]=r<128?r<<1:r<<1^283;for(r=0;r<256;r++){var h=o^o<<1^o<<2^o<<3^o<<4;h=h>>>8^255&h^99,n[e]=h,t[h]=e;var f=a[e],c=a[f],i=a[c];e?(e=f^a[a[a[i^f]]],o^=a[a[o]]):e=o=1}var u=[new Uint32Array(256),new Uint32Array(256),new Uint32Array(256),new Uint32Array(256)],v=[new Uint32Array(256),new Uint32Array(256),new Uint32Array(256),new Uint32Array(256)];for(r=0;r<256;r++){var l=n[r],A=a[l],g=(A<<24|l<<16|l<<8|A^l)>>>0;u[0][r]=g,u[1][r]=(g>>>8|g<<24)>>>0,u[2][r]=(g>>>16|g<<16)>>>0,u[3][r]=(g>>>24|g<<8)>>>0;var y=t[r],U=a[y],w=a[U],C=a[w],m=((C^w^U)<<24|(C^y)<<16|(C^w^y)<<8|C^U^y)>>>0;v[0][r]=m,v[1][r]=(m>>>8|m<<24)>>>0,v[2][r]=(m>>>16|m<<16)>>>0,v[3][r]=(m>>>24|m<<8)>>>0}function p(r){for(var t=new Uint32Array(44),e=1,o=0;o<4;o++)t[o]=(r[4*o]<<24|r[4*o+1]<<16|r[4*o+2]<<8|r[4*o+3])>>>0;for(o=4;o<44;o++){var h=t[o-1];o%4==0&&(h=(n[h>>>16&255]<<24|n[h>>>8&255]<<16|n[255&h]<<8|n[h>>>24])^e<<24,e=255&a[e]),t[o]=(t[o-4]^h)>>>0}return t}function s(r,n){return(r[n]<<24|r[n+1]<<16|r[n+2]<<8|r[n+3])>>>0}function d(r,n,t){r[n]=t>>>24,r[n+1]=t>>>16&255,r[n+2]=t>>>8&255,r[n+3]=255&t}return{encrypt:function(r,t,a){var e=p(t),o=16-r.length%16,h=r.length+o,f=new Uint8Array(h);f.set(r);for(var c=r.length;c<h;c++)f[c]=o;for(var i=s(a,0),v=s(a,4),l=s(a,8),A=s(a,12),g=u[0],y=u[1],U=u[2],w=u[3],C=0;C<h;C+=16){for(var m=(s(f,C)^i^e[0])>>>0,M=(s(f,C+4)^v^e[1])>>>0,B=(s(f,C+8)^l^e[2])>>>0,_=(s(f,C+12)^A^e[3])>>>0,j=4,D=1;D<10;D++){var E=g[m>>>24]^y[M>>>16&255]^U[B>>>8&255]^w[255&_]^e[j++],S=g[M>>>24]^y[B>>>16&255]^U[_>>>8&255]^w[255&m]^e[j++],b=g[B>>>24]^y[_>>>16&255]^U[m>>>8&255]^w[255&M]^e[j++],I=g[_>>>24]^y[m>>>16&255]^U[M>>>8&255]^w[255&B]^e[j++];m=E>>>0,M=S>>>0,B=b>>>0,_=I>>>0}i=((n[m>>>24]<<24|n[M>>>16&255]<<16|n[B>>>8&255]<<8|n[255&_])^e[j++])>>>0,v=((n[M>>>24]<<24|n[B>>>16&255]<<16|n[_>>>8&255]<<8|n[255&m])^e[j++])>>>0,l=((n[B>>>24]<<24|n[_>>>16&255]<<16|n[m>>>8&255]<<8|n[255&M])^e[j++])>>>0,A=((n[_>>>24]<<24|n[m>>>16&255]<<16|n[M>>>8&255]<<8|n[255&B])^e[j++])>>>0,d(f,C,i),d(f,C+4,v),d(f,C+8,l),d(f,C+12,A)}return f},decrypt:function(r,a,e){if(!r.length||r.length%16)return null;for(var o=function(r){for(var t=new Uint32Array(44),a=0;a<=10;a++)for(var e=0;e<4;e++){var o=r[4*(10-a)+e];t[4*a+e]=0===a||10===a?o:(v[0][n[o>>>24]]^v[1][n[o>>>16&255]]^v[2][n[o>>>8&255]]^v[3][n[255&o]])>>>0}return t}(p(a)),h=new Uint8Array(r.length),f=s(e,0),c=s(e,4),i=s(e,8),u=s(e,12),l=v[0],A=v[1],g=v[2],y=v[3],U=0;U<r.length;U+=16){for(var w=s(r,U),C=s(r,U+4),m=s(r,U+8),M=s(r,U+12),B=(w^o[0])>>>0,_=(C^o[1])>>>0,j=(m^o[2])>>>0,D=(M^o[3])>>>0,E=4,S=1;S<10;S++){var b=l[B>>>24]^A[D>>>16&255]^g[j>>>8&255]^y[255&_]^o[E++],I=l[_>>>24]^A[B>>>16&255]^g[D>>>8&255]^y[255&j]^o[E++],K=l[j>>>24]^A[_>>>16&255]^g[B>>>8&255]^y[255&D]^o[E++],z=l[D>>>24]^A[j>>>16&255]^g[_>>>8&255]^y[255&B]^o[E++];B=b>>>0,_=I>>>0,j=K>>>0,D=z>>>0}var Z=(t[B>>>24]<<24|t[D>>>16&255]<<16|t[j>>>8&255]<<8|t[255&_])^o[E++],k=(t[_>>>24]<<24|t[B>>>16&255]<<16|t[D>>>8&255]<<8|t[255&j])^o[E++],q=(t[j>>>24]<<24|t[_>>>16&255]<<16|t[B>>>8&255]<<8|t[255&D])^o[E++],x=(t[D>>>24]<<24|t[j>>>16&255]<<16|t[_>>>8&255]<<8|t[255&B])^o[E++];d(h,U,(Z^f)>>>0),d(h,U+4,(k^c)>>>0),d(h,U+8,(q^i)>>>0),d(h,U+12,(x^u)>>>0),f=w,c=C,i=m,u=M}var F=h[h.length-1];if(F<1||F>16)return null;for(var G=h.length-F;G<h.length;G++)if(h[G]!==F)return null;return h.subarray(0,h.length-F)}}}(),CM_B64="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";function cmB64Dec(r){if(!(r=r.replace(/\s+/g,"")).length||r.length%4||!/^[A-Za-z0-9+\/]+={0,2}$/.test(r))return null;var n=cmB64Dec.m;if(!n){n=cmB64Dec.m=new Uint8Array(256);for(var t=0;t<64;t++)n[CM_B64.charCodeAt(t)]=t}for(var a="="===r.charAt(r.length-1)?"="===r.charAt(r.length-2)?2:1:0,e=r.length/4*3-a,o=new Uint8Array(e),h=0,f=0;f<r.length;f+=4){var c=n[r.charCodeAt(f)]<<18|n[r.charCodeAt(f+1)]<<12|n[r.charCodeAt(f+2)]<<6|n[r.charCodeAt(f+3)];h<e&&(o[h++]=c>>>16),h<e&&(o[h++]=c>>>8&255),h<e&&(o[h++]=255&c)}return o}function cmB64Enc(r){for(var n=[],t=[],a=r.length,e=0;e<a;e+=3){var o=r[e],h=e+1<a?r[e+1]:0,f=e+2<a?r[e+2]:0;t.push(CM_B64.charAt(o>>>2),CM_B64.charAt((3&o)<<4|h>>>4),e+1<a?CM_B64.charAt((15&h)<<2|f>>>6):"=",e+2<a?CM_B64.charAt(63&f):"="),t.length>=8192&&(n.push(t.join("")),t=[])}return n.push(t.join("")),n.join("")}function cmUtf8Dec(r){for(var n=[],t=[],a=0,e=r.length;a<e;){var o,h=r[a++];(o=h<128?h:h<224?(31&h)<<6|63&r[a++]:h<240?(15&h)<<12|(63&r[a++])<<6|63&r[a++]:(7&h)<<18|(63&r[a++])<<12|(63&r[a++])<<6|63&r[a++])>65535?(o-=65536,t.push(55296+(o>>10),56320+(1023&o))):t.push(o),t.length>=4096&&(n.push(String.fromCharCode.apply(null,t)),t=[])}return n.push(String.fromCharCode.apply(null,t)),n.join("")}function cmUtf8Enc(r){for(var n=r.length,t=new Uint8Array(3*n),a=0,e=0;e<n;e++){var o=r.charCodeAt(e);o>=55296&&o<56320&&e+1<n&&(o=65536+(o-55296<<10)+(r.charCodeAt(++e)-56320)),o<128?t[a++]=o:o<2048?(t[a++]=192|o>>6,t[a++]=128|63&o):o<65536?(t[a++]=224|o>>12,t[a++]=128|o>>6&63,t[a++]=128|63&o):(t[a++]=240|o>>18,t[a++]=128|o>>12&63,t[a++]=128|o>>6&63,t[a++]=128|63&o)}return t.subarray(0,a)}function cmMd5(r){var n,t=cmUtf8Enc(r),a=t.length,e=(a+8>>>6)+1,o=new Int32Array(16*e);for(n=0;n<a;n++)o[n>>2]|=t[n]<<n%4*8;o[a>>2]|=128<<a%4*8,o[16*e-2]=8*a;var h=cmMd5.K;if(!h)for(h=cmMd5.K=new Int32Array(64),n=0;n<64;n++)h[n]=0|Math.floor(4294967296*Math.abs(Math.sin(n+1)));for(var f=[7,12,17,22,5,9,14,20,4,11,16,23,6,10,15,21],c=1732584193,i=-271733879,u=-1732584194,v=271733878,l=0;l<o.length;l+=16){var A=c,g=i,y=u,U=v;for(n=0;n<64;n++){var w,C,m=n>>4;0===m?(w=g&y|~g&U,C=n):1===m?(w=U&g|~U&y,C=(5*n+1)%16):2===m?(w=g^y^U,C=(3*n+5)%16):(w=y^(g|~U),C=7*n%16);var p=f[4*m+n%4],s=A+w+h[n]+o[l+C]|0,d=U;U=y,y=g,g=g+(s<<p|s>>>32-p)|0,A=d}c=c+A|0,i=i+g|0,u=u+y|0,v=v+U|0}var M="",B=[c,i,u,v];for(n=0;n<4;n++)for(var _=0;_<4;_++){var j=B[n]>>>8*_&255;M+=(j<16?"0":"")+j.toString(16)}return M}

// ---------- 常量与状态 ----------

const VERSION = "v1.1.8";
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
function bytesOf(t){const n=new Uint8Array(t.length);for(let x=0;x<t.length;x++)n[x]=255&t.charCodeAt(x);return n}function aesEncStr(t,n,x){return cmB64Enc(CM_AES.encrypt(cmUtf8Enc(t),bytesOf(n),bytesOf(x)))}function aesDecStr(t,n,x){if("string"!=typeof t)return null;const e=cmB64Dec(t);if(!e||!e.length)return null;const r=CM_AES.decrypt(e,bytesOf(n),bytesOf(x));return r?cmUtf8Dec(r):null}function uuid(){return"xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g,function(t){const n=Math.floor(16*Math.random());return("x"===t?n:3&n|8).toString(16)})}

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

// 没有 HLWHD 或已过期时走 SSO 登录跳到活动页，逐跳收集 Set-Cookie 自举
async function bootstrapHlwhd(st) {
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
        if (!data.url) throw new Error("SSO 登录未返回活动页地址" + (resp && resp.code ? "（" + resp.code + "）" : ""));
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
        if (!st.hlwhd) throw new Error("活动页跳转未下发 HLWHD 会话");
        log(VERSION + " 周三充值日会话已自举获取");
        return true;
    } catch (e) {
        log(VERSION + " 周三充值日会话自举失败：" + errText(e));
        return false;
    }
}

function clearHlwhd(st) {
    delete st.hlwhd;
    delete st.notifiedWed;
    const cur = cookieHeaderMap(st.h5Cookie);
    delete cur.HLWHD_SESSION_TOKEN;
    st.h5Cookie = h5CookieOf(cur);
    saveState(st);
}

async function runWedTask(st) {
    let attempted = false;
    let bootOk = false;
    if (!st.hlwhd) { attempted = true; bootOk = await bootstrapHlwhd(st); }
    let info = await wedApi(st, "querySignActInfo", {});
    // 存的会话已过期时清掉再自举重试，不要直接报失效等明天
    if (info.code === "GOTO_LOGIN" && !attempted) {
        clearHlwhd(st);
        attempted = true;
        bootOk = await bootstrapHlwhd(st);
        if (bootOk) info = await wedApi(st, "querySignActInfo", {});
    } else if (info.code === "GOTO_LOGIN" && bootOk) {
        // 自举刚拿到的会话第一次查询仍回 GOTO_LOGIN 时再查一次
        info = await wedApi(st, "querySignActInfo", {});
    }
    if (info.code === "GOTO_LOGIN") {
        clearHlwhd(st);
        return "❌ 周三充值日打卡：活动会话已失效且自举未拿到，进一次周三充值日页面重新抓取";
    }
    if (info.code !== "0") return "❌ 周三充值日打卡：查询失败 " + info.code + " " + (info.msg || "");
    let data = info.data || {};
    const progress = function (d) {
        return d.signTimes != null ? "，打卡进度 " + d.signTimes + "/7 天" : "";
    };
    if (String(data.isTodaySign) === "1") return "✅ 周三充值日今日已打卡" + progress(data);
    const tasks = Array.isArray(data.taskList) ? data.taskList : [];
    log(VERSION + " 周三充值日查询：isTodaySign=" + data.isTodaySign + "，signTimes=" + data.signTimes +
        "，任务列表 " + tasks.map(function (t) {
            return (t.taskId || "?") + "/" + (t.status != null ? t.status : "?") +
                (t.taskName || t.name || t.title ? "(" + String(t.taskName || t.name || t.title).slice(0, 20) + ")" : "");
        }).join("，"));
    // llym 浏览任务完成一次后不能重复打卡，之后改调未完成的 ljdk 手动打卡任务（取编号最小的）
    let task = tasks.filter(function (t) { return t && t.taskId === "llym" && String(t.status) !== "2"; })[0];
    if (!task) {
        task = tasks.filter(function (t) { return t && /^ljdk\d+$/.test(t.taskId || "") && String(t.status) === "0"; })
            .sort(function (a, b) { return Number(a.taskId.slice(4)) - Number(b.taskId.slice(4)); })[0];
    }
    if (!task) return "⚠️ 周三充值日打卡：任务列表里没有可打卡任务";
    const fin = await wedApi(st, "signFinishTask", { taskId: task.taskId });
    log(VERSION + " 周三充值日打卡接口返回 " + ((fin && fin.code) || "") + " " + ((fin && fin.msg) || "") +
        "，任务 " + task.taskId + " 状态 " + task.status + "，打卡进度 " + (data.signTimes != null ? data.signTimes + "/7" : "未知"));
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
