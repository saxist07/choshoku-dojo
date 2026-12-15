// 混色の計算、ヒント（2 手読み）、結果シェアの URL（生成・読み取り・改変検知）、
// 共有リンクで開いたときの両ページの振る舞い、旧版（v1）リンクの転送と表示を確認する。
// 実行: node tests/share.test.js （依存なし。Node 18 以上）
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
// ページ固有のインラインスクリプト（src なしの <script>）を取り出す
function inlineScript(file) {
  const m = /<script>([\s\S]*?)<\/script>/.exec(read(file));
  assert.ok(m, file + " にインラインスクリプトがない");
  return m[1];
}
// 現行版（ルート）と、凍結した旧版（v1/）
const V2 = { common: read("common.js"), index: inlineScript("index.html"), result: inlineScript("result.html") };
const V1 = { common: read("v1/common.js"), index: inlineScript("v1/index.html"), result: inlineScript("v1/result.html") };
const indexScript = V2.index, resultScript = V2.result;
// 旧版で実際に X に投稿された形式のリンク（版 1、難易度むずかしい、見本 C10 Y5 W3 K1、配合 C12 Y6 W3）
const LEGACY_LINK = "#r=n6rZYBpTLjfEXp39tQ";

// ---- 最小限の DOM の代わり ----
function el() {
  const t = {
    style: {}, hidden: false, innerHTML: "", textContent: "", value: 0, offsetHeight: 100,
    classList: { add() {}, remove() {}, toggle() { return false; }, contains() { return false; } },
    addEventListener(type, fn) { t["on" + type] = fn; }, querySelectorAll() { return []; }, querySelector() { return el(); },
    setAttribute(k, v) { t["@" + k] = v; }, getAttribute(k) { return t["@" + k] ?? null; },
    scrollIntoView() {}, closest() { return el(); },
    getBoundingClientRect() { return { top: 0, bottom: 0, height: 0 }; },
  };
  return t;
}
// common.js とページのスクリプトは同じグローバルを共有するので、連結して実行する
function load(pageScript, hash, exportNames, common = V2.common, search = "") {
  const els = {}, replaced = [], navigated = [];
  const seg = ["easy", "normal", "hard"].map((d) => { const e = el(); e["@data-diff"] = d; return e; });
  if (pageScript.includes("data-mode")) { const g = el(); g["@data-mode"] = "gekimuzu"; seg.push(g); }
  const paletteBtns = ["basic", "pro"].map((p) => { const e = el(); e["@data-palette"] = p; return e; });
  const document = {
    getElementById: (id) => els[id] || (els[id] = el()),
    querySelector: () => el(),
    querySelectorAll: (s) => (s === ".app-header .seg button" || s === ".seg button" ? seg : s === ".palette-seg button" ? paletteBtns : []),
    body: el(),
    fonts: null,
  };
  const location = { hash, protocol: "https:", origin: "https://saxist07.github.io", pathname: "/choshoku-dojo/index.html", search,
    replace: (u) => navigated.push(u) };
  const history = { replaceState: (a, b, u) => {
    replaced.push(u);
    const m = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(u);
    location.search = m[2] || ""; location.hash = m[3] || "";
  } };
  const window = { addEventListener() {}, scrollTo() {} };
  const src = common + "\n" + pageScript + "\nreturn {" + exportNames + "};";
  const api = new Function("document", "window", "location", "history", "getComputedStyle", src)(
    document, window, location, history, () => ({ rowGap: "14px", top: "8px" }));
  return { api, els, seg, paletteBtns, replaced, navigated };
}
const IDX = "state, parseShareHash, buildShareHash, shareIntentUrl, rankFor, judge, siteBaseUrl, scoreFromDE, SHARE_KEY, shareChecksum, mixRGB, rgbToLab, PAINTS, bestAddMoves, targetFromRecipe, targetFromRgb, bestRecipeFor, averageColor, showResult, buildGuide, canChange, resultImageInfo, recordImageInfo, sharePercentText";

const { api } = load(indexScript, "", IDX);
const T = { C: 10, M: 0, Y: 5, W: 3, K: 1 }, M = { C: 12, M: 0, Y: 6, W: 3, K: 0 };
const hT = api.buildShareHash("hard", T), hTM = api.buildShareHash("hard", T, M);

