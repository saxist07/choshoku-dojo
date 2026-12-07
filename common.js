/* 模型調色道場：index.html（ゲーム）と result.html（シェアされた結果）で共通のデータと計算 */
"use strict";

/* ================= 塗料データ（実在の顔料三原色に寄せたチップ色） ================= */
var PAINTS = [
  {
    id: "C", name: "シアン", css: "#008ed0",
    sub: "純色シアン相当（フタロシアニン系）",
    chip: [0, 142, 208]
  },
  {
    id: "M", name: "マゼンタ", css: "#cb0069",
    sub: "純色マゼンタ相当（キナクリドン系）",
    chip: [203, 0, 105]
  },
  {
    id: "Y", name: "イエロー", css: "#facd00",
    sub: "純色イエロー相当",
    chip: [250, 205, 0]
  },
  {
    id: "W", name: "ホワイト", css: "#f6f6f3",
    sub: "一般的なホワイト",
    chip: [246, 246, 243]
  },
  {
    id: "K", name: "ブラック", css: "#1a1a1e",
    sub: "一般的なブラック",
    chip: [26, 26, 30]
  }
];
var MAX_DROPS = 40;

/* ================= 色計算ユーティリティ ================= */
function srgbToLinear(v) {
  v /= 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
function linearToSrgb(v) {
  v = Math.max(0, Math.min(1, v));
  var s = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.round(s * 255);
}
// 各塗料の反射率（線形RGB、下限を設けて完全な潰れを防ぐ）
PAINTS.forEach(function (p) {
  p.ref = p.chip.map(function (v) { return Math.max(srgbToLinear(v), 0.02); });
  p.logRef = p.ref.map(function (v) { return Math.log(v); });
});
function paintById(id) {
  for (var i = 0; i < PAINTS.length; i++) if (PAINTS[i].id === id) return PAINTS[i];
  return null;
}

/* 減法混色：反射率の重み付き幾何平均 */
function mixRGB(drops) {
  var total = 0, i;
  for (i = 0; i < PAINTS.length; i++) total += drops[PAINTS[i].id] || 0;
  if (total <= 0) return null;
  var out = [];
  for (var ch = 0; ch < 3; ch++) {
    var s = 0;
    for (i = 0; i < PAINTS.length; i++) {
      var d = drops[PAINTS[i].id] || 0;
      if (d > 0) s += d * PAINTS[i].logRef[ch];
    }
    out.push(linearToSrgb(Math.exp(s / total)));
  }
  return out;
}

function rgbToLab(r, g, b) {
  var R = srgbToLinear(r), G = srgbToLinear(g), B = srgbToLinear(b);
  var X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  var Y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  var Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  function f(t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; }
  var fx = f(X), fy = f(Y), fz = f(Z);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}
function chroma(lab) { return Math.hypot(lab.a, lab.b); }

/* CIEDE2000 色差 */
function deltaE00(p, q) {
  var rad = Math.PI / 180;
  var C1 = chroma(p), C2 = chroma(q);
  var Cbar = (C1 + C2) / 2;
  var Cbar7 = Math.pow(Cbar, 7);
  var G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));
  var a1p = p.a * (1 + G), a2p = q.a * (1 + G);
  var C1p = Math.hypot(a1p, p.b), C2p = Math.hypot(a2p, q.b);
  function hp(ap, b) {
    if (ap === 0 && b === 0) return 0;
    var h = Math.atan2(b, ap) / rad;
    return h < 0 ? h + 360 : h;
  }
  var h1p = hp(a1p, p.b), h2p = hp(a2p, q.b);
  var dLp = q.L - p.L, dCp = C2p - C1p, dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360;
  }
  var dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp * rad / 2);
  var Lbarp = (p.L + q.L) / 2, Cbarp = (C1p + C2p) / 2, hbarp;
  if (C1p * C2p === 0) hbarp = h1p + h2p;
  else if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
  else if (h1p + h2p < 360) hbarp = (h1p + h2p + 360) / 2;
  else hbarp = (h1p + h2p - 360) / 2;
  var T = 1 - 0.17 * Math.cos((hbarp - 30) * rad) + 0.24 * Math.cos(2 * hbarp * rad)
        + 0.32 * Math.cos((3 * hbarp + 6) * rad) - 0.20 * Math.cos((4 * hbarp - 63) * rad);
  var dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
  var Rc = 2 * Math.sqrt(Math.pow(Cbarp, 7) / (Math.pow(Cbarp, 7) + Math.pow(25, 7)));
  var Sl = 1 + (0.015 * Math.pow(Lbarp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbarp - 50, 2));
  var Sc = 1 + 0.045 * Cbarp;
  var Sh = 1 + 0.015 * Cbarp * T;
  var Rt = -Math.sin(2 * dTheta * rad) * Rc;
  var tL = dLp / Sl, tC = dCp / Sc, tH = dHp / Sh;
  return Math.sqrt(tL * tL + tC * tC + tH * tH + Rt * tC * tH);
}

function toHex(rgb) {
  return "#" + rgb.map(function (v) {
    var s = v.toString(16);
    return s.length < 2 ? "0" + s : s;
  }).join("").toUpperCase();
}
function scoreFromDE(dE) { return Math.max(0, Math.min(100, Math.round(100 - dE * 2.6))); }
/* 一致度メーターの色（近い: 緑 / まずまず: アクセント / 遠い: 赤） */
function meterColor(dE) { return dE <= 3 ? "var(--good)" : dE <= 8 ? "var(--accent)" : "var(--bad-line)"; }

