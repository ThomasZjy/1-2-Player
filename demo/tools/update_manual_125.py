from pathlib import Path
import re, shutil

base = Path(r"D:\dsh-bin\playbacktool\docs\知识库")
files = ["manual-head.html", "manual-body1.html", "manual-body2.html", "manual-tail.html"]

# --- archive old published artifacts first ---
archive = base / "archive"
archive.mkdir(exist_ok=True)
for name in ["1-2-Player-使用手册-v1.2.4-beta.48.html", "1-2-Player-使用手册-v1.2.4-beta.48.pdf"]:
    src = base / name
    if src.exists():
        shutil.copy2(src, archive / name)
        src.unlink()

# --- global version replacements ---
for name in files:
    p = base / name
    t = p.read_text(encoding="utf-8")
    t = t.replace("1.2.4-beta.48", "1.2.5").replace("beta48", "1.2.5")
    p.write_text(t, encoding="utf-8")

# --- head: date, screenshots, 1.2.5 highlights ---
p = base / "manual-head.html"
t = p.read_text(encoding="utf-8")
t = t.replace("2026-11-30", "2026-12-01")
t = t.replace('src="assets/01-main-ui.png"', 'src="assets/01-main-ui-v125.png"')
t = t.replace("图 1-1：1.2.5 主界面。顶栏、主监看、检查器和时间线四区固定；没有左侧工具栏。",
              "图 1-1：1.2.5 主界面（4 视口）。顶栏、主监看、检查器和时间线四区固定；空轨会显示明确空态。")
t = t.replace("旧版工程可被新版读取，但新功能字段在旧版中会被忽略。</p>",
              "旧版工程可被新版读取，但新功能字段在旧版中会被忽略。</p>\n"
              "  <div class=\"callout\"><b>1.2.5 重点变化：</b>审片模式改为“主监看 + 底部段落 dock”；4 视口空轨会提示且切换布局后稳定重绘；效果目标支持自动/片段/整轨三态；导出编码器/编码管线收进“高级设置”；同时修正小字对比度、工程名省略、焦点环和顶栏重复分隔线。</div>")
t = t.replace("<small>状态、批注、通过/退回</small>", "<small>段落导航、队列、转场、意见</small>")
p.write_text(t, encoding="utf-8")

# --- body2: effect chapter ---
p = base / "manual-body2.html"
t = p.read_text(encoding="utf-8")
old_lead = '效果集中在“检查器 → 效果”页。1.2.5 只有一个“应用”按钮，目标由当前选择决定：选中轨道则作用于整轨，选中片段则作用于当前片段。'
new_lead = '效果集中在“检查器 → 效果”页。1.2.5 提供“自动 / 片段 / 整轨”三态目标：默认自动，按当前选择推断；也可手动覆盖，应用前会明确显示作用范围。'
assert old_lead in t
t = t.replace(old_lead, new_lead)
t = t.replace('src="assets/05-effects.png"', 'src="assets/05-effects-v125.png"')
t = t.replace("图 9-1：效果页。上方是目标提示，中间 10 张效果卡，底部是强度与唯一应用按钮。",
              "图 9-1：效果页。顶部为目标三态与作用范围，中间 10 张效果卡，底部是强度与唯一应用按钮。")
old92 = re.search(r"  <h2>9\.2 目标选择规则</h2>.*?  </ul>", t, re.S)
assert old92
new92 = '''  <h2>9.2 目标选择：自动 / 片段 / 整轨</h2>
  <ul>
    <li><strong>自动：</strong>默认模式。选中片段时作用于片段；只选中轨道头时作用于整轨；两者同时存在时沿用轨道优先规则。</li>
    <li><strong>片段：</strong>强制只改当前选中片段。未选片段时按钮禁用并提示。</li>
    <li><strong>整轨：</strong>强制作用于当前轨道上的全部片段；即使时间线上选中的是某个片段，也可一键切到整轨。</li>
    <li>应用按钮和顶部提示会随目标变化，分别显示“应用到片段 / 应用到整轨”“仅当前片段 / 整轨 · 一次撤销”。</li>
  </ul>'''
t = t[:old92.start()] + new92 + t[old92.end():]
t = t.replace("切换目标或撤销后预览会回退。", "切换目标、撤销或重新应用后，预览会回退到当前状态。")
t = t.replace("整段镜头统一处理（如去色、暗角）先选轨道，一次应用全部片段。",
              "整段镜头统一处理（如去色、暗角）把目标切到“整轨”，一次应用全部片段。")
