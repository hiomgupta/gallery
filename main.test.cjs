const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "main.js"), "utf8")
  .replace(/^import .*;\r?$/gm, "")
  .replace(/initGallery\(\);\s*$/, "");

function setup(image) {
  const listeners = {};
  const elements = new Map();
  const timers = [];
  const warnings = [];
  const element = () => ({
    style: {},
    classList: { contains: () => false },
    addEventListener() {},
    appendChild() {}
  });
  const button = {
    ...element(),
    querySelector: () => image
  };
  image.addEventListener = (name, callback) => { listeners[name] = callback; };
  const context = vm.createContext({
    document: {
      querySelector(selector) {
        if (!elements.has(selector)) elements.set(selector, element());
        return elements.get(selector);
      },
      createElement: () => button
    },
    window: {
      addEventListener() {},
      setTimeout: (...args) => timers.push(args)
    },
    console: { warn: (...args) => warnings.push(args), error: console.error },
    gsap: { to() {}, fromTo() {}, set() {} },
    fetch: async () => ({ ok: true, json: async () => [{ image: "test.webp" }] })
  });
  vm.runInContext(source, context);
  return {
    run: code => vm.runInContext(code, context),
    listeners, elements, timers, warnings, button
  };
}

test("loading waits for image decoding, not just download completion", async () => {
  let finishDecode;
  const image = {
    complete: false,
    naturalWidth: 100,
    decode: () => new Promise(resolve => { finishDecode = resolve; })
  };
  const app = setup(image);
  app.run('expectedImages = 1; sceneReady = true; createCard({image: "test.webp"}, 0, 0)');
  const pending = app.listeners.load();
  app.run("revealGallery()");
  assert.equal(app.run("galleryRevealed"), false);
  finishDecode();
  await pending;
  assert.equal(app.run("galleryRevealed"), true);
  assert.equal(app.elements.get("#loading").textContent, "Loading... 100%");
});

test("cached images are decoded and failures settle once without blocking the gallery", async () => {
  const app = setup({
    complete: true,
    naturalWidth: 100,
    decode: async () => { throw new Error("Invalid image data"); }
  });
  app.run('expectedImages = 1; sceneReady = true; createCard({image: "broken.webp"}, 0, 0)');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.run("galleryRevealed"), true);
  assert.equal(app.run("settledImages"), 1);
  assert.equal(app.button.hidden, true);
  assert.equal(app.warnings.length, 1);
  assert.match(app.elements.get("#loading").textContent, /1 unavailable/);
});

test("network errors and duplicate events count only once", async () => {
  const app = setup({ complete: false, naturalWidth: 0 });
  app.run('expectedImages = 2; sceneReady = true; createCard({image: "missing.webp"}, 0, 0)');
  await app.listeners.error();
  await app.listeners.load();
  assert.equal(app.run("settledImages"), 1);
  assert.equal(app.run("galleryRevealed"), false);
  assert.match(app.elements.get("#loading").textContent, /50%/);
});

test("initialization reveals after seven seconds even while images are pending", async () => {
  const app = setup({});
  app.run(`
    buildCards = () => { expectedImages = 1; };
    setupDrag = () => {};
    setupFullscreen = () => {};
    setupThree = () => {};
  `);
  await app.run("initGallery()");
  assert.equal(app.run("galleryRevealed"), false);
  assert.equal(app.timers.length, 1);
  assert.equal(app.timers[0][1], 7000);
  app.timers[0][0]();
  assert.equal(app.run("galleryRevealed"), true);
  assert.equal(app.run("settledImages"), 0);
});

test("sphere includes every project once, including collections larger than 154", () => {
  for (const count of [1, 154, 155, 367, 1000]) {
    const app = setup({});
    app.run(`
      projects = Array.from({length: ${count}}, (_, index) => ({image: String(index)}));
      createCard = project => cards.push(project);
      buildCards();
    `);
    assert.equal(app.run("cards.length"), count);
    assert.equal(app.run("new Set(cards.map(card => card.image)).size"), count);
    assert.equal(app.run("expectedImages"), count);
  }
});

test("filename grouping recognizes date sets, camera sets, and folders without losing photos", async () => {
  const code = fs.readFileSync(path.join(__dirname, "grid.js"), "utf8");
  const { guessSet, groupProjects } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
  assert.equal(guessSet("images/20260317_213847.jpg"), "2026-03-17");
  assert.equal(guessSet("images/IMG_20260317_213847.webp"), "2026-03-17");
  assert.equal(guessSet("images/WhatsApp Image 2026-03-17 at 12.30.jpg"), "2026-03-17");
  assert.equal(guessSet("images/DSC00380.webp"), "DSC collection");
  assert.equal(guessSet("images/1-DSC08002.jpg"), "DSC collection");
  assert.equal(guessSet("images/18-20260329_070833.jpg"), "2026-03-29");
  assert.equal(guessSet("images/banaras-12.webp"), "banaras");
  assert.equal(guessSet("images/Trip/Day 1/photo.jpg"), "Trip / Day 1");
  assert.equal(guessSet("images/terrace.webp"), "Other photos");
  const projects = JSON.parse(fs.readFileSync(path.join(__dirname, "projects.json"), "utf8"));
  const grouped = [...groupProjects(projects).values()].flat();
  assert.equal(grouped.length, projects.length);
  assert.equal(new Set(grouped).size, projects.length);
});
