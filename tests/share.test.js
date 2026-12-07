// 結果シェアの URL（生成・読み取り・改変検知）と、共有リンクで開いたときの両ページの振る舞いを確認する。
// 実行: node tests/share.test.js （依存なし。Node 18 以上）
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const root = path.join(__dirname, "..");
const common = fs.readFileSync(path.join(root, "common.js"), "utf8");
// ページ固有のインラインスクリプト（src なしの <script>）を取り出す
function inlineScript(file) {
  const m = /<script>([\s\S]*?)<\/script>/.exec(fs.readFileSync(path.join(root, file), "utf8"));
  assert.ok(m, file + " にインラインスクリプトがない");
  return m[1];
}
const indexScript = inlineScript("index.html");
const resultScript = inlineScript("result.html");

// ---- 最小限の DOM の代わり ----
function el() {
  const t = {
    style: {}, hidden: false, innerHTML: "", textContent: "", value: 0, offsetHeight: 100,
    classList: { add() {}, remove() {}, toggle() { return false; }, contains() { return false; } },
    addEventListener() {}, querySelectorAll() { return []; }, querySelector() { return el(); },
    setAttribute(k, v) { t["@" + k] = v; }, getAttribute(k) { return t["@" + k] ?? null; },
    scrollIntoView() {}, closest() { return el(); },
    getBoundingClientRect() { return { top: 0, bottom: 0, height: 0 }; },
  };
  return t;
}
// common.js とページのスクリプトは同じグローバルを共有するので、連結して実行する
function load(pageScript, hash, exportNames) {
  const els = {}, replaced = [];
  const seg = ["easy", "normal", "hard"].map((d) => { const e = el(); e["@data-diff"] = d; return e; });
  const document = {
    getElementById: (id) => els[id] || (els[id] = el()),
    querySelector: () => el(),
    querySelectorAll: (s) => (s === ".seg button" ? seg : []),
    fonts: null,
  };
  const location = { hash, protocol: "https:", origin: "https://saxist07.github.io", pathname: "/choshoku-dojo/index.html", search: "" };
  const history = { replaceState: (a, b, u) => { replaced.push(u); location.hash = ""; } };
  const window = { addEventListener() {}, scrollTo() {} };
  const src = common + "\n" + pageScript + "\nreturn {" + exportNames + "};";
  const api = new Function("document", "window", "location", "history", "getComputedStyle", src)(
    document, window, location, history, () => ({ rowGap: "14px", top: "8px" }));
  return { api, els, seg, replaced };
}
const IDX = "state, parseShareHash, buildShareHash, shareIntentUrl, rankFor, judge, siteBaseUrl, scoreFromDE, SHARE_KEY, shareChecksum";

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

const tests = {
  "生成した URL を読み取ると元に戻る（配合あり／なし）"() {
    assert.match(hTM, /^#r=[A-Za-z0-9_-]{18}$/);
    assert.deepStrictEqual(api.parseShareHash(hTM), { difficulty: "hard", target: T, mine: M });
    assert.deepStrictEqual(api.parseShareHash(hT), { difficulty: "hard", target: T, mine: null });
    assert.notStrictEqual(hT, hTM);
    assert.notStrictEqual(api.buildShareHash("easy", T, M), hTM, "難易度が違えば別の符号");
  },
  "上限の 40 滴は受け付ける"() {
    const r = api.parseShareHash(api.buildShareHash("easy", { C: 40, M: 0, Y: 0, W: 0, K: 0 }, { C: 0, M: 0, Y: 0, W: 0, K: 40 }));
    assert.strictEqual(r.target.C, 40);
    assert.strictEqual(r.mine.K, 40);
  },
  "テスト用の符号化が本体と一致する"() {
    assert.strictEqual(encodeBytes([1, 2, 10, 0, 5, 3, 1, 12, 0, 6, 3, 0]), hTM);
  },
  "不正な URL はすべて null"() {
    const bad = [
      "", "#", "#r=", "#r=abc", "#r=" + "!".repeat(18), "#r=" + "A".repeat(19), "r=" + hTM.slice(3),
      "#v=1&d=easy&t=1.0.0.0.0", hTM + "A",
      encodeBytes([2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]),             // 版が違う
      encodeBytes([1, 3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]),             // 難易度が範囲外
      encodeBytes([1, 1, 41, 0, 0, 0, 0, 0, 0, 0, 0, 0]),            // 見本が 40 滴超
      encodeBytes([1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 99]),            // 配合が 40 滴超
      encodeBytes([1, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]),             // 見本が全部 0
      encodeBytes([1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], false),   // チェックサム不一致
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
    assert.deepStrictEqual(r.seg.map((s) => s["@aria-pressed"]), ["true", "false", "false"]);
    assert.strictEqual(r.els.sharedBanner.hidden, false);
    const j = r.api.judge(target, mine);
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
    assert.strictEqual(intent.origin + intent.pathname, "https://twitter.com/intent/tweet");
    assert.strictEqual(intent.searchParams.get("url"), "https://saxist07.github.io/choshoku-dojo/result.html" + api.buildShareHash("normal", T, M));
    assert.match(intent.searchParams.get("text"), /ランクA「ほぼ完璧です」（ΔE 3\.2）.*#模型調色道場$/);
  },
  "結果ページ：配合から計算した結果・挑戦リンク・ネタバレ付きの配合を出す"() {
    const r = load(resultScript, hTM, "judge");
    const j = api.judge(T, M);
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