p.write_text(t, encoding="utf-8")

# --- tail: review chapter, export chapter ---
p = base / "manual-tail.html"
t = p.read_text(encoding="utf-8")
old_review = re.search(r'<section class="chapter" id="ch12">.*?</section>', t, re.S)
assert old_review
new_review = '''<section class="chapter" id="ch12">
  <div class="kicker">CHAPTER 12</div>
  <h1>审片队列</h1>
  <p class="lead">1.2.5 的审片模式把工作台收成“主监看 + 底部段落 dock”：时间线与检查器默认隐藏，队列、段落导航和转场按需打开，不再用左右常驻面板打断看片。</p>
  <figure><img src="assets/11-review-v125.png" alt="审片模式"><figcaption>图 12-1：1.2.5 审片模式。底部 dock 显示当前段、段时长/帧率，并提供上一段、下一段、队列。</figcaption></figure>

  <h2>12.1 进入审片</h2>
  <p>顶栏模式切到“审片”。如果工程里已有审片序列，直接按队列播放；没有时先到“剪辑”，用检查器“审片序列”或顶部入口生成。审片序列是一份独立播放顺序，不改动主时间线；队列为空时按时间线播放。</p>

  <h2>12.2 段落导航</h2>
  <p>底部 dock 显示“审片 1/2 · 段名 · 时长 · 帧率”。“上一段 / 下一段”跳到相邻审片段落的起始帧并暂停；“队列”打开审片序列面板，可查看/调整顺序与转场。段落导航只改播放位置，不改片段在时间线上的位置。</p>

  <h2>12.3 队列与转场</h2>
  <p>队列面板按顺序列出审片段落：段落名、来源轨/时间、时长、转场类型与帧数，以及上下移动/删除。转场支持叠化、黑场、左右滑、划像、白场；它只影响审片播放的衔接，不会自动写回主时间线片段边界。需要交付转场时，在剪辑时间线用同一组转场重新应用。</p>

  <h2>12.4 审片意见</h2>
  <p>1.2.5 把“播放”和“记录”分开：看片时用主监看 + 段落 dock 保持干净，意见可先用“标注”页画笔圈重点，或用“标记”页记录时间码备注。逐镜头的专用批注/通过状态面板尚未并入播放器，属于后续版本。</p>
  <div class="callout"><b>批注与画笔不同：</b>批注是文字意见，画笔是画在画面上的标注层；画笔可随导出保留。意见写“第几帧、改什么、改成什么”，避免“再压一点”这类无法执行的描述。</div>

  <h2>12.5 审片与剪辑衔接</h2>
  <ol class="steps">
    <li>在剪辑模式排好时间线，生成审片序列。</li>
    <li>切“审片”，用底部 dock 逐段看；需要跳段时用上一段/下一段，或打开队列。</li>
    <li>发现问题暂停，切“标注”画笔圈出位置，或在“标记”记录帧号意见。</li>
    <li>回到剪辑修改后再次审片；审片序列与主时间线保持各自顺序。</li>
  </ol>
</section>'''
t = t[:old_review.start()] + new_review + t[old_review.end():]
t = t.replace('src="assets/06-export.png"', 'src="assets/06-export-v125.png"')
t = t.replace("图 16-1：导出对话框。格式、范围、尺寸、路径、编码器、音频、烧录和进度都在一个窗口完成。",
              "图 16-1：1.2.5 导出对话框。编码器/编码管线收进“高级设置”，主界面只保留格式、质量、范围、尺寸、路径和音频等常用项。")
t = t.replace("<li><strong>编码器：</strong>GPU-NVENC（失败自动回退 libx264）/CPU/WebCodecs。</li>",
              "<li><strong>高级设置：</strong>展开后可改编码器（GPU-NVENC / CPU / WebCodecs）与编码管线；默认收起，失败自动回退 libx264。</li>")
t = t.replace("<li>设置编码/音频/烧录，点“开始导出”。</li>",
              "<li>设置编码/音频/烧录；需要改编码器或管线时展开“高级设置”，点“开始导出”。</li>")
p.write_text(t, encoding="utf-8")

# --- concat full html ---
out = base / "1-2-Player-使用手册-1.2.5.html"
parts = [(base / n).read_text(encoding="utf-8") for n in files]
out.write_text("\n".join(parts), encoding="utf-8")
print("wrote", out, out.stat().st_size)
print("remaining beta48 refs:", sum((base / n).read_text(encoding="utf-8").count("beta48") for n in files))
