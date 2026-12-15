/* 模型調色道場：index.html（ゲーム）と result.html（シェアされた結果）で共通のデータと計算 */
"use strict";

/* ================= 塗料データ（実在の顔料に寄せたチップ色） =================
   パレットは 2 種類: 基本 5 色（三原色＋白黒）と、中間色を足して黒を抜いた実践 11 色
   （黒は彩度を殺すので混ぜない、という実際の調色の考え方に合わせ、暗さや濁りはブラウン・補色・濃い色で作る）。
   ALL_PAINTS は全塗料（混色の計算用）、PAINTS は今のパレットの塗料（画面・探索・シェア用。setPalette で切り替える） */
var ALL_PAINTS = [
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
    chip: [246, 246, 243],
    max: 200  // 淡い色は白をたっぷり使うので、白だけ上限を大きくする
  },
  {
    id: "K", name: "ブラック", css: "#1a1a1e",
    sub: "一般的なブラック",
    chip: [26, 26, 30]
  },
  // ---- ここから実践パレットだけの中間色（原色を混ぜて作るより鮮やか。濁らせ役にも使える） ----
  {
    id: "OY", name: "オレンジイエロー", css: "#f7a600",
    sub: "赤みの黄",
    chip: [247, 166, 0]
  },
  {
    id: "O", name: "オレンジ", css: "#ee6414",
    sub: "鮮やかな橙",
    chip: [238, 100, 20]
  },
  {
    id: "R", name: "レッド", css: "#be1923",
    sub: "深みのある赤",
    chip: [190, 25, 35]
  },
  {
    id: "G", name: "グリーン", css: "#00a050",
    sub: "鮮やかな緑",
    chip: [0, 160, 80]
  },
  {
    id: "B", name: "ブルー", css: "#0046aa",
    sub: "赤みの青（コバルトブルー系）",
    chip: [0, 70, 170]
  },
  {
    id: "V", name: "バイオレット", css: "#4b2d96",
    sub: "青紫",
    chip: [75, 45, 150]
  },
  {
    id: "BR", name: "ブラウン", css: "#693c23",
    sub: "茶色。黒の代わりに濁らせる",
    chip: [105, 60, 35]
  }
];
var MAX_DROPS = 40;  // 白以外の 1 色あたりの上限（白は max）
ALL_PAINTS.forEach(function (p) { if (!p.max) p.max = MAX_DROPS; });
function paintsOf(ids) { return ids.map(function (id) { return paintById(id); }); }
var PALETTES = {
  basic: paintsOf(["C", "M", "Y", "W", "K"]),
  pro: paintsOf(["C", "M", "Y", "OY", "O", "R", "G", "B", "V", "BR", "W"])
};
var PALETTE_LABELS = { basic: "基本 5 色", pro: "実践 11 色" };
var PALETTE = "basic";
var PAINTS = PALETTES.basic;
function setPalette(name) {
  PALETTE = PALETTES[name] ? name : "basic";
  PAINTS = PALETTES[PALETTE];
}
function emptyDrops() {
  var d = {};
  PAINTS.forEach(function (p) { d[p.id] = 0; });
  return d;
}
function maxDropsOf(id) { return paintById(id).max; }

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
// 各塗料の反射率（線形RGB、下限を設けて完全な潰れを防ぐ）と、Kubelka-Munk の K/S（吸収と散乱の比）
function ksFromReflectance(r) { return (1 - r) * (1 - r) / (2 * r); }
function reflectanceFromKs(ks) { return 1 + ks - Math.sqrt(ks * ks + 2 * ks); }
ALL_PAINTS.forEach(function (p) {
  p.ref = p.chip.map(function (v) { return Math.max(srgbToLinear(v), 0.01); });
  p.ks = p.ref.map(ksFromReflectance);
});
function paintById(id) {
  for (var i = 0; i < ALL_PAINTS.length; i++) if (ALL_PAINTS[i].id === id) return ALL_PAINTS[i];
  return null;
}

/* 減法混色（Kubelka-Munk の単一定数モデル）：
   R / G / B の各チャンネルで、塗料の K/S を滴数で加重平均し、反射率に戻す。
   よく吸収する顔料ほど混色全体を強く暗くするので、実際の塗料に近い
   （三原色を等量混ぜると黒に近づき、黒は少量でも強く効く）。
   1 色だけなら元のチップ色に戻る。 */
