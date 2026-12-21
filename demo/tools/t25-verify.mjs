// T25 v1.4.1 文档更正版验证：手册 1.4.1 源/HTML/PDF 无候选状态残留、归档与版本/发布文档一致、T25 验收清单完备；不启 Electron。
// 用法：node demo/tools/t25-verify.mjs；输出 demo/tools/out/（或 T25_OUT）；PDF 文本抽取调用 demo/tools/check-manual-status.py（需 Python+pypdf）。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = process.env.T25_OUT || path.join(ROOT, "demo/tools/out");
fs.mkdirSync(OUT, { recursive: true });
const LOGFILE = path.join(OUT, "t25-progress.log");
fs.writeFileSync(LOGFILE, "");
const log = (m) => { try { fs.appendFileSync(LOGFILE, new Date().toISOString().slice(11, 23) + " " + m + "\n"); } catch {} };
const checks = []; const problems = []; const shots = []; const steps = {};
const check = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail: detail === undefined ? null : detail }); log((pass ? "PASS " : "FAIL ") + name + (pass ? "" : " :: " + JSON.stringify(detail).slice(0, 1200))); };
const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

// 1) 找可用的 Python（需 pypdf）；可用 PT_PYTHON 指定。
function findPython() {
  const cands = [];
  if (process.env.PT_PYTHON) cands.push(process.env.PT_PYTHON);
  cands.push("C:/Users/zhang/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/python.exe");
  cands.push("python", "python3", "py");
  for (const exe of cands) {
    const args = exe === "py" ? ["-3", "-c", "import pypdf; print(pypdf.__version__)"] : ["-c", "import pypdf; print(pypdf.__version__)"];
    try {
      const r = spawnSync(exe, args, { encoding: "utf8", timeout: 20000, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
      if (r.status === 0 && /\d+\.\d+/.test((r.stdout || "").trim())) return { exe, argsPrefix: exe === "py" ? ["-3"] : [], version: (r.stdout || "").trim() };
    } catch {}
  }
  return null;
}

const py = findPython();
steps.python = py;
if (!py) {
  problems.push("python-pypdf-unavailable");
  check("t25-python-pypdf-available", false, { tried: ["PT_PYTHON", "bundled python", "python", "python3", "py"] });
} else {
  const r = spawnSync(py.exe, [...py.argsPrefix, path.join(ROOT, "demo/tools/check-manual-status.py"), "--json", "--root", ROOT], { cwd: ROOT, encoding: "utf8", timeout: 120000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
  let parsed = null; const outLines = (r.stdout || "").trim().split(/\r?\n/).filter(Boolean);
  try { parsed = JSON.parse(outLines[outLines.length - 1]); } catch (e) { log("manual-status parse failed: " + String(e)); }
  steps.manualStatus = parsed ? { ok: parsed.ok, failed: parsed.failed, root: parsed.root, data: parsed.data } : { exit: r.status, stderr: (r.stderr || "").slice(0, 500) };
  if (!parsed) {
    problems.push("manual-status-output-unparseable");
    check("t25-manual-status-script-produced-json", false, { exit: r.status, stderr: (r.stderr || "").slice(0, 500), stdoutTail: (r.stdout || "").slice(-500) });
  } else {
    for (const c of parsed.checks) check(c.name, c.pass, c.detail);
    check("t25-manual-status-script-probe", true, { checks: parsed.checks.length, failed: parsed.failed, python: py.version });
  }
}

// 2) 版本号与“自 1.4.0 起无产品源码/运行时改动”的边界（本轮为文档更正 + 验收工具）。
const pkg = JSON.parse(read("package.json"));
check("t25-package-version-141", pkg.version === "1.4.1", { version: pkg.version });
const diffBase = "07d0640";
// 1.4.1 的“自 1.4.0 起无产品源码/门禁脚本改动”是发布当时的历史事实；固定比对到不可变的 v1.4.1 tag。
// P4-1e（2026-12-20 用户 m08963 批准）修正 scripts/run-e2e-full.mjs 头注释计数（仅注释），
// 属于 1.4.1 之后的文档澄清，不应让本历史边界检查误报；产品行为改动仍应由后续单测/E2E 把关。
const diffEnd = "v1.4.1^{commit}";
let diffFiles = []; let diffOk = false; let diffErr = null;
try {
  const r = spawnSync("git", ["diff", "--name-only", diffBase, diffEnd, "--", "src-react", "main", "shared", "tests", "scripts", "runtime", "pack-1-2-Player.ps1", ".github"], { cwd: ROOT, encoding: "utf8", timeout: 30000 });
  diffOk = r.status === 0;
  diffFiles = (r.stdout || "").split(/\r?\n/).filter(Boolean);
  if (r.status !== 0) diffErr = (r.stderr || "").slice(0, 300);
} catch (e) { diffErr = String(e); }
steps.productDiff = { base: diffBase, to: diffEnd, ok: diffOk, files: diffFiles, error: diffErr };
check("t25-no-product-runtime-or-gate-script-changes-since-140", diffOk && diffFiles.length === 0, { base: diffBase, to: diffEnd, files: diffFiles, error: diffErr });
let tagCommit = null; let tagErr = null;
try { const r = spawnSync("git", ["rev-parse", "v1.4.0^{commit}"], { cwd: ROOT, encoding: "utf8", timeout: 15000 }); if (r.status === 0) tagCommit = (r.stdout || "").trim(); else tagErr = (r.stderr || "").slice(0, 200); } catch (e) { tagErr = String(e); }
steps.tag140 = { tagCommit, error: tagErr };
check("t25-tag-v140-commit-unchanged", tagCommit === "5fd83a8b01537393e7288b7245c85e21f3c48fda", { tagCommit, error: tagErr });

// 3) 发布/版本/交接/知识库文档同批提到 1.4.1（不强制“已发布”，候选与正式发布两种状态都成立）。
const docFiles = [
  "README.md", "CHANGELOG.md", "docs/状态快照.md", "docs/版本管理.md", "docs/更新交接-2026-12-18.md", "docs/产品改造台账.md",
  "docs/知识库/README.md", "docs/更新公告/1.4.1-release-notes.md", "docs/开源发布清单.md", "docs/推送前检查.md", "release/README.md",
  "docs/计划评审-2026-12-19-验收自动化与证据流程.md",
];
const missingDocs = docFiles.filter((f) => !exists(f) || !read(f).includes("1.4.1"));
steps.docsMention141 = { files: docFiles.length, missing: missingDocs };
check("t25-release-docs-mention-141", missingDocs.length === 0, { missing: missingDocs });
const ledger = read("docs/产品改造台账.md");
const notes = read("docs/更新公告/1.4.1-release-notes.md");
check("t25-ledger-and-notes-reference-def005", /DEF-005/.test(ledger) && /DEF-005/.test(notes) && /候选|未发布/.test(notes), { ledgerHasDef005: /DEF-005/.test(ledger), notesHasDef005: /DEF-005/.test(notes), notesHasCandidate: /候选|未发布/.test(notes) });

// 4) 验收自动化 manifest 的 T25 target 完备且 expected.build 与 1.4.1 冻结常量一致（历史事实防漂移，不读取当前 dist）。
// S3 起渲染源码变化会改变 Vite 产物哈希；manifest 是 1.4.1 历史验收目标，按 ADR-0011 B1 改为冻结常量校验。
const T25_FROZEN_BUILD = Object.freeze({
  entry: "index-ClhHrtkQ.js",
  sha256: "76fe8535977794644681d9df4de750f98ededaa53163047c9f65bfbd21a8fabb",
  css: "index-CDSPAsY6.css",
  cssSha256: "2b9a0cd6174446f3ff209cc99ba0ca3d9d892dbb416b9c0ef938c73bca51ed64",
});
let manifest = null;
try { manifest = JSON.parse(read("demo/tools/acceptance-manifest.json")); } catch (e) { log("manifest parse failed " + String(e)); }
const t25 = manifest && manifest.targets && manifest.targets.T25;
let mdetail = { has: !!t25 };
if (t25) {
  const hnames = (t25.harnesses || []).map((h) => h.name);
  const missingHarnessFiles = (t25.harnesses || []).filter((h) => !exists(h.file)).map((h) => h.file);
  const need = ["t25-verify", "t24-verify", "t23-verify", "t19-verify", "t20-verify"];
  const missingHarnesses = need.filter((n) => !hnames.includes(n));
  const u = t25.uItems || [];
  const badU = u.filter((x) => !x.id || !x.text || (!(x.assertions || []).length && !(x.manualSteps || []).length));
  const badAssert = [];
  for (const x of u) for (const a of x.assertions || []) if (!hnames.includes(a.harness) || !a.check) badAssert.push({ id: x.id, a });
  let buildMatch = false; let buildDetail = null;
  try {
    const b = t25.expected.build || {};
    buildDetail = { manifest: b, frozen: T25_FROZEN_BUILD, note: "1.4.1 historical build fingerprint; current dist not read" };
    buildMatch = b.entry === T25_FROZEN_BUILD.entry && b.sha256 === T25_FROZEN_BUILD.sha256 && b.css === T25_FROZEN_BUILD.css && b.cssSha256 === T25_FROZEN_BUILD.cssSha256;
  } catch (e) { buildDetail = String(e); }
  mdetail = { has: true, versionLabel: t25.versionLabel, expectedCommit: t25.expected.commit, harnesses: hnames, missingHarnesses, missingHarnessFiles, uCount: u.length, badU: badU.map((x) => x.id), badAssert, buildMatch, buildDetail };
  check("t25-acceptance-manifest-t25-target-complete", !missingHarnesses.length && !missingHarnessFiles.length && u.length >= 8 && badU.length === 0 && badAssert.length === 0 && buildMatch, mdetail);
} else {
  check("t25-acceptance-manifest-t25-target-complete", false, mdetail);
}
steps.manifest = mdetail;

// 5) 用 Edge 无头截一张新版手册封面（独立 profile，写到 T25 输出目录；仅作证据，不改任何仓库文件）。
const edge = process.env.PT_EDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const shotName = "t25-manual-141-cover";
const shotPath = path.join(OUT, shotName + ".png");
const profile = path.join(OUT, "edge-shot-profile");
let shotDetail = { edge: fs.existsSync(edge), profile };
if (fs.existsSync(edge) && exists("docs/知识库/1-2-Player-使用手册-1.4.1.html")) {
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  const url = pathToFileURL(path.join(ROOT, "docs/知识库/1-2-Player-使用手册-1.4.1.html")).href;
  const r = spawnSync(edge, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--window-size=1600,1500", "--virtual-time-budget=5000", "--user-data-dir=" + profile, "--screenshot=" + shotPath, url], { encoding: "utf8", timeout: 90000 });
  shotDetail = { ...shotDetail, exit: r.status, exists: fs.existsSync(shotPath), bytes: fs.existsSync(shotPath) ? fs.statSync(shotPath).size : 0, stderrTail: (r.stderr || "").split(/\r?\n/).slice(-2).join(" | ").slice(0, 400) };
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
  if (fs.existsSync(shotPath) && fs.statSync(shotPath).size > 50000) { shots.push(shotName); }
}
steps.coverShot = shotDetail;
check("t25-manual-141-cover-screenshot", shots.includes(shotName), shotDetail);

// —— 汇总 ——
const failed = checks.filter((x) => !x.pass).length;
const summary = { checks: checks.length, failed, problems: problems.length, shots: shots.length, fatal: false };
const result = { checks, steps, problems, shots, fatal: null, summary, ok: failed === 0 && problems.length === 0, failed, checksCount: checks.length, durationMs: 0, finishedAt: new Date().toISOString() };
fs.writeFileSync(path.join(OUT, "t25-verify-result.json"), JSON.stringify(result, null, 2));
console.log("T25_RESULT " + JSON.stringify(summary));
if (failed || problems.length) { for (const f of checks.filter((x) => !x.pass)) console.log("FAILED " + f.name + " :: " + JSON.stringify(f.detail).slice(0, 1200)); process.exit(1); }
process.exit(0);
