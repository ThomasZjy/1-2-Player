/* P4-3 S1 类型契约检查（只编译、不运行）：由 scripts/check-shared-types.mjs 调 tsc -p tests/types/tsconfig.json。 */
import * as markerCsv from '../../shared/markerCsv.js';
import * as model from '../../shared/model.js';
import * as namingDetect from '../../shared/namingDetect.js';

const rows: markerCsv.MarkerRow[] = [{ frame: 0, note: null }, { frame: 24 }];
const csv: string = markerCsv.build(rows, 24);
const tc: string = markerCsv.timecode(24);
const escaped: string = markerCsv.escapeCell(null);
void csv; void tc; void escaped;

const detected = namingDetect.detect([{ name: 'A0001.png' }, 'A0002.png'], 'secondLast');
const detectionPrefix: string = detected.prefix;
const segmentMode: 'last' | 'secondLast' | 'run' = detected.mode;
const runs: namingDetect.DigitRun[] = namingDetect.digitRuns('shot_01_C106.0001');
const detectedByNumber = namingDetect.detect([{ name: 'A0001.png' }], 2);
const namingBase: string = namingDetect.baseOf('A0001.png');
const segmentIndex: number = detected.segmentIndex;
void detectionPrefix; void segmentMode; void runs; void detectedByNumber; void namingBase; void segmentIndex;

const files = [
  { id: 'a1', name: 'A0001.png', frameNumber: 1 },
  { id: 'a2', name: 'A0002.png', frameNumber: 2 },
];
const rule: model.NamingRulePattern = model.NAMING_RULES[0];
const parsed = model.parseWithRule(files[0], rule);
if (parsed.matched) {
  const prefix: string = parsed.prefix;
  const frameNumber: number = parsed.frameNumber;
  const fileId: string = parsed.file.id;
  void prefix; void frameNumber; void fileId;
} else {
  const reason: string | undefined = parsed.error;
  void reason;
}
const analysis: model.FileAnalysis<(typeof files)[number]> = model.analyzeFiles(files, rule);
const group = model.findGroup(analysis.groups, 'A');
if (group) {
  const firstFrame: number = group.firstFrame;
  const fileIds: string[] = group.files.map((file) => file.id);
  void firstFrame; void fileIds;
}
const fps: model.FpsInfo = model.parseFps('23.976');
void fps.arg;

const sequence = {
  firstFrame: 1,
  lastFrame: 3,
  defaultHold: 2,
  assets: [
    { id: 'a1', frameNumber: 1 },
    { id: 'a3', frameNumber: 3 },
  ],
};
const timeline = model.buildTimeline(sequence, { a1: 3 });
const slotId: string | null | undefined = timeline.slotAt(0)?.assetId;
const maybeSlot: model.TimelineSlot | null | undefined = timeline.slotAt(Number.NaN);
void maybeSlot;
const nextStart: number | null = timeline.nextImageStart(0);
void slotId; void nextStart;
const range = model.resolveRange('loop', timeline, { loop: { in: 2, out: 5 } });
if (!('error' in range)) {
  const start: number = range.start;
  const end: number = range.end;
  const plan = model.buildExportPlan(timeline, { start, end });
  const missing: boolean = plan[0].missing;
  const assetId: string | null | undefined = plan[0].asset?.id;
  void missing; void assetId;
}
const summary = model.summarize(sequence, timeline);
const totalFrames: number = summary.totalFrames;
const formatted: string = model.formatFrame(12);
const concat: string = model.escapeConcatPath("C:\\clips\\a'b.mov");
const ext: string = model.extOf('A0001.PNG');
const modelBase: string = model.baseOf('A0001.PNG');
const supported: string[] = model.SUPPORTED_EXTENSIONS;
void totalFrames; void formatted; void concat; void ext; void modelBase; void supported;

/* 负向：以下必须报错（若声明被放宽为 any，@ts-expect-error 会因未报错而失败）。 */
// @ts-expect-error markerCsv.build 的帧号必须是 number
markerCsv.build([{ frame: 'x' }], 24);
// @ts-expect-error detect 的 mode 只接受 last/secondLast/number
namingDetect.detect([{ name: 'A0001.png' }], 'first');
// @ts-expect-error NamingRule 需要 id/label
const badRule: model.NamingRule = { regex: '^A(\\d+)$', prefixGroup: 1, frameGroup: 2 };
// @ts-expect-error parseFps 返回 FpsInfo 而不是 number
const badFps: number = model.parseFps('24');
// @ts-expect-error selection 必须是字符串集合
model.resolveRange('selection', timeline, { selection: new Set<number>([1]) });
// @ts-expect-error 时间线资产必须有 id
model.buildTimeline({ firstFrame: 1, lastFrame: 2, assets: [{ frameNumber: 1 }] });
// @ts-expect-error formatFrame 返回 string
const badFrame: number = model.formatFrame(1);
void badRule; void badFps; void badFrame;