function mixRGB(drops) {
  var total = 0, i;
  for (i = 0; i < ALL_PAINTS.length; i++) total += drops[ALL_PAINTS[i].id] || 0;
  if (total <= 0) return null;
  var out = [];
  for (var ch = 0; ch < 3; ch++) {
    var ks = 0;
    for (i = 0; i < ALL_PAINTS.length; i++) {
      var d = drops[ALL_PAINTS[i].id] || 0;
      if (d > 0) ks += d * ALL_PAINTS[i].ks[ch];
    }
    out.push(linearToSrgb(reflectanceFromKs(ks / total)));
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

/* "#E9BEA0" / "e9bea0" / "#ABC" → [r, g, b]。形式が違えば null */
function parseHexColor(text) {
  var m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(text || "").trim());
  if (!m) return null;
  var h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
  return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); });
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
  ALL_PAINTS.forEach(function (p) { t += d[p.id] || 0; });
  return t;
}
function share(d, id) {
  var t = totalDrops(d);
  return t > 0 ? (d[id] || 0) / t : 0;
}

/* 見本は 2 種類: 配合から作る見本（recipe あり）と、色そのものを指定する見本（recipe: null。画像から作るなど） */
function targetFromRecipe(recipe) {
  var rgb = mixRGB(recipe);
  return { recipe: recipe, rgb: rgb, lab: rgbToLab(rgb[0], rgb[1], rgb[2]) };
}
function targetFromRgb(rgb) {
  return { recipe: null, rgb: rgb.slice(), lab: rgbToLab(rgb[0], rgb[1], rgb[2]) };
}

/* 今のパレットの塗料で作れる、指定した色に一番近い配合を探す（色の見本の「再現の限界」と「配合の一例」用）。
   近似探索なので最適とは限らない（そのため画面では「目安」として案内する）。
   1. 有彩色の組み合わせ（基本 5 色は三原色の全組み合わせ、実践 11 色は 2 色まで）× 白の量 × 黒の有無（黒のあるパレットだけ）から始めて、1 色ずつ ±1〜16 滴動かす山登り
   2. 良かった候補を、2 色を同時に動かす手と、全体を拡大・縮小する手（割合を細かく合わせる）でさらに詰める
   色は配合の割合で決まるので、滴数の上限（各色の max）の範囲で十分細かく探せる。 */
function bestRecipeFor(lab) {
  var ids = PAINTS.map(function (p) { return p.id; });
  var n = ids.length;
  function cost(r) {
    var rgb = mixRGB(r);
    return rgb ? deltaE00(rgbToLab(rgb[0], rgb[1], rgb[2]), lab) : Infinity;
  }
  function valid(r) {
    var total = 0;
    for (var i = 0; i < n; i++) {
      if (r[ids[i]] < 0 || r[ids[i]] > PAINTS[i].max) return false;
      total += r[ids[i]];
    }
    return total > 0;
  }
  function copy(r) { var c = {}; ids.forEach(function (id) { c[id] = r[id]; }); return c; }
  // neighbors(r) が返す候補のうち良くなるものへ移り続ける
  function climb(r, c, neighbors) {
    for (var iter = 0; iter < 500; iter++) {
      var improved = false;
      neighbors(r).forEach(function (cand) {
        if (!valid(cand)) return;
        var cc = cost(cand);
        if (cc < c - 1e-9) { r = cand; c = cc; improved = true; }
      });
      if (!improved || c < 0.01) break;
    }
    return { recipe: r, dE: c };
  }
  var singleSteps = [-16, -8, -4, -2, -1, 1, 2, 4, 8, 16];
  function singleMoves(r) {
    var list = [];
    ids.forEach(function (id) {
      singleSteps.forEach(function (d) { var c = copy(r); c[id] += d; list.push(c); });
    });
    return list;
  }
  var pairSteps = [-2, -1, 1, 2];
  var scales = [0.5, 0.75, 0.9, 1.1, 1.25, 1.5, 2];
  function fineMoves(r) {
    var list = singleMoves(r);
    for (var i = 0; i < n; i++) {
      for (var j = i + 1; j < n; j++) {
        pairSteps.forEach(function (a) {
          pairSteps.forEach(function (b) {
            var c = copy(r); c[ids[i]] += a; c[ids[j]] += b; list.push(c);
          });
        });
      }
    }
    scales.forEach(function (k) {
      var c = {};
      ids.forEach(function (id) { c[id] = Math.round(r[id] * k); });
      list.push(c);
    });
    return list;
  }

  var chromatic = ids.filter(function (id) { return id !== "W" && id !== "K"; });
  var hasBlack = ids.indexOf("K") >= 0;
  var maxColors = chromatic.length <= 3 ? 3 : 2;
  var results = [];
  for (var mask = 0; mask < (1 << chromatic.length); mask++) {
    var bits = 0;
    for (var b = mask; b; b >>= 1) bits += b & 1;
    if (bits > maxColors) continue;
    [0, 12, 100, maxDropsOf("W")].forEach(function (w) {  // 淡い色は白を多くしないと届かないので、白の多い出発点も試す
      (hasBlack ? [0, 1] : [0]).forEach(function (k) {
        var r = {};
        ids.forEach(function (id) { r[id] = 0; });
        chromatic.forEach(function (id, ci) { if (mask & (1 << ci)) r[id] = 12; });
        r.W = w;
        if (hasBlack) r.K = k;
        if (!valid(r)) return;
        results.push(climb(r, cost(r), singleMoves));
      });
    });
  }
  results.sort(function (a, b) { return a.dE - b.dE; });
  // 上位の候補だけを細かい手で詰める（重複は除く）
  var seen = {}, best = null;
  for (var i = 0, refined = 0; i < results.length && refined < 12; i++) {
    var key = JSON.stringify(results[i].recipe);
    if (seen[key]) continue;
    seen[key] = true;
    refined++;
    var f = climb(results[i].recipe, results[i].dE, fineMoves);
    if (!best || f.dE < best.dE) best = f;
  }
  best.rgb = mixRGB(best.recipe);
  return best;
}