function totalDrops(d) {
  var t = 0;
  PAINTS.forEach(function (p) { t += d[p.id] || 0; });
  return t;
}
function share(d, id) {
  var t = totalDrops(d);
  return t > 0 ? (d[id] || 0) / t : 0;
}

function targetFromRecipe(recipe) {
  var rgb = mixRGB(recipe);
  return { recipe: recipe, rgb: rgb, lab: rgbToLab(rgb[0], rgb[1], rgb[2]) };
}

function rankFor(dE) {
  if (dE <= 2) return { rank: "S", title: "プロ級の調色！", comment: "目視ではほぼ見分けがつかないレベルです。実塗料でもこの精度はなかなか出ません。" };
  if (dE <= 4) return { rank: "A", title: "ほぼ完璧です", comment: "わずかな差しかありません。ここまで寄せられれば実戦でも十分通用します。" };
  if (dE <= 7) return { rank: "B", title: "合格ライン", comment: "並べて比べれば少し差が分かりますが、単体では気づきにくい範囲です。" };
  if (dE <= 12) return { rank: "C", title: "あと一歩", comment: "方向は合っています。ヒントの「足すだけの次の一手」を試すと、作った色のままぐっと近づくはずです。" };
  return { rank: "D", title: "まだ差があります", comment: "ヒントを確認してください。通常は今の色に足して直せますが、濁りが取り返しがつかない場合は作り直しレシピが出ます。" };
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

/* ================= 配合の答え合わせ（割合で比較） ================= */
/* 色は配合の比率で決まるため、滴数ではなく割合で比較する */
function recipeCompareHtml(mineLabel, mine, mineRgb, target, targetRgb) {
  var maxShare = Math.max.apply(null, PAINTS.map(function (p) {
    return Math.max(share(target, p.id), share(mine, p.id));
  }));
  var rows = "";
  PAINTS.forEach(function (p) {
    var m = mine[p.id] || 0, a = target[p.id] || 0;
    var ms = share(mine, p.id), as = share(target, p.id);
    rows += '<div class="recipe-row"><span class="r-name"><span class="dot" style="background:' + p.css + '"></span>' + p.name + '</span>' +
      '<span class="rbar"><div style="width:' + (ms / maxShare * 100) + '%;background:' + p.css + '"></div><span>' + Math.round(ms * 100) + '%・' + m + '滴</span></span>' +
      '<span class="rbar"><div style="width:' + (as / maxShare * 100) + '%;background:' + p.css + '"></div><span>' + Math.round(as * 100) + '%・' + a + '滴</span></span></div>';
  });
  return '<div class="recipe-legend"><span></span><span>' + escapeHtml(mineLabel) + '（' + toHex(mineRgb) + '）</span><span>見本の配合（' + toHex(targetRgb) + '）</span></div>' + rows;
}

/* ================= 結果のシェア =================
   URL のハッシュに「難易度・見本の配合・シェアした人の配合」を入れる。
   例: result.html#v=1&d=normal&t=10.0.5.3.0&m=12.0.6.3.0
   （t / m は PAINTS の順の滴数。ΔE とランクは配合から計算し直すので URL には入れない）
   ゲーム画面への挑戦リンクも同じ形式（index.html#…）。 */
var SITE_URL = "https://saxist07.github.io/choshoku-dojo/";
var DIFFICULTIES = ["easy", "normal", "hard"];
var DIFFICULTY_LABELS = { easy: "かんたん", normal: "ふつう", hard: "むずかしい" };
function siteBaseUrl() {
  // ローカル（file://）で開いているときも公開 URL で共有する
  return /^https?:$/.test(location.protocol) ? location.origin + location.pathname.replace(/[^\/]*$/, "") : SITE_URL;
}
function encodeDrops(recipe) {
  return PAINTS.map(function (p) { return recipe[p.id] || 0; }).join(".");
}
function buildShareHash(difficulty, target, mine) {
  return "#v=1&d=" + difficulty + "&t=" + encodeDrops(target) + (mine ? "&m=" + encodeDrops(mine) : "");
}
/* "10.0.5.3.0" → 配合。不正（数でない・範囲外・全部 0）なら null */
function parseDrops(str) {
  var parts = (str || "").split(".");
  if (parts.length !== PAINTS.length) return null;
  var recipe = {};
  for (var i = 0; i < parts.length; i++) {
    if (!/^\d{1,2}$/.test(parts[i])) return null;
    var n = parseInt(parts[i], 10);
    if (n > MAX_DROPS) return null;
    recipe[PAINTS[i].id] = n;
  }
  return totalDrops(recipe) > 0 ? recipe : null;
}
/* 不正な値は null。m は省略可（あれば検証する）。値は数値として検証し、文字列のまま HTML に埋め込まない */
function parseShareHash(hash) {
  if (!hash || hash.charAt(0) !== "#") return null;
  var params = new URLSearchParams(hash.slice(1));
  if (params.get("v") !== "1") return null;
  var difficulty = params.get("d");
  if (DIFFICULTIES.indexOf(difficulty) < 0) return null;
  var target = parseDrops(params.get("t"));
  if (!target) return null;
  var mine = null;
  if (params.has("m")) {
    mine = parseDrops(params.get("m"));
    if (!mine) return null;
  }
  return { difficulty: difficulty, target: target, mine: mine };
}
/* 見本と配合から ΔE とランクを計算する */
function judge(target, mine) {
  var t = targetFromRecipe(target), m = targetFromRecipe(mine);
  var dE = deltaE00(m.lab, t.lab);
  return { target: t, mine: m, dE: dE, rank: rankFor(dE) };
}