// 任意のバイト列を本体と同じ手順で符号化する（不正値のテスト用）
function encodeBytes(bytes, withChecksum = true) {
  const all = withChecksum ? bytes.concat([api.shareChecksum(bytes)]) : bytes;
  let out = "", prev = 0;
  all.forEach((b, i) => { prev = (b ^ api.SHARE_KEY[i] ^ prev) & 255; out += String.fromCharCode(prev); });
  return "#r=" + Buffer.from(out, "latin1").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// 実践 11 色（25 バイト）用。チェックサムを付けて同じ手順で符号化する
function encodeLong(bytes) {
  const all = bytes.concat([api.shareChecksum(bytes)]);
  let out = "", prev = 0;
  all.forEach((b, i) => { prev = (b ^ api.SHARE_KEY[i % api.SHARE_KEY.length] ^ prev) & 255; out += String.fromCharCode(prev); });
  return "#r=" + Buffer.from(out, "latin1").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const tests = {
  "混色: 三原色を等量混ぜると黒に近い暗い色になる"() {
    const c = api.mixRGB({ C: 10, M: 10, Y: 10, W: 0, K: 0 });
    assert.ok(api.rgbToLab(...c).L < 25, "L=" + api.rgbToLab(...c).L);
  },
  "混色: 1 色だけならその塗料の色、2 原色は鮮やかに混ざる"() {
    assert.deepStrictEqual(api.mixRGB({ K: 3 }), [26, 26, 30]);
    assert.deepStrictEqual(api.mixRGB({ W: 5 }), [246, 246, 243]);
    const green = api.mixRGB({ C: 10, Y: 10 });
    assert.ok(green[1] > 150 && green[0] < 60 && green[2] < 60, "C+Y=" + green);
  },
  "混色: 黒は少量でも強く効く（1 割で明度が大きく下がる）"() {
    const L = (d) => api.rgbToLab(...api.mixRGB(d)).L;
    assert.ok(L({ W: 9, K: 1 }) < L({ W: 10 }) - 30);
  },
  "ヒント: 1 手では近づかない谷では、2 手読みの一手（続けて足す色つき）を出す"() {
    // 見本 M10 Y4 W7 に対して M15 Y5 W6 まで来た状態。どれか 1 色を足すだけでは ΔE が下がらない
    const r = load(indexScript, "", IDX);
    const target = { C: 0, M: 10, Y: 4, W: 7, K: 0 }, drops = { C: 0, M: 15, Y: 5, W: 6, K: 0 };
    const rgb = r.api.mixRGB(target);
    r.api.state.target = { recipe: target, rgb, lab: r.api.rgbToLab(...rgb) };
    const cur = r.api.judge(r.api.targetFromRecipe(target), drops).dE;
    const moves = r.api.bestAddMoves(drops, cur);
    assert.ok(moves.length > 0 && moves[0].next, "2 手読みの一手が出ない");
    assert.notStrictEqual(moves[0].next.paint.id, moves[0].paint.id);
    assert.ok(moves[0].next.dE < cur - 0.5, `2 手後に近づかない: ${cur} → ${moves[0].next.dE}`);
  },
  "生成した URL を読み取ると元に戻る（配合あり／なし）"() {
    assert.match(hTM, /^#r=[A-Za-z0-9_-]{18}$/);
    assert.deepStrictEqual(api.parseShareHash(hTM), { difficulty: "hard", target: T, rgb: null, mine: M, gekimuzu: false, palette: "basic" });
    assert.deepStrictEqual(api.parseShareHash(hT), { difficulty: "hard", target: T, rgb: null, mine: null, gekimuzu: false, palette: "basic" });
    assert.notStrictEqual(hT, hTM);
    assert.notStrictEqual(api.buildShareHash("easy", T, M), hTM, "難易度が違えば別の符号");
  },
  "上限の 40 滴は受け付ける"() {
    const r = api.parseShareHash(api.buildShareHash("easy", { C: 40, M: 0, Y: 0, W: 0, K: 0 }, { C: 0, M: 0, Y: 0, W: 0, K: 40 }));
    assert.strictEqual(r.target.C, 40);
    assert.strictEqual(r.mine.K, 40);
  },
  "テスト用の符号化が本体と一致する"() {
    assert.strictEqual(encodeBytes([2, 2, 10, 0, 5, 3, 1, 12, 0, 6, 3, 0]), hTM);
  },
  "不正な URL はすべて null"() {
    const bad = [
      "", "#", "#r=", "#r=abc", "#r=" + "!".repeat(18), "#r=" + "A".repeat(19), "r=" + hTM.slice(3),
      "#v=1&d=easy&t=1.0.0.0.0", hTM + "A",
      encodeBytes([3, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]),             // 未知の版
      encodeBytes([2, 4, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]),             // 種類が範囲外
      encodeBytes([2, 3, 10, 20, 30, 1, 0, 0, 0, 0, 0, 0]),          // 色の見本の空き領域が 0 でない
      encodeBytes([2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 41]),            // 黒が 40 滴超
      encodeBytes([2, 1, 1, 0, 0, 0, 201, 0, 0, 0, 0, 0]),           // 白が 200 滴超
      encodeBytes([2, 1, 41, 0, 0, 0, 0, 0, 0, 0, 0, 0]),            // 見本が 40 滴超
      encodeBytes([2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 99]),            // 配合が 40 滴超
      encodeBytes([2, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]),             // 見本が全部 0
      encodeBytes([2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], false),   // チェックサム不一致
    ];
    bad.forEach((b) => assert.strictEqual(api.parseShareHash(b), null, "弾くべき: " + b));
  },
  "1 文字でも書き換えると無効になる（全位置・全文字）"() {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const original = JSON.stringify(api.parseShareHash(hTM));
    let accepted = 0, tried = 0;
    for (let i = 3; i < hTM.length; i++) for (const c of chars) {
      if (c === hTM[i]) continue;
      tried++;
      const r = api.parseShareHash(hTM.slice(0, i) + c + hTM.slice(i + 1));
      if (r && JSON.stringify(r) !== original) accepted++;
    }
    assert.ok(accepted / tried < 0.01, `改変を ${accepted}/${tried} 件受け付けた`);
  },
  "ゲーム画面：挑戦リンクで開くと同じ見本・難易度で始まり、ハッシュを消す"() {
    const target = { C: 12, M: 0, Y: 7, W: 4, K: 0 }, mine = { C: 12, M: 0, Y: 7, W: 0, K: 0 };
    const r = load(indexScript, api.buildShareHash("easy", target, mine), IDX);
    assert.deepStrictEqual(r.api.state.target.recipe, target);
    assert.strictEqual(r.api.state.difficulty, "easy");
    assert.deepStrictEqual(r.seg.map((s) => s["@aria-pressed"]), ["true", "false", "false", "false"]);
    assert.strictEqual(r.els.sharedBanner.hidden, false);
    const j = r.api.judge(r.api.targetFromRecipe(target), mine);
    assert.strictEqual(r.els.sharedBannerText.textContent,
      "シェアした人の結果はランク" + j.rank.rank + "（ΔE " + j.dE.toFixed(1) + "）。同じ見本に挑戦してみよう！");
    assert.deepStrictEqual(r.replaced, ["/choshoku-dojo/index.html"]);
  },
  "ゲーム画面：配合なしのリンクは案内文だけ、不正なリンクは通常起動"() {
    let r = load(indexScript, api.buildShareHash("normal", T), IDX);
    assert.strictEqual(r.els.sharedBannerText.textContent, "同じ見本に挑戦してみよう！");
    r = load(indexScript, "#r=AAAAAAAAAAAAAAAAAA", IDX);
    assert.deepStrictEqual(r.replaced, []);
  },
  "投稿 URL は result.html で、見本と自分の配合が入る"() {
    const r = load(indexScript, api.buildShareHash("normal", T), IDX);
    r.api.state.drops = M;
    assert.strictEqual(r.api.siteBaseUrl(), "https://saxist07.github.io/choshoku-dojo/");
    const intent = new URL(r.api.shareIntentUrl(r.api.rankFor(3.2), 3.2));
    assert.strictEqual(intent.origin + intent.pathname, "https://x.com/intent/tweet");
    assert.strictEqual(intent.searchParams.get("url"), "https://saxist07.github.io/choshoku-dojo/result.html" + api.buildShareHash("normal", T, M));
    assert.match(intent.searchParams.get("text"), /ランクA「ほぼ完璧です」（ΔE 3\.2）.*#模型調色道場$/);
  },
  "結果ページ：配合から計算した結果・挑戦リンク・ネタバレ付きの配合を出す"() {
    const r = load(resultScript, hTM, "judge");
    const j = api.judge(api.targetFromRecipe(T), M);
    const html = r.els.resultCard.innerHTML;
    assert.ok(html.includes('<div class="rank">' + j.rank.rank + "</div>"));
    assert.ok(html.includes("色差 ΔE " + j.dE.toFixed(1)) && html.includes("難易度 むずかしい"));
    assert.ok(html.includes('<span class="score-num">' + api.scoreFromDE(j.dE) + "<small>%</small>"));
    assert.ok(html.includes('href="index.html' + hTM + '"'));
    assert.ok(html.includes('<details class="spoiler"><summary>配合を見る（ネタバレ注意）</summary>'));
  },
  "結果ページ：配合なし・不正・空のリンクはエラー表示"() {
    for (const h of [hT, "#r=<img src=x>", ""]) {
      const r = load(resultScript, h, "judge");
      assert.ok(r.els.resultCard.innerHTML.includes("結果を表示できませんでした"), h);
    }
  },
};

Object.assign(tests, {
  "旧版リンク: ルートの結果ページ・ゲーム画面は v1/ の同じページへ転送する"() {
    let r = load(resultScript, LEGACY_LINK, "judge");
    assert.deepStrictEqual(r.navigated, ["v1/result.html" + LEGACY_LINK]);
    assert.strictEqual(r.els.resultCard, undefined, "転送するときは描画しない");
    r = load(indexScript, LEGACY_LINK, IDX);
    assert.deepStrictEqual(r.navigated, ["v1/index.html" + LEGACY_LINK]);
    assert.strictEqual(r.els.sharedBanner, undefined);
  },
  "旧版リンク: v1 の結果ページは投稿当時と同じ結果（ランク A・ΔE 3.1・一致度 92%）を表示する"() {
    const r = load(V1.result, LEGACY_LINK, "judge", V1.common);
    const html = r.els.resultCard.innerHTML;
    assert.ok(html.includes('<div class="rank">A</div>'), html.slice(0, 200));
    assert.ok(html.includes("色差 ΔE 3.1") && html.includes('<span class="score-num">92<small>%</small>'));
    assert.ok(html.includes('href="index.html' + LEGACY_LINK + '"'), "v1 の中で挑戦できる");
    assert.ok(html.includes("旧バージョンの計算による配合です"));
  },
  "旧版リンク: v1 のゲーム画面は同じ見本・難易度で始まる"() {
    const r = load(V1.index, LEGACY_LINK, "state", V1.common);
    assert.deepStrictEqual(r.api.state.target.recipe, { C: 10, M: 0, Y: 5, W: 3, K: 1 });
    assert.strictEqual(r.api.state.difficulty, "hard");
    assert.strictEqual(r.els.sharedBanner.hidden, false);
  },
  "版 2 のリンクは v1 へ転送しない"() {
    const r = load(resultScript, hTM, "judge");
    assert.deepStrictEqual(r.navigated, []);
  },
});

Object.assign(tests, {
  "ヒント: 淡い色の見本でも、ヒント（最初の一手＋足す一手）に従えば再現の限界近くまで届く"() {
    for (const rgb of [[233, 190, 160], [170, 200, 230], [128, 128, 128]]) {
      const r = load(indexScript, "", IDX);
      const t = r.api.targetFromRgb(rgb);
      t.best = r.api.bestRecipeFor(t.lab);
      r.api.state.target = t;
      r.api.state.drops = { C: 0, M: 0, Y: 0, W: 0, K: 0 };
      r.api.buildGuide();
      const m = /data-apply="(\w):(\d+)"/.exec(r.els.guideBody.innerHTML);
      assert.strictEqual(m[1], "W", rgb + " は白をベースに始める");
      let drops = { C: 0, M: 0, Y: 0, W: 0, K: 0 };
      drops.W = +m[2];
      let cur = r.api.judge(t, drops).dE;
      for (let i = 0; i < 60; i++) {
        const mv = r.api.bestAddMoves(drops, cur);
        if (!mv.length) break;
        drops = Object.assign({}, drops); drops[mv[0].paint.id] += mv[0].delta; cur = mv[0].dE;
      }
      assert.ok(cur < t.best.dE + 1, `${rgb}: ヒントで ΔE ${cur.toFixed(1)}（限界 ${t.best.dE.toFixed(1)}）`);
    }
  },
  "白は 200 滴まで、ほかの色は 40 滴まで受け付ける"() {
    const r = api.parseShareHash(api.buildShareHash("easy", { C: 1, M: 0, Y: 0, W: 200, K: 0 }, { C: 0, M: 0, Y: 1, W: 200, K: 0 }));
    assert.strictEqual(r.target.W, 200);
    assert.strictEqual(r.mine.W, 200);
    assert.deepStrictEqual(api.PAINTS.map((p) => p.max), [40, 40, 40, 200, 40]);
  },
  "色の見本: URL の往復（難易度なし・RGB）"() {
    const h = api.buildShareHash("hard", { rgb: [233, 190, 160] }, M);
    assert.match(h, /^#r=[A-Za-z0-9_-]{18}$/);
    assert.deepStrictEqual(api.parseShareHash(h), { difficulty: null, target: null, rgb: [233, 190, 160], mine: M, gekimuzu: false, palette: "basic" });
    assert.deepStrictEqual(api.parseShareHash(api.buildShareHash(null, { rgb: [0, 255, 0] })).rgb, [0, 255, 0]);
  },
  "一番近い配合の探索: 配合から作った色はほぼ完全に、淡い色は白を多く使って近づける"() {
    const t = api.targetFromRecipe({ C: 9, M: 3, Y: 17, W: 15, K: 2 });
    assert.ok(api.bestRecipeFor(t.lab).dE < 0.5);
    const skin = api.bestRecipeFor(api.targetFromRgb([233, 190, 160]).lab);
    assert.ok(skin.dE < 5, "肌色の限界 ΔE " + skin.dE);
    assert.ok(skin.recipe.W > 40, "白を 40 滴より多く使う: " + JSON.stringify(skin.recipe));
    api.PAINTS.forEach((p) => assert.ok(skin.recipe[p.id] <= p.max));
    const vivid = api.bestRecipeFor(api.targetFromRgb([0, 255, 0]).lab);
    assert.ok(vivid.dE > 5, "蛍光の緑は 5 色では再現できない");
  },
  "カラーコードの読み取り: #RRGGBB / #RGB / # なし / 大文字小文字・前後の空白を受け付け、それ以外は null"() {
    const r = load(indexScript, "", "parseHexColor");
    assert.deepStrictEqual(r.api.parseHexColor("#E9BEA0"), [233, 190, 160]);
    assert.deepStrictEqual(r.api.parseHexColor(" e9bea0 "), [233, 190, 160]);
    assert.deepStrictEqual(r.api.parseHexColor("#abc"), [170, 187, 204]);
    ["", "#", "#12", "#1234", "#12345", "#1234567", "#GGGGGG", "rgb(1,2,3)", "E9 BE A0", null].forEach((t) =>
      assert.strictEqual(r.api.parseHexColor(t), null, "弾くべき: " + t));
  },
  "画像の色の取り出し: 周りの平均を取り、画像の端でははみ出しを除く"() {
    // 3×3 の不透明な画像。中央だけ赤、ほかは黒
    const data = new Uint8ClampedArray(3 * 3 * 4);
    for (let i = 0; i < 9; i++) data[i * 4 + 3] = 255;
    data.set([255, 0, 0, 255], (1 * 3 + 1) * 4);
    assert.deepStrictEqual(api.averageColor(data, 3, 3, 1, 1, 0), [255, 0, 0]);
    assert.deepStrictEqual(api.averageColor(data, 3, 3, 1, 1, 1), [28, 0, 0]);   // 9 ピクセルの平均
    assert.deepStrictEqual(api.averageColor(data, 3, 3, 0, 0, 1), [64, 0, 0]);   // 角は 4 ピクセルの平均
  },
  "画像の色の取り出し: 透過画像は不透明度で重み付けし、透明な所は平均に入れない・全部透明なら null"() {
    // 3×3。中央は不透明な赤、右上は半透明（α=128）の青、ほかは完全に透明（RGB は 0）
    const data = new Uint8ClampedArray(3 * 3 * 4);
    data.set([255, 0, 0, 255], (1 * 3 + 1) * 4);
    data.set([0, 0, 255, 128], (0 * 3 + 2) * 4);
    assert.deepStrictEqual(api.averageColor(data, 3, 3, 1, 1, 1), [170, 0, 85]);  // 赤 255:青 128 の重み
    assert.strictEqual(api.averageColor(data, 3, 3, 0, 2, 0), null);              // 透明な点
    assert.deepStrictEqual(api.averageColor(data, 3, 3, 0, 0, 1), [255, 0, 0]);   // 角：透明 3 つは無視
  },
  "一番近い配合の探索: 作れる色を見逃さない（#8A9897 = C3 M2 Y2 W127 で完全一致）"() {
    const b = api.bestRecipeFor(api.targetFromRgb([0x8a, 0x98, 0x97]).lab);
    assert.ok(b.dE < 0.1, "#8A9897 の探索結果 ΔE " + b.dE.toFixed(2));
    // ランダムに作った配合の色も、ほぼ見つけられる
    let seed = 7; const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const ri = (a, b) => a + Math.floor(rand() * (b - a + 1));
    for (let i = 0; i < 40; i++) {
      const r = { C: rand() < 0.6 ? ri(1, 20) : 0, M: rand() < 0.6 ? ri(1, 20) : 0, Y: rand() < 0.6 ? ri(1, 20) : 0, W: rand() < 0.7 ? ri(1, 200) : 0, K: rand() < 0.3 ? ri(1, 5) : 0 };
      if (Object.values(r).every((v) => v === 0)) continue;
      const found = api.bestRecipeFor(api.targetFromRecipe(r).lab);
      assert.ok(found.dE < 1, JSON.stringify(r) + " を見逃した: ΔE " + found.dE.toFixed(2));
    }
  },
  "ヒント: 色の見本で再現の限界に届いたら、それ以上足すよう勧めない"() {
    const r = load(indexScript, api.buildShareHash(null, { rgb: [255, 255, 255] }), IDX);
    r.api.state.drops = { C: 0, M: 0, Y: 0, W: 40, K: 0 };
    r.api.buildGuide();
    const html = r.els.guideBody.innerHTML;
    assert.ok(html.includes("再現の限界（目安）に届いています"), html.slice(0, 120));
    assert.ok(!html.includes("data-apply"), "足す一手のボタンを出さない");
  },
  "ゲーム画面: 色の見本のリンクで開くと、難易度なし・再現の限界つきで始まる"() {
    const rgb = [233, 190, 160];
    const r = load(indexScript, api.buildShareHash(null, { rgb }, M), IDX);
    assert.strictEqual(r.api.state.target.recipe, null);
    assert.deepStrictEqual(r.api.state.target.rgb, rgb);
    assert.ok(r.api.state.target.best && r.api.state.target.best.dE < 5);
    assert.deepStrictEqual(r.seg.map((s) => s["@aria-pressed"]), ["false", "false", "false", "false"]);
    assert.strictEqual(r.els.sharedBannerTitle.textContent, "シェアされた見本です");
    assert.match(r.els.sharedBannerText.textContent, /^シェアした人の結果はランク[SABCD]（ΔE [\d.]+）。同じ色に挑戦してみよう！この色は 5 色の配合で ΔE [\d.]+ くらいまで近づけられる見込みです（探索で見つけた目安）。$/);
  },
  "ゲーム画面: 色の見本の判定は配合の一例で答え合わせし、シェアは色の見本で送る"() {
    const r = load(indexScript, api.buildShareHash(null, { rgb: [233, 190, 160] }), IDX);
    r.api.state.drops = { C: 0, M: 1, Y: 3, W: 60, K: 0 };
    r.api.showResult();
    const html = r.els.resultPanel.innerHTML;
    assert.ok(html.includes("近づけるための配合の一例") && html.includes("配合の一例（#") && html.includes("この見本の再現の限界の目安は ΔE"));
    const intent = new URL(html.match(/href="([^"]+)"/)[1].replace(/&amp;/g, "&"));
    assert.match(intent.searchParams.get("text"), /色の見本でランク.*同じ色に挑戦してみて/);
    const shared = api.parseShareHash(new URL(intent.searchParams.get("url")).hash);
    assert.deepStrictEqual(shared.rgb, [233, 190, 160]);
    assert.deepStrictEqual(shared.mine, { C: 0, M: 1, Y: 3, W: 60, K: 0 });
  },
  "色の見本: 再現の限界まで近づけたら「再現の限界に到達！」と出す（ランクの文字は ΔE のまま）"() {
    // #FFF はホワイト単色（ΔE 2.4）が限界。ホワイトだけで判定するとランク A ＋ 限界に到達
    let r = load(indexScript, api.buildShareHash(null, { rgb: [255, 255, 255] }), IDX);
    r.api.state.drops = { C: 0, M: 0, Y: 0, W: 10, K: 0 };
    r.api.showResult();
    let html = r.els.resultPanel.innerHTML;
    assert.ok(html.includes('<div class="rank">A</div>') && html.includes("再現の限界に到達！") && html.includes("作れる限界の目安は ΔE 2.4"));
    // 限界から遠いときは普通の結果
    r.api.state.drops = { C: 0, M: 0, Y: 1, W: 10, K: 0 };
    r.api.showResult();
    assert.ok(!r.els.resultPanel.innerHTML.includes("再現の限界に到達"));
    // 配合の見本（限界 0）では出ない
    r = load(indexScript, api.buildShareHash("easy", T), IDX);
    r.api.state.drops = { C: 10, M: 0, Y: 5, W: 3, K: 2 };
    r.api.showResult();
    assert.ok(!r.els.resultPanel.innerHTML.includes("再現の限界に到達"));
    // 結果ページでも同じ
    r = load(resultScript, api.buildShareHash(null, { rgb: [255, 255, 255] }, { C: 0, M: 0, Y: 0, W: 10, K: 0 }), "judge");
    html = r.els.resultCard.innerHTML;
    assert.ok(html.includes('<div class="rank">A</div>') && html.includes("再現の限界に到達！") && html.includes("作れる限界の目安は ΔE 2.4"));
  },
  "結果ページ: 色の見本は「色の見本」「同じ色に挑戦する」と配合の一例を出す"() {
    const h = api.buildShareHash(null, { rgb: [233, 190, 160] }, { C: 0, M: 1, Y: 3, W: 60, K: 0 });
    const r = load(resultScript, h, "judge");
    const html = r.els.resultCard.innerHTML;
    assert.ok(html.includes("／ 色の見本</div>"));
    assert.ok(html.includes('href="index.html' + h + '">同じ色に挑戦する</a>'));
    assert.ok(html.includes("近づけるための配合の一例") && html.includes("見本の色は #E9BEA0 です"));
  },
  "げきむず: シェア URL にモードが入り、読み取ると戻る（通常の URL は従来と同じ符号）"() {
    const h = api.buildShareHash("hard", T, M, true);
    assert.notStrictEqual(h, hTM);
    assert.deepStrictEqual(api.parseShareHash(h), { difficulty: "hard", target: T, rgb: null, mine: M, gekimuzu: true, palette: "basic" });
    assert.strictEqual(api.parseShareHash(api.buildShareHash(null, { rgb: [1, 2, 3] }, M, true)).gekimuzu, true);
    assert.strictEqual(api.buildShareHash("hard", T, M, false), hTM);
    // 知らないフラグ・範囲外の種類は弾く
    assert.strictEqual(api.parseShareHash(encodeBytes([2, 0x21, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0])), null);
    assert.strictEqual(api.parseShareHash(encodeBytes([2, 0x14, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0])), null);
  },
  "げきむず: ?mode=gekimuzu で開くと、減らせず・判定は 1 回だけ・ヒントなし"() {
    const r = load(indexScript, "", IDX, V2.common, "?mode=gekimuzu");
    assert.strictEqual(r.api.state.gekimuzu, true);
    // 難易度の並びではげきむずだけが選ばれ、見本はむずかしいと同じ作り方
    assert.deepStrictEqual(r.seg.map((s) => s["@aria-pressed"]), ["false", "false", "false", "true"]);
    assert.strictEqual(r.api.state.difficulty, "hard");
    assert.ok(r.api.canChange(1) && !r.api.canChange(-1) && !r.api.canChange(-10));
    r.api.state.drops = { C: 3, M: 0, Y: 0, W: 0, K: 0 };
    r.api.showResult();
    assert.strictEqual(r.api.state.finished, true);
    assert.ok(!r.api.canChange(1), "判定後は足せない");
    assert.strictEqual(r.els.finishBtn.disabled, true);
    assert.ok(!r.els.guideBody || r.els.guideBody.innerHTML === "", "ヒントを作らない");
    assert.ok(r.els.resultPanel.innerHTML.includes("げきむず ／ 色差"));
    // 通常モードでは減らせる
    const n = load(indexScript, "", IDX);
    assert.strictEqual(n.api.state.gekimuzu, false);
    assert.ok(n.api.canChange(-1));
  },
  "げきむず: シェア文にげきむずと書き、リンクはげきむずの結果になる"() {
    const r = load(indexScript, "", IDX, V2.common, "?mode=gekimuzu");
    r.api.state.drops = { C: 3, M: 0, Y: 2, W: 0, K: 0 };
    r.api.showResult();
    const intent = new URL(r.els.resultPanel.innerHTML.match(/href="([^"]+)"/)[1].replace(/&amp;/g, "&"));
    assert.match(intent.searchParams.get("text"), /^模型調色道場【げきむず】でランク.*入れた塗料は戻せない一発勝負。同じ見本に挑戦してみて #模型調色道場$/);
    assert.strictEqual(api.parseShareHash(new URL(intent.searchParams.get("url")).hash).gekimuzu, true);
  },
  "げきむず: シェアされたげきむずのリンクで開くと、げきむずで始まり URL にも残る"() {
    const r = load(indexScript, api.buildShareHash("hard", T, M, true), IDX);
    assert.strictEqual(r.api.state.gekimuzu, true);
    assert.strictEqual(r.api.state.difficulty, "hard");
    assert.strictEqual(r.replaced[r.replaced.length - 1], "/choshoku-dojo/index.html?mode=gekimuzu");
    assert.match(r.els.sharedBannerText.textContent, /^シェアした人の結果はげきむずでランク/);
    // 通常のリンクなら、げきむずの URL で開いていても通常モードにする
    const n = load(indexScript, hTM, IDX, V2.common, "?mode=gekimuzu");
    assert.strictEqual(n.api.state.gekimuzu, false);
    assert.strictEqual(n.replaced[n.replaced.length - 1], "/choshoku-dojo/index.html");
  },
  "結果ページ: げきむずの結果はそう表示し、挑戦リンクもげきむずで開く"() {
    const h = api.buildShareHash("hard", T, M, true);
    const html = load(resultScript, h, "judge").els.resultCard.innerHTML;
    assert.ok(html.includes("／ げきむず（塗料を戻せない一発勝負）</div>") && !html.includes("難易度"));
    assert.ok(html.includes('href="index.html' + h + '">げきむずで同じ見本に挑戦する</a>'));
  },
  "実践 11 色: シェア URL は 11 色分の配合を持ち、読み取ると戻る（基本 5 色の URL は従来どおり）"() {
    const PT = { C: 0, M: 0, Y: 0, OY: 3, O: 0, R: 0, G: 12, B: 0, V: 0, BR: 2, W: 8 };
    const PM = { C: 1, M: 0, Y: 0, OY: 2, O: 0, R: 1, G: 14, B: 0, V: 0, BR: 3, W: 9 };
    const h = api.buildShareHash("normal", PT, PM, false, "pro");
    assert.match(h, /^#r=[A-Za-z0-9_-]{34}$/);
    assert.deepStrictEqual(api.parseShareHash(h), { difficulty: "normal", target: PT, rgb: null, mine: PM, gekimuzu: false, palette: "pro" });
    const hc = api.buildShareHash(null, { rgb: [10, 20, 30] }, PM, true, "pro");
    assert.deepStrictEqual(api.parseShareHash(hc), { difficulty: null, target: null, rgb: [10, 20, 30], mine: PM, gekimuzu: true, palette: "pro" });
    assert.strictEqual(api.buildShareHash("hard", T, M, false, "basic"), hTM);
    // パレットと長さの食い違い・範囲外は弾く
    assert.strictEqual(api.parseShareHash(encodeBytes([2, 0x21, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0])), null);
    assert.strictEqual(api.parseShareHash(encodeLong([2, 1].concat(Array(22).fill(1)))), null, "フラグなしで 25 バイト");
    assert.strictEqual(api.parseShareHash(encodeLong([2, 0x21, 0, 0, 0, 41].concat(Array(18).fill(0)))), null, "中間色が 40 滴超");
    assert.strictEqual(api.parseShareHash(encodeLong([2, 0x23, 1, 2, 3, 0, 0, 0, 0, 0, 0, 1].concat(Array(12).fill(0)))), null, "色の見本の空き領域が 0 でない");
  },
  "実践 11 色: ?palette=pro で開くと 11 色で見本を作り、ヒントに従えば近づける"() {
    const r = load(indexScript, "", IDX + ", genTarget, PALETTE", V2.common, "?palette=pro");
    assert.strictEqual(r.api.PALETTE, "pro");
    assert.deepStrictEqual(r.api.PAINTS.map((p) => p.id), ["C", "M", "Y", "OY", "O", "R", "G", "B", "V", "BR", "W"]);
    assert.ok(Object.keys(r.api.state.target.recipe).length === 11);
    // 黒は使わない（暗さ・濁りはブラウンなどで作る）
    for (let i = 0; i < 30; i++) assert.ok(!("K" in r.api.genTarget().recipe));
    assert.ok(!("K" in r.api.bestRecipeFor(r.api.targetFromRgb([40, 40, 40]).lab).recipe));
    // 中間色とブラウンで作った見本に、ヒント（最初の一手＋足す一手）だけで近づける
    const t = r.api.targetFromRecipe({ G: 10, BR: 2, W: 8 });
    r.api.state.target = t;
    r.api.state.drops = {};
    r.api.buildGuide();
    const m = /data-apply="(\w+):(\d+)"/.exec(r.els.guideBody.innerHTML);
    let drops = { [m[1]]: +m[2] }, cur = r.api.judge(t, drops).dE;
    for (let i = 0; i < 60; i++) {
      const mv = r.api.bestAddMoves(drops, cur);
      if (!mv.length) break;
      drops = Object.assign({}, drops); drops[mv[0].paint.id] = (drops[mv[0].paint.id] || 0) + mv[0].delta; cur = mv[0].dE;
    }
    assert.ok(cur <= 4, "ヒントで ΔE " + cur.toFixed(1) + " " + JSON.stringify(drops));
  },
  "結果画像: モード・難易度・パレットの札と、ランク・ΔE・2 色を描く（配合は描かない）"() {
    let r = load(indexScript, "", IDX);
    r.api.state.difficulty = "hard";
    let info = r.api.resultImageInfo(r.api.rankFor(3.2), 3.2, [1, 2, 3]);
    assert.deepStrictEqual(info.tags, ["難易度 むずかしい", "基本 5 色"]);
    assert.strictEqual(info.rank, "A");
    assert.strictEqual(info.sub, "色差 ΔE 3.2 ／ 一致度 92%");
    assert.deepStrictEqual(info.mineRgb, [1, 2, 3]);
    assert.deepStrictEqual(info.targetRgb, r.api.state.target.rgb);
    assert.ok(!JSON.stringify(info).includes("recipe"), "配合は入れない");
    r = load(indexScript, "", IDX, V2.common, "?mode=gekimuzu&palette=pro");
    assert.deepStrictEqual(r.api.resultImageInfo(r.api.rankFor(1), 1, [0, 0, 0]).tags, ["げきむず", "実践 11 色"]);
    r = load(indexScript, api.buildShareHash(null, { rgb: [233, 190, 160] }), IDX);
    assert.deepStrictEqual(r.api.resultImageInfo(r.api.rankFor(1), 1, [0, 0, 0]).tags, ["色の見本", "基本 5 色"]);
  },
  "結果画像: 判定画面に「X で結果をシェア」（投稿画面へのリンクのまま）と、画像ができてから出す保存ボタンがある"() {
    const r = load(indexScript, "", IDX);
    r.api.state.drops = { C: 3, Y: 2 };
    r.api.showResult();
    const html = r.els.resultPanel.innerHTML;
    assert.match(html, /<a class="btn share-btn" id="shareBtn" href="https:\/\/x\.com\/intent\/tweet\?/);
    assert.match(html, /<a class="btn" id="saveImageBtn" download="choshoku-dojo-result\.png" hidden>/);
    assert.match(html, /<a class="btn" id="saveRecordBtn" download="choshoku-dojo-record\.png" hidden>配合つきで保存<\/a>/);
  },
  "配合つき画像: 自分の配合と見本の配合（色の見本なら配合の一例）を、使った色だけ滴数と割合で載せる"() {
    let r = load(indexScript, "", IDX);
    const T2 = { C: 6, M: 2, Y: 11, W: 5, K: 1 };
    r.api.state.target = r.api.targetFromRecipe(T2);
    r.api.state.drops = { C: 7, M: 0, Y: 12, W: 4, K: 1 };
    let info = r.api.recordImageInfo(r.api.rankFor(1), 1, [1, 2, 3]);
    assert.strictEqual(info.refLabel, "見本の配合");
    assert.deepStrictEqual(info.rows.map((x) => [x.name, x.mine, x.ref]), [["シアン", 7, 6], ["マゼンタ", 0, 2], ["イエロー", 12, 11], ["ホワイト", 4, 5], ["ブラック", 1, 1]]);
    assert.match(info.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.strictEqual(info.mineHex, "#010203");
    assert.strictEqual(info.fileName, "choshoku-dojo-" + info.date + "-" + info.targetHex.slice(1) + ".png");
    r = load(indexScript, api.buildShareHash(null, { rgb: [233, 190, 160] }), IDX);
    r.api.state.drops = { W: 60, Y: 1 };
    info = r.api.recordImageInfo(r.api.rankFor(5), 5, [0, 0, 0]);
    assert.match(info.refLabel, /^配合の一例（ΔE [\d.]+）$/);
    assert.strictEqual(info.targetHex, "#E9BEA0");
    assert.ok(info.rows.length >= 2 && info.rows.every((x) => x.mine > 0 || x.ref > 0), "使っていない色は載せない");
    assert.strictEqual(r.api.sharePercentText(0.003), "1%未満");
    assert.strictEqual(r.api.sharePercentText(0), "0%");
    assert.strictEqual(r.api.sharePercentText(0.456), "46%");
  },
  "見本の生成: 色相が偏らず（赤と緑ばかりにならない）、どれもヒントに従えば ΔE 4 以下まで届く"() {
    for (const [search, diff] of [["", "normal"], ["", "hard"], ["?palette=pro", "normal"]]) {
      const r = load(indexScript, "", IDX + ", genTarget, hueBand, hintReaches", V2.common, search);
      r.api.state.difficulty = diff;
      const N = 400, count = Array(8).fill(0);
      for (let i = 0; i < N; i++) {
        const t = r.api.genTarget();
        count[r.api.hueBand(t.lab)]++;
        if (i < 60) assert.ok(r.api.hintReaches(t), `${search} ${diff}: ヒントで届かない見本 ${JSON.stringify(t.recipe)}`);
      }
      // 8 つの色相の帯（赤紫・赤・橙・黄・緑・水色・青・紫）がどれも 6% 以上（均等なら 12.5%）
      count.forEach((c, i) => assert.ok(c / N >= 0.06, `${search} ${diff}: 帯 ${i} が ${(c / N * 100).toFixed(0)}%`));
    }
  },
  "パレットを切り替えても見本の色は変わらない（作れる配合ならそのまま、作れなければ色の見本に）"() {
    const r = load(indexScript, "", IDX + ", PALETTE");
    const click = (name) => { const b = r.paletteBtns.find((e) => e["@data-palette"] === name); b.onclick.call(b); };
    // 黒なしの配合の見本: 実践 11 色でもそのまま（難易度つきの配合の見本のまま）
    let t = r.api.targetFromRecipe({ C: 6, M: 0, Y: 10, W: 5, K: 0 });
    r.api.state.target = t;
    click("pro");
    assert.strictEqual(r.api.state.target, t);
    assert.deepStrictEqual(r.api.state.target.rgb, t.rgb);
    // 中間色入りの見本を基本 5 色に: 同じ色の色の見本になる
    t = r.api.targetFromRecipe({ OY: 8, BR: 2, W: 6 });
    r.api.state.target = t;
    r.api.state.drops = { OY: 3 };
    click("basic");
    assert.strictEqual(r.api.state.target.recipe, null);
    assert.deepStrictEqual(r.api.state.target.rgb, t.rgb);
    assert.ok(r.api.state.target.best && !("OY" in r.api.state.target.best.recipe), "基本 5 色で限界を出し直す");
    assert.strictEqual(Object.values(r.api.state.drops).reduce((a, b) => a + b, 0), 0, "配合は空に戻す");
    assert.strictEqual(r.els.sharedBanner.hidden, true, "案内は出さない");
    // 黒入りの見本を実践 11 色に: 同じ色の色の見本になり、黒を使わずに限界を出す
    t = r.api.targetFromRecipe({ C: 8, Y: 6, W: 4, K: 2 });
    r.api.state.target = t;
    click("pro");
    assert.strictEqual(r.api.state.target.recipe, null);
    assert.deepStrictEqual(r.api.state.target.rgb, t.rgb);
    assert.ok(!("K" in r.api.state.target.best.recipe));
  },
  "実践 11 色: 作れる色の限界は基本 5 色より悪くならない（中間色で届く色が増える）"() {
    const r = load(indexScript, "", IDX + ", setPalette");
    for (const rgb of [[233, 190, 160], [200, 90, 30], [120, 60, 140], [40, 160, 70]]) {
      const lab = r.api.targetFromRgb(rgb).lab;
      r.api.setPalette("basic"); const b = r.api.bestRecipeFor(lab).dE;
      r.api.setPalette("pro"); const p = r.api.bestRecipeFor(lab).dE;
      assert.ok(p <= b + 0.3, `${rgb}: 基本 ${b.toFixed(2)} / 実践 ${p.toFixed(2)}`);
    }
  },
  "実践 11 色: 専用の結果ページは result.html と本文が同じで、リンクカードだけ違う"() {
    const body = (f) => read(f).split("<body>")[1];
    assert.strictEqual(body("result-pro.html"), body("result.html"));
    assert.ok(read("result-pro.html").includes('og:image" content="https://saxist07.github.io/choshoku-dojo/ogp-pro.png?v=2"'));
    assert.ok(fs.existsSync(path.join(root, "ogp-pro.png")));
  },
  "実践 11 色: シェア文・結果ページ・挑戦リンクに実践 11 色が入る"() {
    const r = load(indexScript, "", IDX, V2.common, "?mode=gekimuzu&palette=pro");
    r.api.state.drops = { G: 3, BR: 1 };
    r.api.showResult();
    const intent = new URL(r.els.resultPanel.innerHTML.match(/href="([^"]+)"/)[1].replace(/&amp;/g, "&"));
    assert.match(intent.searchParams.get("text"), /^模型調色道場【げきむず・実践11色】でランク/);
    const shareUrl = new URL(intent.searchParams.get("url"));
    assert.strictEqual(shareUrl.pathname, "/choshoku-dojo/result-pro.html", "専用のリンクカードのページへ");
    const hash = shareUrl.hash;
    const shared = api.parseShareHash(hash);
    assert.ok(shared.gekimuzu && shared.palette === "pro");
    const html = load(resultScript, hash, "judge").els.resultCard.innerHTML;
    assert.ok(html.includes("／ 実践 11 色</div>"));
    assert.ok(html.includes('href="index.html' + hash + '">げきむずで同じ見本に挑戦する</a>'));
    // 実践 11 色のリンクで開くと、そのパレットで始まり URL にも残る
    const g = load(indexScript, hash, IDX + ", PALETTE");
    assert.strictEqual(g.api.PALETTE, "pro");
    assert.strictEqual(g.replaced[g.replaced.length - 1], "/choshoku-dojo/index.html?mode=gekimuzu&palette=pro");
  },
});

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try {
    fn();
    console.log("ok   " + name);
  } catch (e) {
    failed++;
    console.log("FAIL " + name + "\n     " + e.message);
  }
}
console.log(failed ? `\n${failed} 件失敗` : "\nすべて成功");
process.exit(failed ? 1 : 0);