function rankFor(dE) {
  if (dE <= 2) return { rank: "S", title: "プロ級の調色！", comment: "目視ではほぼ見分けがつかないレベルです。実塗料でもこの精度はなかなか出ません。" };
  if (dE <= 4) return { rank: "A", title: "ほぼ完璧です", comment: "わずかな差しかありません。ここまで寄せられれば実戦でも十分通用します。" };
  if (dE <= 7) return { rank: "B", title: "合格ライン", comment: "並べて比べれば少し差が分かりますが、単体では気づきにくい範囲です。" };
  if (dE <= 12) return { rank: "C", title: "あと一歩", comment: "方向は合っています。ヒントの「足すだけの次の一手」を試すと、作った色のままぐっと近づくはずです。" };
  return { rank: "D", title: "まだ差があります", comment: "ヒントを確認してください。通常は今の色に足して直せますが、濁りが取り返しがつかない場合は作り直しレシピが出ます。" };
}

/* 色の見本（5 色で再現しきれない色）で、作れる限界の近くまで来たときは「限界に到達」として伝える。
   ランクの文字は ΔE の値のまま。limitDE: 再現の限界 ΔE（配合の見本なら null） */
var LIMIT_MARGIN = 0.5;
function rankWithLimit(dE, limitDE) {
  var r = rankFor(dE);
  if (limitDE == null || limitDE <= 2 || dE > limitDE + LIMIT_MARGIN) return r;
  return {
    rank: r.rank, reached: true, title: "再現の限界に到達！",
    comment: "この見本は " + PAINTS.length + " 色の塗料では再現しきれない色です（作れる限界の目安は ΔE " + limitDE.toFixed(1) + "）。あなたの調色は、その限界まで近づいています。"
  };
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

/* ================= 配合の答え合わせ（割合で比較） ================= */
/* 色は配合の比率で決まるため、滴数ではなく割合で比較する */
function recipeCompareHtml(mineLabel, mine, mineRgb, target, targetRgb, targetLabel) {
  var maxShare = Math.max.apply(null, PAINTS.map(function (p) {
    return Math.max(share(target, p.id), share(mine, p.id));
  }));
  var rows = "";
  PAINTS.forEach(function (p) {
    var mineDrops = mine[p.id] || 0, targetDrops = target[p.id] || 0;
    if (PAINTS.length > 5 && !mineDrops && !targetDrops) return;  // 色数の多いパレットでは、どちらも使っていない色は省く
    var mineShare = share(mine, p.id), targetShare = share(target, p.id);
    rows += '<div class="recipe-row"><span class="r-name"><span class="dot" style="background:' + p.css + '"></span>' + p.name + '</span>' +
      '<span class="rbar"><div style="width:' + (mineShare / maxShare * 100) + '%;background:' + p.css + '"></div><span>' + Math.round(mineShare * 100) + '%・' + mineDrops + '滴</span></span>' +
      '<span class="rbar"><div style="width:' + (targetShare / maxShare * 100) + '%;background:' + p.css + '"></div><span>' + Math.round(targetShare * 100) + '%・' + targetDrops + '滴</span></span></div>';
  });
  return '<div class="recipe-legend"><span></span><span>' + escapeHtml(mineLabel) + '（' + toHex(mineRgb) + '）</span><span>' + escapeHtml(targetLabel || "見本の配合") + '（' + toHex(targetRgb) + '）</span></div>' + rows;
}

/* ================= 結果のシェア =================
   URL のハッシュに「難易度・見本（配合または色）・シェアした人の配合」を難読化して入れる。
   例: result.html#r=XXXXXXXXXXXXXXXXXX （ゲーム画面への挑戦リンクも index.html#r=… で同じ形式）
   中身（基本 5 色は 13 バイト）: [版, 種類, 見本×5, シェアした人の滴数×5（なしは全部 0）, チェックサム]
     種類 0〜2 = 難易度（見本は滴数×5）、種類 3 = 色の見本（見本は R, G, B, 0, 0）。
     げきむず（塗料を戻せないモード）の結果は種類に GEKIMUZU_FLAG（0x10）を足す。
     実践 11 色の結果は種類に PRO_FLAG（0x20）を足し、見本・配合が 11 色分になる（25 バイト）。
     キーは長さが足りない分を繰り返して使う
   これを固定キーとの XOR（直前の出力も混ぜる）で見えにくくし、URL 用の Base64 にする。
   答えが URL から一目で読めないようにするための難読化で、暗号ではない（ソースを読めば復元できる）。
   ΔE とランクは配合から計算し直すので URL には入れない。 */
var SITE_URL = "https://saxist07.github.io/choshoku-dojo/";
var DIFFICULTIES = ["easy", "normal", "hard"];
var DIFFICULTY_LABELS = { easy: "かんたん", normal: "ふつう", hard: "むずかしい" };
var SHARE_VERSION = 2;  // 1: 旧計算（v1/ に凍結）、2: Kubelka-Munk
var COLOR_TARGET_KIND = 3;
var GEKIMUZU_FLAG = 0x10;
var PRO_FLAG = 0x20;
var SHARE_KEY = [0x9e, 0x37, 0x79, 0xb9, 0x7f, 0x4a, 0x7c, 0x15, 0xf3, 0x9c, 0xc0, 0x60, 0x5c];
function siteBaseUrl() {
  // ローカル（file://）で開いているときも公開 URL で共有する
  return /^https?:$/.test(location.protocol) ? location.origin + location.pathname.replace(/[^\/]*$/, "") : SITE_URL;
}
function shareChecksum(bytes) {
  var sum = 0;
  for (var i = 0; i < bytes.length; i++) sum = (sum + bytes[i] * (i + 7)) % 256;
  return sum;
}
/* target は配合（{C, M, Y, W, K, …}）か、色の見本（{ rgb: [r, g, b] }。このとき difficulty は無視）。
   gekimuzu は塗料を戻せないモードで遊んだ結果かどうか、palette は "basic"（省略時）か "pro" */
function buildShareHash(difficulty, target, mine, gekimuzu, palette) {
  var paints = PALETTES[palette] || PALETTES.basic;
  var bytes = [SHARE_VERSION];
  var flag = (gekimuzu ? GEKIMUZU_FLAG : 0) | (palette === "pro" ? PRO_FLAG : 0);
  if (target.rgb) {
    bytes.push(COLOR_TARGET_KIND | flag, target.rgb[0], target.rgb[1], target.rgb[2]);
    for (var z = 3; z < paints.length; z++) bytes.push(0);
  } else {
    bytes.push(DIFFICULTIES.indexOf(difficulty) | flag);
    paints.forEach(function (p) { bytes.push(target[p.id] || 0); });
  }
  paints.forEach(function (p) { bytes.push(mine ? mine[p.id] || 0 : 0); });
  bytes.push(shareChecksum(bytes));
  var out = "", prev = 0;
  for (var i = 0; i < bytes.length; i++) {
    prev = bytes[i] ^ SHARE_KEY[i % SHARE_KEY.length] ^ prev;
    out += String.fromCharCode(prev);
  }
  return "#r=" + btoa(out).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
/* 配合を読み取る。範囲外なら null、全部 0 なら空（{}）として区別する */
function dropsFrom(bytes, offset, paints) {
  var recipe = {};
  for (var i = 0; i < paints.length; i++) {
    if (bytes[offset + i] > paints[i].max) return null;
    recipe[paints[i].id] = bytes[offset + i];
  }
  return recipe;
}
/* #r= を復号してバイト列にする。形式違い・改変（チェックサム不一致）は null */
function decodeShareBytes(hash) {
  var m = /^#r=([A-Za-z0-9_-]{18}|[A-Za-z0-9_-]{34})$/.exec(hash || "");  // 基本 5 色は 13 バイト、実践 11 色は 25 バイト
  if (!m) return null;
  var raw;
  try {
    raw = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
  } catch (e) {
    return null;
  }
  if (raw.length !== 13 && raw.length !== 25) return null;
  var bytes = [], prev = 0;
  for (var i = 0; i < raw.length; i++) {
    var c = raw.charCodeAt(i);
    bytes.push(c ^ SHARE_KEY[i % SHARE_KEY.length] ^ prev);
    prev = c;
  }
  if (shareChecksum(bytes.slice(0, -1)) !== bytes[bytes.length - 1]) return null;
  return bytes;
}
/* 旧版（版 1）のシェアリンクなら、凍結した v1/ の同じページへ転送する。転送したら true */
function redirectLegacyShare(page) {
  var bytes = decodeShareBytes(location.hash);
  if (!bytes || bytes[0] !== 1) return false;
  location.replace("v1/" + page + location.hash);
  return true;
}
/* 不正な値（形式違い・改変・範囲外・別の版）は null。シェアした人の配合は省略可（mine: null）。
   配合の見本: { difficulty, target: 配合, rgb: null, mine, gekimuzu, palette }
   色の見本:   { difficulty: null, target: null, rgb: [r, g, b], mine, gekimuzu, palette } */
function parseShareHash(hash) {
  var bytes = decodeShareBytes(hash);
  if (!bytes || bytes[0] !== SHARE_VERSION) return null;
  var gekimuzu = (bytes[1] & GEKIMUZU_FLAG) !== 0;
  var palette = bytes[1] & PRO_FLAG ? "pro" : "basic";
  var kind = bytes[1] & ~(GEKIMUZU_FLAG | PRO_FLAG);
  var paints = PALETTES[palette], n = paints.length;
  if (bytes.length !== 3 + 2 * n) return null;  // パレットと長さが合わない
  var mine = dropsFrom(bytes, 2 + n, paints);
  if (!mine) return null;
  mine = totalDrops(mine) > 0 ? mine : null;
  if (kind === COLOR_TARGET_KIND) {
    for (var z = 5; z < 2 + n; z++) if (bytes[z] !== 0) return null;
    return { difficulty: null, target: null, rgb: [bytes[2], bytes[3], bytes[4]], mine: mine, gekimuzu: gekimuzu, palette: palette };
  }
  var difficulty = DIFFICULTIES[kind];
  if (!difficulty) return null;
  var target = dropsFrom(bytes, 2, paints);
  if (!target || totalDrops(target) === 0) return null;
  return { difficulty: difficulty, target: target, rgb: null, mine: mine, gekimuzu: gekimuzu, palette: palette };
}
/* parseShareHash の結果から見本を作る */
function targetOfShared(shared) {
  return shared.target ? targetFromRecipe(shared.target) : targetFromRgb(shared.rgb);
}
/* 見本（targetFromRecipe / targetFromRgb の結果）と配合から ΔE とランクを計算する */
function judge(target, mine) {
  var t = target, m = targetFromRecipe(mine);
  var dE = deltaE00(m.lab, t.lab);
  return { target: t, mine: m, dE: dE, rank: rankFor(dE) };
}
